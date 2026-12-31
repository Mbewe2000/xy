import json
from datetime import timedelta
from decimal import ROUND_DOWN
from functools import wraps
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from django.db.models import F, Q, Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from core.dates import cycle_bounds, repeat_dates, today_for

from .models import (
    CENT,
    ZERO,
    Entry,
    EntryKind,
    Frequency,
    Loan,
    Mutation,
    Occurrence,
    Schedule,
    ScheduleKind,
    Settlement,
)


def serialized_money(operation):
    """Serialize a user's financial mutations and derived snapshots with one row lock."""

    @wraps(operation)
    def run(user, *args, **kwargs):
        with transaction.atomic():
            user = get_user_model().objects.select_for_update().get(pk=user.pk)
            return operation(user, *args, **kwargs)

    return run


def json_value(value):
    return json.loads(json.dumps(value, cls=DjangoJSONEncoder))


def once(user, key, operation, payload, perform):
    if not key or len(key) > 120 or not key.isascii() or any(c.isspace() for c in key):
        raise ValidationError({"Idempotency-Key": "Provide an ASCII request key of up to 120 characters."})
    canonical = json_value({name: getattr(value, "pk", value) for name, value in payload.items()})
    existing = Mutation.objects.filter(owner=user, key=key).first()
    if existing:
        if existing.operation != operation or existing.payload != canonical:
            raise ValidationError({"Idempotency-Key": "This key was used for a different request."})
        return existing.result
    result = json_value(perform())
    Mutation.objects.create(owner=user, key=key, operation=operation, payload=canonical, result=result)
    return result


def balance(account, day):
    if day < account.opening_date:
        return ZERO
    total = account.entries.filter(date__lte=day, voided_at__isnull=True).aggregate(
        total=Sum("amount", default=ZERO),
    )["total"]
    return account.opening_balance + total


def validate_post(user, account, date):
    if account.closed_on or date < account.opening_date or date > today_for(user):
        raise ValidationError("Post to an active account between its opening date and today.")


def create_entry(user, account, date, amount, kind, **extras):
    validate_post(user, account, date)
    if amount < ZERO and -amount > balance(account, today_for(user)):
        raise ValidationError({"amount": "Insufficient account balance. This transaction would overdraw the account."})
    return Entry.objects.create(owner=user, account=account, date=date, amount=amount, kind=kind, **extras)


def transfer(user, source, destination, date, amount, fee=ZERO, fee_account=None):
    if source.pk == destination.pk:
        raise ValidationError({"destination": "Choose a different account."})
    group = uuid4()
    entries = [
        create_entry(user, source, date, -amount, EntryKind.TRANSFER, transfer_id=group),
        create_entry(user, destination, date, amount, EntryKind.TRANSFER, transfer_id=group),
    ]
    if fee:
        entries.append(
            create_entry(
                user, fee_account or source, date, -fee, EntryKind.FEE, transfer_id=group
            )
        )
    return entries


def post_manual(user, account, date, amount, kind, refund_of=None, **details):
    if kind == EntryKind.REFUND:
        if (
            not refund_of
            or refund_of.kind != EntryKind.EXPENSE
            or refund_of.voided_at
            or date < refund_of.date
        ):
            raise ValidationError({"refund_of": "Choose an active expense on or before the refund date."})
        refunded = Entry.objects.filter(refund_of=refund_of, voided_at__isnull=True).aggregate(
            total=Sum("amount", default=ZERO),
        )["total"]
        if refunded + amount > -refund_of.amount:
            raise ValidationError({"amount": "Refunds cannot exceed the original expense."})
        details["category"] = refund_of.category
    elif refund_of:
        raise ValidationError({"refund_of": "Only refunds may reference an expense."})
    if kind == EntryKind.EXPENSE:
        amount = -amount
    return create_entry(user, account, date, amount, kind, refund_of=refund_of, **details)


def remaining(queryset):
    return queryset.annotate(
        paid=Sum("settlements__amount", filter=Q(settlements__ended_at__isnull=True), default=ZERO)
    )


def outstanding(target):
    total = target.opening_outstanding if isinstance(target, Loan) else target.amount
    return total - target.paid


def materialize(user, until):
    for schedule in (
        Schedule.objects.filter(owner=user, starts_on__lte=until)
        .exclude(
            ends_on__lte=F("generated_through"),
        )
        .filter(
            Q(generated_through__lt=until) | Q(generated_through__isnull=True),
        )
    ):
        limit = min(until, schedule.ends_on) if schedule.ends_on else until
        lower = schedule.starts_on
        if schedule.generated_through:
            lower = schedule.generated_through + timedelta(days=1)
        rows = [
            Occurrence(
                owner=user,
                schedule=schedule,
                account=schedule.account,
                original_due=due,
                due=due,
                amount=schedule.amount,
            )
            for due in repeat_dates(
                schedule.starts_on, schedule.frequency, limit, lower=lower, interval=schedule.interval
            )
        ]
        Occurrence.objects.bulk_create(rows, batch_size=500, ignore_conflicts=True)
        Schedule.objects.filter(pk=schedule.pk).update(generated_through=until)


def end_schedule(schedule, boundary):
    materialize(schedule.owner, boundary)
    end = boundary - timedelta(days=1)
    schedule.ends_on = min(schedule.ends_on, end) if schedule.ends_on else end
    schedule.save(update_fields=["ends_on"])
    occurrences = remaining(
        schedule.occurrences.filter(original_due__gte=boundary, status=Occurrence.Status.OPEN)
    )
    occurrences.filter(paid=ZERO).update(status=Occurrence.Status.CANCELLED)


def preserve_paid_occurrences(previous, replacement):
    paid = remaining(previous.occurrences.filter(original_due__gte=replacement.starts_on)).filter(
        paid__gt=ZERO
    )
    if replacement.ends_on:
        paid = paid.filter(original_due__lte=replacement.ends_on)
    skipped = []
    for original_due in paid.values_list("original_due", flat=True).iterator(chunk_size=500):
        if (
            next(
                repeat_dates(
                    replacement.starts_on,
                    replacement.frequency,
                    original_due,
                    lower=original_due,
                    interval=replacement.interval,
                ),
                None,
            )
            is not None
        ):
            skipped.append(
                Occurrence(
                    owner=replacement.owner,
                    schedule=replacement,
                    account=replacement.account,
                    original_due=original_due,
                    due=original_due,
                    amount=replacement.amount,
                    status=Occurrence.Status.SKIPPED,
                )
            )
    Occurrence.objects.bulk_create(skipped, batch_size=500, ignore_conflicts=True)


def has_open_commitment(user, account, day):
    materialize(user, day)
    return (
        Schedule.objects.filter(owner=user, account=account)
        .exclude(frequency=Frequency.ONCE)
        .filter(Q(ends_on__gt=day) | Q(ends_on__isnull=True))
        .exists()
        or Schedule.objects.filter(owner=user, account=account, starts_on__gt=day)
        .filter(Q(ends_on__gte=F("starts_on")) | Q(ends_on__isnull=True))
        .exists()
        or remaining(Occurrence.objects.filter(owner=user, account=account, status=Occurrence.Status.OPEN))
        .filter(paid__lt=F("amount"))
        .exists()
        or remaining(Loan.objects.filter(owner=user, account=account))
        .filter(paid__lt=F("opening_outstanding"))
        .exists()
    )


def loan_status(loan, day):
    return "settled" if not outstanding(loan) else ("overdue" if loan.due < day else "open")


def cash_commitments(user, until):
    occurrences = remaining(
        Occurrence.objects.filter(owner=user, due__lte=until, status=Occurrence.Status.OPEN).exclude(
            schedule__kind=ScheduleKind.INCOME
        )
    ).select_related("schedule", "account")
    loans = remaining(Loan.objects.filter(owner=user, due__lte=until, direction=Loan.Direction.OWES)).select_related("account")
    return (row for records in (occurrences, loans) for row in records if outstanding(row) > ZERO)


def safe_to_spend(user, account, day=None):
    from .planning import reserve_balances

    day = day or today_for(user)
    start, end = cycle_bounds(day, user.cycle_start)
    materialize(user, end)
    account_balance = balance(account, day)
    deductions = []
    warnings = set()
    for item in cash_commitments(user, end):
        if not item.account_id or item.account.closed_on:
            warnings.add("Some due commitments have no funding account.")
        elif item.account_id == account.pk:
            kind = "loan" if isinstance(item, Loan) else "occurrence"
            label = item.counterparty if isinstance(item, Loan) else item.schedule.name
            deductions.append(
                {"id": item.pk, "type": kind, "label": label, "due": item.due, "amount": outstanding(item)}
            )
    deductions.sort(key=lambda item: (item["due"], item["label"], item["id"]))
    committed = sum((item["amount"] for item in deductions), ZERO)
    overdue = sum((item["amount"] for item in deductions if item["due"] < day), ZERO)
    after_payments = account_balance - committed
    reserves = [
        {"id": row.pk, "goal_id": row.goal_id, "goal_kind": row.goal.kind, "label": row.goal.name, "amount": amount}
        for row, amount in reserve_balances(account)
        if amount
    ]
    protected = sum((row["amount"] for row in reserves), ZERO)
    spent_today = -account.entries.filter(
        date=day,
        voided_at__isnull=True,
        kind__in=[
            EntryKind.EXPENSE,
            EntryKind.FEE,
            EntryKind.REFUND,
        ],
    ).aggregate(total=Sum("amount", default=ZERO))["total"]
    available = ZERO if account.subtype == "savings" or account.closed_on else after_payments - protected
    days = (end - day).days + 1
    return {
        "account_id": account.pk,
        "date": day,
        "start": start,
        "end": end,
        "days_left": days,
        "balance": account_balance,
        "committed": committed,
        "overdue_amount": overdue,
        "upcoming_amount": committed - overdue,
        "after_payments": after_payments,
        "protected_savings": protected,
        "available": available,
        "shortfall": max(-available, ZERO),
        "daily_amount": (max(available, ZERO) / days).quantize(CENT, rounding=ROUND_DOWN),
        "deductions": deductions,
        "reserves": reserves,
        "spent_today": spent_today,
        "warnings": sorted(warnings),
    }


def linkable_entries(queryset, user):
    return (
        queryset.filter(voided_at__isnull=True, transfer_id__isnull=True, purchase_item__isnull=True)
        .exclude(pk__in=Settlement.objects.filter(owner=user, ended_at__isnull=True).values("entry_id"))
        .exclude(pk__in=Entry.objects.filter(owner=user, refund_of__isnull=False, voided_at__isnull=True).values("refund_of_id"))
        .exclude(pk__in=Loan.objects.filter(owner=user, disbursement__isnull=False).values("disbursement_id"))
    )


def available_link(entry, kind, expected_sign):
    if (
        entry.kind != kind
        or entry.amount * expected_sign <= ZERO
        or not linkable_entries(Entry.objects.filter(pk=entry.pk), entry.owner).exists()
    ):
        raise ValidationError({"entry": "Choose an unused posted entry with the matching direction."})


def create_loan(user, *, new=False, disbursement=None, disbursement_account=None, **details):
    principal = details["principal"]
    starts_on = details["starts_on"]
    if details["due"] < starts_on or details["account"].closed_on:
        raise ValidationError("Choose an active account and a due date on or after the start date.")
    opening = details.setdefault("opening_outstanding", principal)
    if opening > principal or (new and opening != principal):
        raise ValidationError({"opening_outstanding": "Check the opening amount against the principal."})
    if not new and (disbursement or disbursement_account):
        raise ValidationError("Only new loans record a disbursement.")
    sign = 1 if details["direction"] == Loan.Direction.OWES else -1
    prior_kind = ""
    if disbursement:
        disbursement.refresh_from_db()
        available_link(disbursement, EntryKind.INCOME if sign == 1 else EntryKind.EXPENSE, sign)
        if disbursement.amount != principal * sign or disbursement.date != starts_on:
            raise ValidationError({"disbursement": "The posted date and amount must match the loan."})
        prior_kind = disbursement.kind
        disbursement.kind = EntryKind.LOAN
        disbursement.save(update_fields=["kind"])
    elif new:
        disbursement = create_entry(
            user,
            disbursement_account or details["account"],
            starts_on,
            principal * sign,
            EntryKind.LOAN,
            payee=details["counterparty"],
        )
    return Loan.objects.create(owner=user, disbursement=disbursement, prior_kind=prior_kind, **details)


def payment_target(user, loan, occurrence):
    if bool(loan) == bool(occurrence):
        raise ValidationError("Select exactly one loan or occurrence.")
    if loan:
        target = remaining(Loan.objects.filter(owner=user)).get(pk=loan.pk)
        return target, 1 if target.direction == Loan.Direction.OWED else -1
    target = remaining(Occurrence.objects.filter(owner=user)).select_related("schedule").get(pk=occurrence.pk)
    if target.status != Occurrence.Status.OPEN:
        raise ValidationError("This occurrence cannot be settled.")
    return target, 1 if target.schedule.kind == ScheduleKind.INCOME else -1


def payment_candidates(user, *, loan=None, occurrence=None, account=None, date=None, amount=None):
    target, sign = payment_target(user, loan, occurrence)
    amount_due = outstanding(target)
    if amount_due <= ZERO or amount is not None and amount > amount_due:
        return Entry.objects.none()
    end = date or today_for(user)
    start = end - timedelta(days=min(30, end.toordinal() - 1))
    kind = EntryKind.INCOME if sign == 1 else EntryKind.EXPENSE
    candidates = Entry.objects.filter(owner=user, kind=kind, date__range=(start, end))
    candidates = (
        candidates.filter(amount__gt=ZERO, amount__lte=amount_due)
        if sign == 1
        else (candidates.filter(amount__lt=ZERO, amount__gte=-amount_due))
    )
    if account is not None:
        candidates = candidates.filter(account=account)
    if amount is not None:
        candidates = candidates.filter(amount=amount * sign)
    return linkable_entries(candidates, user).order_by("-date", "-created_at", "pk")


def occurrence_payment_status(target, day):
    if target.status != Occurrence.Status.OPEN:
        return target.status
    if not outstanding(target):
        return "paid"
    if target.paid:
        return "partially_paid"
    if target.due < day:
        return "overdue"
    return "due_today" if target.due == day else "upcoming"


def settle(user, *, loan=None, occurrence=None, entry=None, account=None, amount=None, date=None):
    target, sign = payment_target(user, loan, occurrence)
    manual_kind = EntryKind.INCOME if sign == 1 else EntryKind.EXPENSE
    if loan:
        kind, label, target_field = EntryKind.LOAN, target.counterparty, {"loan": target}
    else:
        kind, label, target_field = manual_kind, target.schedule.name, {"occurrence": target}
    prior_kind = ""
    if entry:
        if any(value is not None for value in (account, amount, date)):
            raise ValidationError("Provide an existing entry or new payment details.")
        entry.refresh_from_db()
        available_link(entry, manual_kind, sign)
        amount = abs(entry.amount)
        prior_kind = entry.kind if entry.kind != kind else ""
    else:
        amount = outstanding(target) if amount is None else amount
    if not ZERO < amount <= outstanding(target):
        raise ValidationError({"amount": "Enter a positive amount no greater than the unpaid balance."})
    if entry:
        if prior_kind:
            entry.kind = kind
            entry.save(update_fields=["kind"])
    else:
        account = account or target.account
        if not account:
            raise ValidationError({"account": "Choose the account used for this payment."})
        category = None if loan else target.schedule.category
        entry = create_entry(
            user, account, date or today_for(user), sign * amount, kind, payee=label, category=category
        )
    settlement = Settlement.objects.create(
        owner=user, entry=entry, amount=amount, prior_kind=prior_kind, **target_field
    )
    target.paid += amount
    day = today_for(user)
    accounts = {
        candidate.pk: candidate for candidate in (target.account, entry.account) if candidate is not None
    }
    return {
        "id": settlement.pk,
        "entry": entry.pk,
        "remaining": outstanding(target),
        "status": loan_status(target, day) if loan else occurrence_payment_status(target, day),
        "accounts": [safe_to_spend(user, account, day) for account in accounts.values()],
    }


def reverse(user, entry, unlink=False):
    entry.refresh_from_db()
    active = entry.settlements.filter(ended_at__isnull=True).first()
    if unlink:
        if not active:
            raise ValidationError("There is no active settlement to unlink.")
        if active.prior_kind:
            entry.kind = active.prior_kind
            entry.save(update_fields=["kind"])
        elif entry.kind == EntryKind.LOAN:
            raise ValidationError(
                "Reverse a loan entry created by a settlement to undo its account movement."
            )
    elif entry.voided_at:
        return
    elif Loan.objects.filter(disbursement=entry).exists():
        raise ValidationError("This entry is the original disbursement of a tracked loan.")
    elif Entry.objects.filter(refund_of=entry, voided_at__isnull=True).exists():
        raise ValidationError("Reverse related refunds first.")

    if active:
        active.ended_at = timezone.now()
        active.save(update_fields=["ended_at"])
    if not unlink:
        entries = Entry.objects.filter(owner=user, voided_at__isnull=True)
        entries = (
            entries.filter(transfer_id=entry.transfer_id)
            if entry.transfer_id
            else entries.filter(pk=entry.pk)
        )
        entries.update(voided_at=timezone.now())
        if entry.transfer_id:
            from .planning import release_for_transfer

            release_for_transfer(user, entry.transfer_id)


def net_spend(user, category, start, end):
    return (
        -Entry.objects.filter(
            owner=user,
            date__range=(start, end),
            voided_at__isnull=True,
            kind__in=[EntryKind.EXPENSE, EntryKind.FEE, EntryKind.REFUND],
        )
        .filter(
            Q(category=category) | Q(category__parent=category),
        )
        .aggregate(total=Sum("amount", default=ZERO))["total"]
    )


def budget_summary(budget):
    from .planning import budget_rollover

    spent = net_spend(budget.owner, budget.category, budget.start, budget.end)
    carry = budget_rollover(budget, today_for(budget.owner))
    limit = budget.limit + carry
    percentage = spent * 100 / limit
    return {
        "spent": spent,
        "rollover": carry,
        "allocated": limit,
        "remaining": limit - spent,
        "alert": "limit"
        if percentage >= 100
        else "threshold"
        if percentage >= budget.alert_percent
        else None,
    }
