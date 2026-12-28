from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from core.models import OwnedRecord, Record

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


def amount_field(**kwargs):
    return models.DecimalField(max_digits=16, decimal_places=2, **kwargs)


def positive_amount(**kwargs):
    return amount_field(validators=[MinValueValidator(CENT)], **kwargs)


class Frequency(models.TextChoices):
    ONCE = "once"
    DAILY = "daily"
    WEEKLY = "weekly"
    FORTNIGHTLY = "fortnightly"
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    ANNUALLY = "annually"


class AccountType(models.TextChoices):
    CASH = "cash"
    BANK = "bank"
    MOBILE = "mobile_money"
    OTHER = "other"


class Provider(Record):
    key = models.SlugField(unique=True)
    name = models.CharField(max_length=120)
    type = models.CharField(max_length=24, choices=AccountType)
    aliases = models.CharField(max_length=180, blank=True)
    source_url = models.URLField(blank=True)
    reviewed_on = models.DateField()
    active = models.BooleanField(default=True)


class Account(OwnedRecord):
    name = models.CharField(max_length=120)
    type = models.CharField(max_length=24, choices=AccountType)
    provider = models.ForeignKey(Provider, null=True, blank=True, on_delete=models.PROTECT)
    custom_provider = models.CharField(max_length=120, blank=True)
    subtype = models.CharField(
        max_length=16, blank=True, choices=[(v, v) for v in ("current", "savings", "other")]
    )
    opening_date = models.DateField()
    opening_balance = amount_field(default=ZERO)
    closed_on = models.DateField(null=True, blank=True)


class Category(OwnedRecord):
    name = models.CharField(max_length=100)
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.CASCADE)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "name", "parent"], nulls_distinct=False, name="money_category_unique"
            )
        ]


class EntryKind(models.TextChoices):
    INCOME = "income"
    EXPENSE = "expense"
    TRANSFER = "transfer"
    REFUND = "refund"
    LOAN = "loan"
    FEE = "fee"
    ADJUSTMENT = "adjustment"


class Entry(OwnedRecord):
    account = models.ForeignKey(Account, on_delete=models.RESTRICT, related_name="entries")
    kind = models.CharField(max_length=16, choices=EntryKind)
    amount = amount_field()
    date = models.DateField()
    payee = models.CharField(max_length=120, blank=True)
    reconciliation_reason = models.TextField(blank=True, max_length=4000)
    category = models.ForeignKey(Category, null=True, blank=True, on_delete=models.SET_NULL)
    transfer_id = models.UUIDField(null=True, blank=True, db_index=True)
    refund_of = models.ForeignKey("self", null=True, blank=True, on_delete=models.RESTRICT)
    voided_at = models.DateTimeField(null=True, blank=True)
    import_batch = models.ForeignKey(
        "ImportBatch", null=True, blank=True, on_delete=models.SET_NULL, related_name="entries"
    )
    replaces = models.OneToOneField(
        "self", null=True, blank=True, on_delete=models.RESTRICT, related_name="replacement"
    )

    class Meta:
        indexes = [
            models.Index(
                fields=["account", "date"], condition=Q(voided_at__isnull=True), name="entry_account_active"
            ),
            models.Index(fields=["owner", "date"], name="entry_owner_date"),
        ]
        constraints = [models.CheckConstraint(condition=~Q(amount=0), name="entry_nonzero")]


class ScheduleKind(models.TextChoices):
    BILL = "bill"
    RENT = "rent"
    SUBSCRIPTION = "subscription"
    INCOME = "income"


class Schedule(OwnedRecord):
    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=16, choices=ScheduleKind)
    biller_category = models.SlugField(max_length=40, blank=True)
    account = models.ForeignKey(Account, null=True, blank=True, on_delete=models.RESTRICT)
    category = models.ForeignKey(Category, null=True, blank=True, on_delete=models.SET_NULL)
    amount = positive_amount()
    starts_on = models.DateField()
    ends_on = models.DateField(null=True, blank=True)
    frequency = models.CharField(max_length=16, choices=Frequency, default=Frequency.ONCE)
    interval = models.PositiveSmallIntegerField(default=1, validators=[MinValueValidator(1)])
    estimate = models.BooleanField(default=False)
    reminder_days = models.PositiveSmallIntegerField(null=True, blank=True)
    review_days = models.PositiveSmallIntegerField(null=True, blank=True)
    generated_through = models.DateField(null=True, blank=True)


class Occurrence(OwnedRecord):
    class Status(models.TextChoices):
        OPEN = "open"
        SKIPPED = "skipped"
        CANCELLED = "cancelled"
        DELETED = "deleted"

    schedule = models.ForeignKey(Schedule, on_delete=models.CASCADE, related_name="occurrences")
    account = models.ForeignKey(Account, null=True, blank=True, on_delete=models.RESTRICT)
    original_due = models.DateField()
    due = models.DateField()
    amount = positive_amount()
    status = models.CharField(max_length=12, choices=Status, default=Status.OPEN)

    class Meta:
        indexes = [models.Index(fields=["owner", "due"])]
        constraints = [
            models.UniqueConstraint(fields=["schedule", "original_due"], name="money_occurrence_unique")
        ]


class Loan(OwnedRecord):
    class Direction(models.TextChoices):
        OWES = "i_owe"
        OWED = "owed_to_me"

    counterparty = models.CharField(max_length=120)
    direction = models.CharField(max_length=16, choices=Direction)
    account = models.ForeignKey(Account, on_delete=models.RESTRICT)
    principal = positive_amount()
    opening_outstanding = positive_amount()
    starts_on = models.DateField()
    due = models.DateField()
    disbursement = models.OneToOneField(Entry, null=True, blank=True, on_delete=models.RESTRICT)
    prior_kind = models.CharField(max_length=16, choices=EntryKind, blank=True)


class Settlement(OwnedRecord):
    entry = models.ForeignKey(Entry, on_delete=models.RESTRICT, related_name="settlements")
    loan = models.ForeignKey(
        Loan, null=True, blank=True, on_delete=models.CASCADE, related_name="settlements"
    )
    occurrence = models.ForeignKey(
        Occurrence, null=True, blank=True, on_delete=models.CASCADE, related_name="settlements"
    )
    amount = positive_amount()
    prior_kind = models.CharField(max_length=16, choices=EntryKind, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(loan__isnull=False, occurrence__isnull=True)
                    | Q(loan__isnull=True, occurrence__isnull=False)
                ),
                name="settlement_one_target",
            ),
            models.UniqueConstraint(
                fields=["entry"], condition=Q(ended_at__isnull=True), name="settlement_one_active_entry"
            ),
            models.CheckConstraint(condition=Q(amount__gt=0), name="settlement_positive"),
        ]


class Mutation(OwnedRecord):
    key = models.CharField(max_length=120)
    operation = models.CharField(max_length=40)
    payload = models.JSONField()
    result = models.JSONField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["owner", "key"], name="money_idempotency_key")]


class Budget(OwnedRecord):
    category = models.ForeignKey(Category, on_delete=models.CASCADE)
    start = models.DateField()
    end = models.DateField()
    limit = positive_amount()
    rollover = models.BooleanField(default=False)
    alert_percent = models.PositiveSmallIntegerField(default=80)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["category", "start"], name="money_one_category_budget_start"),
            models.CheckConstraint(condition=Q(end__gte=models.F("start")), name="money_budget_order"),
        ]


class SavingsGoal(OwnedRecord):
    class Kind(models.TextChoices):
        SAVINGS = "savings", "Savings"
        EXPENSE = "expense", "Irregular expense"
        PROJECT = "project", "Savings project"

    name = models.CharField(max_length=120)
    emoji = models.CharField(max_length=16, blank=True, default="")
    kind = models.CharField(max_length=16, choices=Kind)
    target = amount_field(default=ZERO, validators=[MinValueValidator(ZERO)])
    due = models.DateField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(kind="project", target__gte=0) | (~Q(kind="project") & Q(target__gt=0)),
                name="savings_goal_target_valid",
            )
        ]


class PurchaseItem(OwnedRecord):
    goal = models.ForeignKey(SavingsGoal, on_delete=models.CASCADE, related_name="items")
    name = models.CharField(max_length=120)
    price = positive_amount()
    entry = models.OneToOneField(Entry, null=True, blank=True, on_delete=models.SET_NULL,
                                 related_name="purchase_item")
    generated_entry = models.BooleanField(default=False)
    removed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.CheckConstraint(condition=Q(price__gt=0), name="purchase_item_positive")]


class Allocation(OwnedRecord):
    goal = models.ForeignKey(SavingsGoal, on_delete=models.CASCADE, related_name="allocations")
    account = models.ForeignKey(Account, on_delete=models.RESTRICT, related_name="allocations")
    destination = models.ForeignKey(
        Account, on_delete=models.RESTRICT, null=True, blank=True, related_name="received_allocations"
    )
    amount = positive_amount()
    transfer_id = models.UUIDField(null=True, blank=True, unique=True)
    released_at = models.DateTimeField(null=True, blank=True)
    replaces = models.OneToOneField("self", null=True, blank=True, on_delete=models.SET_NULL)
    converted_to = models.ForeignKey(Occurrence, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="allocation_positive")]


class ImportBatch(OwnedRecord):
    account = models.ForeignKey(Account, on_delete=models.RESTRICT)
    data = models.JSONField()
    committed_at = models.DateTimeField(null=True, blank=True)
    undone_at = models.DateTimeField(null=True, blank=True)


def receipt_path(instance, filename):
    return f"receipts/{instance.owner_id}/{instance.pk}"


class Receipt(OwnedRecord):
    entry = models.ForeignKey(Entry, on_delete=models.RESTRICT, related_name="receipts")
    file = models.FileField(upload_to=receipt_path)
    filename = models.CharField(max_length=180)
    mime = models.CharField(max_length=40)
