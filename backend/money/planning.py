from collections import defaultdict, deque
from datetime import date, timedelta
from decimal import ROUND_UP

from django.db.models import F, Q, Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from core.dates import cycle_bounds, repeat_dates, today_for

from .models import (
    CENT,
    ZERO,
    Allocation,
    Budget,
    EntryKind,
    Loan,
    Occurrence,
    PurchaseItem,
    SavingsGoal,
    Schedule,
    ScheduleKind,
)
from .services import (
    balance,
    create_entry,
    materialize,
    net_spend,
    outstanding,
    remaining,
    transfer,
)


def active_allocations(queryset):
    return queryset.filter(released_at__isnull=True)


def goal_progress(goal, day):
    allocations = active_allocations(goal.allocations)
    if goal.kind == SavingsGoal.Kind.PROJECT:
        purchased = active_purchases(goal.items.all())
        spending = purchase_movements(purchased)
        spent = sum((-row["entry__amount"] for row in spending), ZERO)
        funded = sum((value for _, value in remaining_allocations(allocations, spending)), ZERO)
        items = goal.items.filter(removed_at__isnull=True)
        remaining_target = items.exclude(pk__in=purchased.values("pk")).aggregate(total=Sum("price", default=ZERO))["total"]
        purchased_count = purchased.filter(removed_at__isnull=True).count()
        counts = {"spent": spent, "items_total": items.count(), "items_purchased": purchased_count}
    else:
        funded = allocations.aggregate(total=Sum("amount", default=ZERO))["total"]
        remaining_target = goal.target
        counts = {}
    remaining_amount = max(remaining_target - funded, ZERO)
    months = 1
    if goal.due and goal.due > day:
        months = (goal.due.year - day.year) * 12 + goal.due.month - day.month + 1
    return {
        "funded": funded,
        "remaining": remaining_amount,
        "per_month": (remaining_amount / months).quantize(CENT, rounding=ROUND_UP),
        **counts,
    }


def allocation_create(user, goal, account, amount, destination=None, prior=None):
    if account.closed_on or (destination and destination.closed_on):
        raise ValidationError("Use active accounts for savings.")
    source = active_allocations(goal.allocations).filter(pk=getattr(prior, "pk", None)).first()
    if prior and (
        not source
        or source.transfer_id
        or source.account_id != account.pk
        or source.amount != amount
        or destination is None
    ):
        raise ValidationError({"prior": "Choose the matching active reserve to convert."})
    day = today_for(user)
    reserves = list(reserve_balances(account))
    source_remaining = next((value for row, value in reserves if row == source), ZERO)
    if source and source_remaining != source.amount:
        raise ValidationError({"prior": "The reserve has already been used for a purchase."})
    cash_available = balance(account, day) - sum((value for _, value in reserves), ZERO) + source_remaining
    if amount > cash_available:
        raise ValidationError({"amount": "This account has insufficient unreserved cash."})
    group = None
    if destination:
        group = transfer(user, account, destination, day, amount)[0].transfer_id
        if source:
            source.released_at = timezone.now()
            source.save(update_fields=["released_at"])
    return Allocation.objects.create(
        owner=user,
        goal=goal,
        account=account,
        destination=destination,
        amount=amount,
        transfer_id=group,
        replaces=source,
    )


def active_purchases(queryset):
    return queryset.filter(entry__isnull=False, entry__voided_at__isnull=True)


def purchase_movements(purchased):
    return list(
        purchased.order_by("entry__created_at", "pk").values(
            "goal_id", "entry__account_id", "entry__created_at", "entry__amount"
        )
    )


def remaining_allocations(allocations, spending):
    groups = defaultdict(deque)
    available = {}
    rows = list(allocations.select_related("goal").order_by("created_at", "pk"))
    for row in rows:
        groups[row.goal_id, row.destination_id or row.account_id].append(row)
        available[row.pk] = row.amount
    for purchase in spending:
        reserves = groups[purchase["goal_id"], purchase["entry__account_id"]]
        amount = -purchase["entry__amount"]
        while amount > ZERO and reserves and reserves[0].created_at <= purchase["entry__created_at"]:
            allocation = reserves[0]
            deduction = min(amount, available[allocation.pk])
            available[allocation.pk] -= deduction
            amount -= deduction
            if not available[allocation.pk]:
                reserves.popleft()
    return ((row, available[row.pk]) for row in rows)


def reserve_balances(account):
    allocations = active_allocations(account.allocations).filter(transfer_id__isnull=True)
    spending = purchase_movements(
        active_purchases(PurchaseItem.objects.filter(owner=account.owner, entry__account=account))
    )
    return remaining_allocations(allocations, spending)


def reserve_total(account):
    return sum((value for _, value in reserve_balances(account)), ZERO)


def release_for_transfer(user, group):
    row = (
        active_allocations(Allocation.objects.filter(owner=user, transfer_id=group))
        .select_related("replaces")
        .first()
    )
    if row:
        row.released_at = timezone.now()
        row.save(update_fields=["released_at"])
        if row.replaces:
            row.replaces.released_at = None
            row.replaces.save(update_fields=["released_at"])


def convert_reserve(user, reserve, occurrence):
    row = active_allocations(Allocation.objects.filter(owner=user, pk=reserve.pk)).first()
    target = remaining(Occurrence.objects.select_related("schedule")).get(pk=occurrence.pk)
    end = cycle_bounds(today_for(user), user.cycle_start)[1]
    if (
        not row
        or row.transfer_id
        or row.account_id != target.account_id
        or target.due > end
        or target.status != Occurrence.Status.OPEN
        or target.schedule.kind == ScheduleKind.INCOME
        or not any(allocation.pk == row.pk and value == row.amount for allocation, value in reserve_balances(row.account))
        or row.amount > outstanding(target)
        or Allocation.objects.filter(converted_to=target).exists()
    ):
        raise ValidationError("Choose an active reserve and a matching unpaid expense on the same account.")
    row.released_at = timezone.now()
    row.converted_to = target
    row.save(update_fields=["released_at", "converted_to"])


def expected_movements(user, end, start=None, include_arrears=True):
    materialize(user, end)
    due = Q(due__lte=end)
    if start is not None and not include_arrears:
        due &= Q(due__gte=start)
    scheduled = (
        remaining(Occurrence.objects.filter(due, owner=user, status=Occurrence.Status.OPEN))
        .select_related("schedule")
        .filter(paid__lt=F("amount"))
    )
    loans = remaining(Loan.objects.filter(due, owner=user))
    for row in scheduled:
        sign = 1 if row.schedule.kind == ScheduleKind.INCOME else -1
        yield {
            "id": row.pk,
            "type": "occurrence",
            "label": row.schedule.name,
            "account_id": row.account_id,
            "due": row.due,
            "amount": outstanding(row) * sign,
            "reminder_days": row.schedule.reminder_days,
            "review_days": row.schedule.review_days
            if row.schedule.kind == ScheduleKind.SUBSCRIPTION
            else None,
        }
    for row in loans:
        pending = outstanding(row)
        if pending > ZERO:
            sign = 1 if row.direction == Loan.Direction.OWED else -1
            yield {
                "id": row.pk,
                "type": "loan",
                "label": row.counterparty,
                "account_id": row.account_id,
                "due": row.due,
                "amount": pending * sign,
            }


def next_payday(user, account, today):
    posted_schedule = (
        remaining(
            Occurrence.objects.filter(
                owner=user,
                account=account,
                due__gte=today,
                status=Occurrence.Status.OPEN,
                schedule__kind=ScheduleKind.INCOME,
            )
        )
        .filter(paid__lt=F("amount"))
        .select_related("schedule")
        .order_by("due", "pk")
        .first()
    )
    earliest = None
    if posted_schedule:
        earliest = {
            "due": posted_schedule.due,
            "amount": outstanding(posted_schedule),
            "label": posted_schedule.schedule.name,
            "schedule_id": posted_schedule.schedule_id,
            "occurrence_id": posted_schedule.pk,
        }
    future = (
        Schedule.objects.filter(owner=user, account=account, kind=ScheduleKind.INCOME)
        .filter(
            Q(ends_on__isnull=True) | Q(ends_on__gte=today),
        )
        .order_by("pk")
    )
    for schedule in future:
        if schedule.generated_through == date.max:
            continue
        lower = today
        if schedule.generated_through:
            lower = max(lower, schedule.generated_through + timedelta(days=1))
        due = next(
            repeat_dates(
                schedule.starts_on,
                schedule.frequency,
                schedule.ends_on or date.max,
                lower=lower,
                interval=schedule.interval,
            ),
            None,
        )
        if due and (earliest is None or due < earliest["due"]):
            earliest = {
                "due": due,
                "amount": schedule.amount,
                "label": schedule.name,
                "schedule_id": schedule.pk,
                "occurrence_id": None,
            }
    return earliest


def forecast(user, account, end):
    today = today_for(user)
    if not today <= end <= today + timedelta(days=366):
        raise ValidationError({"to": "Choose a date between today and 366 days from today."})
    projected = balance(account, today)
    rows = defaultdict(list)
    for item in expected_movements(user, end):
        if item["account_id"] == account.pk:
            rows[max(today, item["due"])].append(item)
    shortfall = today if projected < ZERO else None
    opening = projected
    timeline = []
    for day, items in sorted(rows.items()):
        projected += sum((item["amount"] for item in items), ZERO)
        if projected < ZERO and shortfall is None:
            shortfall = day
        timeline.append(
            {
                "date": day,
                "projected": projected,
                "items": sorted(
                    items,
                    key=lambda item: (
                        item["due"],
                        item["label"],
                        item["id"],
                    ),
                ),
            }
        )
    return {
        "account_id": account.pk,
        "posted_balance": opening,
        "first_shortfall": shortfall,
        "next_payday": next_payday(user, account, today),
        "timeline": timeline,
    }


def reconcile(user, account, date, actual, reason, expected):
    from .services import validate_post

    validate_post(user, account, date)
    recorded = balance(account, date)
    if recorded != expected:
        raise ValidationError({"expected": "The tracked balance changed. Preview reconciliation again."})
    difference = actual - recorded
    entry = (
        create_entry(user, account, date, difference, EntryKind.ADJUSTMENT, reconciliation_reason=reason)
        if difference
        else None
    )
    return {
        "previous_balance": recorded,
        "adjustment": difference,
        "balance": actual,
        "entry": entry.pk if entry else None,
    }


def budget_rollover(budget, day):
    if budget.start > day:
        return ZERO
    earlier = Budget.objects.filter(category=budget.category, end__lt=budget.start).order_by("-end")
    anchor = budget.start
    chain = []
    for previous in earlier.iterator():
        if previous.end != anchor - timedelta(days=1) or not previous.rollover:
            break
        chain.append(previous)
        anchor = previous.start
    return sum_rollover(reversed(chain))


def sum_rollover(budgets):
    carry = ZERO
    for budget in budgets:
        carry = max(
            ZERO, budget.limit + carry - net_spend(budget.owner, budget.category, budget.start, budget.end)
        )
    return carry
