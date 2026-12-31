from rest_framework import serializers

from core.api import InputSerializer, ModelSerializer, OwnedPK
from core.dates import today_for

from . import services
from .models import (
    CENT,
    ZERO,
    Account,
    AccountType,
    Budget,
    Category,
    Entry,
    EntryKind,
    Loan,
    Occurrence,
    Provider,
    Schedule,
)


def money_input(*, minimum=CENT, **kwargs):
    return serializers.DecimalField(max_digits=16, decimal_places=2, min_value=minimum, **kwargs)


class ProviderSerializer(ModelSerializer):
    class Meta:
        model = Provider
        fields = ("id", "key", "name", "type", "aliases", "active", "source_url", "reviewed_on")


class AccountSerializer(ModelSerializer):
    balance = serializers.SerializerMethodField()
    provider_key = serializers.CharField(source="provider.key", read_only=True, default=None)

    class Meta:
        model = Account
        fields = (
            "id",
            "name",
            "type",
            "provider",
            "provider_key",
            "custom_provider",
            "subtype",
            "opening_date",
            "opening_balance",
            "closed_on",
            "balance",
        )
        read_only_fields = ("closed_on",)
        extra_kwargs = {"provider": {"queryset": Provider.objects.filter(active=True)}}

    def get_balance(self, account) -> str:
        if hasattr(account, "posted_total"):
            return str(account.opening_balance + account.posted_total)
        return str(services.balance(account, today_for(self.context["request"].user)))

    def validate(self, attrs):
        obj = self.instance
        values = {
            field: attrs.get(field, getattr(obj, field, None))
            for field in ("type", "provider", "custom_provider", "subtype", "opening_date")
        }
        if values["opening_date"] > today_for(self.context["request"].user):
            raise serializers.ValidationError({"opening_date": "Use today or an earlier date."})
        if obj and {"opening_date", "opening_balance"}.intersection(attrs):
            raise serializers.ValidationError("Use reconciliation to change an existing opening balance.")
        provider = values["provider"]
        if values["type"] == AccountType.CASH and (provider or values["custom_provider"]):
            raise serializers.ValidationError({"provider": "Cash does not use a provider."})
        if provider and (provider.type != values["type"] or values["custom_provider"]):
            raise serializers.ValidationError(
                {"provider": "Choose a matching preset or enter a custom provider."}
            )
        if values["subtype"] and values["type"] != AccountType.BANK:
            raise serializers.ValidationError({"subtype": "Subtypes are only available for bank accounts."})
        return attrs


class CategorySerializer(ModelSerializer):
    parent = OwnedPK(queryset=Category.objects.all(), required=False, allow_null=True)

    class Meta:
        model = Category
        fields = ("id", "name", "parent")

    def validate(self, attrs):
        parent = attrs.get("parent", getattr(self.instance, "parent", None))
        name = attrs.get("name", getattr(self.instance, "name", None))
        if parent and (
            parent.parent_id
            or parent == self.instance
            or (self.instance and self.instance.category_set.exists())
        ):
            raise serializers.ValidationError({"parent": "Categories support one level of subcategories."})
        matches = Category.objects.filter(
            owner=self.context["request"].user, parent=parent, name__iexact=name
        )
        if self.instance:
            matches = matches.exclude(pk=self.instance.pk)
        if matches.exists():
            raise serializers.ValidationError({"name": "This category already exists."})
        return attrs


class EntrySerializer(ModelSerializer):
    class Meta:
        model = Entry
        fields = (
            "id",
            "account",
            "date",
            "amount",
            "kind",
            "category",
            "payee",
            "reconciliation_reason",
            "transfer_id",
            "refund_of",
            "voided_at",
            "replaces",
        )
        read_only_fields = fields


class EntryEdit(ModelSerializer):
    category = OwnedPK(queryset=Category.objects.all(), required=False, allow_null=True)

    class Meta:
        model = Entry
        fields = ("payee", "category")


class Posting(InputSerializer):
    account = OwnedPK(queryset=Account.objects.all())
    date = serializers.DateField()
    amount = money_input()
    kind = serializers.ChoiceField(choices=[EntryKind.INCOME, EntryKind.EXPENSE, EntryKind.REFUND])
    refund_of = OwnedPK(queryset=Entry.objects.all(), required=False)
    category = OwnedPK(queryset=Category.objects.all(), required=False)
    payee = serializers.CharField(max_length=120, required=False, allow_blank=True)


class Transfer(InputSerializer):
    source = OwnedPK(queryset=Account.objects.all())
    destination = OwnedPK(queryset=Account.objects.all())
    date = serializers.DateField()
    amount = money_input()
    fee = money_input(minimum=ZERO, required=False)
    fee_account = OwnedPK(queryset=Account.objects.all(), required=False)


class ScheduleSerializer(ModelSerializer):
    account = OwnedPK(queryset=Account.objects.all(), required=False, allow_null=True)
    category = OwnedPK(queryset=Category.objects.all(), required=False, allow_null=True)
    monthly_cost = serializers.SerializerMethodField()
    annual_cost = serializers.SerializerMethodField()

    class Meta:
        model = Schedule
        fields = (
            "id",
            "name",
            "kind",
            "biller_category",
            "account",
            "category",
            "amount",
            "starts_on",
            "ends_on",
            "frequency",
            "interval",
            "estimate",
            "reminder_days",
            "review_days",
            "monthly_cost",
            "annual_cost",
        )

    def get_annual_cost(self, obj) -> str | None:
        events = {"daily": 365, "weekly": 52, "fortnightly": 26, "monthly": 12, "quarterly": 4, "annually": 1}
        return (
            str((obj.amount * events[obj.frequency] / obj.interval).quantize(CENT))
            if obj.frequency in events
            else None
        )

    def get_monthly_cost(self, obj) -> str | None:
        from decimal import Decimal

        annual = self.get_annual_cost(obj)
        return str((Decimal(annual) / 12).quantize(CENT)) if annual is not None else None

    def validate(self, attrs):
        self.validate_period(attrs)
        account = attrs.get("account")
        if account and account.closed_on:
            raise serializers.ValidationError({"account": "Choose an active account."})
        return attrs

    @staticmethod
    def validate_period(attrs):
        starts_on = attrs.get("starts_on")
        ends_on = attrs.get("ends_on")
        if starts_on and ends_on and ends_on < starts_on:
            raise serializers.ValidationError({"ends_on": "End date must follow the start date."})


class OccurrenceSerializer(ModelSerializer):
    last_payment_account = serializers.UUIDField(read_only=True, allow_null=True)
    remaining = serializers.SerializerMethodField()
    payment_status = serializers.SerializerMethodField()
    name = serializers.CharField(source="schedule.name", read_only=True)
    kind = serializers.CharField(source="schedule.kind", read_only=True)

    class Meta:
        model = Occurrence
        fields = (
            "id",
            "schedule",
            "name",
            "kind",
            "account",
            "original_due",
            "due",
            "last_payment_account",
            "amount",
            "status",
            "remaining",
            "payment_status",
        )
        read_only_fields = fields

    def get_remaining(self, obj) -> str:
        return str(services.outstanding(obj))

    def get_payment_status(self, obj) -> str:
        return services.occurrence_payment_status(obj, today_for(self.context["request"].user))


class OccurrenceEdit(InputSerializer):
    account = OwnedPK(queryset=Account.objects.all(), required=False, allow_null=True)
    date = serializers.DateField(required=False)
    amount = money_input(required=False)
    status = serializers.ChoiceField(
        choices=[choice for choice in Occurrence.Status.choices if choice[0] != Occurrence.Status.DELETED],
        required=False,
    )


class LoanSerializer(ModelSerializer):
    remaining = serializers.SerializerMethodField()
    amount_settled = serializers.DecimalField(source="paid", max_digits=16, decimal_places=2, read_only=True)
    status = serializers.SerializerMethodField()

    class Meta:
        model = Loan
        fields = (
            "id",
            "counterparty",
            "direction",
            "account",
            "principal",
            "opening_outstanding",
            "starts_on",
            "due",
            "disbursement",
            "remaining",
            "amount_settled",
            "status",
        )
        read_only_fields = fields

    def get_remaining(self, obj) -> str:
        return str(services.outstanding(obj))

    def get_status(self, obj) -> str:
        return services.loan_status(obj, today_for(self.context["request"].user))


class LoanCreate(InputSerializer):
    counterparty = serializers.CharField(max_length=120)
    direction = serializers.ChoiceField(choices=Loan.Direction)
    account = OwnedPK(queryset=Account.objects.all())
    principal = money_input()
    opening_outstanding = money_input(required=False)
    starts_on = serializers.DateField()
    due = serializers.DateField()
    new = serializers.BooleanField(required=False)
    disbursement = OwnedPK(queryset=Entry.objects.all(), required=False)
    disbursement_account = OwnedPK(queryset=Account.objects.all(), required=False)


class PaymentSearch(InputSerializer):
    loan = OwnedPK(queryset=Loan.objects.all(), required=False)
    occurrence = OwnedPK(queryset=Occurrence.objects.all(), required=False)
    account = OwnedPK(queryset=Account.objects.all(), required=False)
    amount = money_input(required=False)
    date = serializers.DateField(required=False)


class SettlementCreate(PaymentSearch):
    entry = OwnedPK(queryset=Entry.objects.all(), required=False)


class BudgetSerializer(ModelSerializer):
    category = OwnedPK(queryset=Category.objects.all())
    summary = serializers.SerializerMethodField()

    class Meta:
        model = Budget
        fields = ("id", "category", "start", "end", "limit", "rollover", "alert_percent", "summary")

    def validate(self, attrs):
        start = attrs.get("start", getattr(self.instance, "start", None))
        end = attrs.get("end", getattr(self.instance, "end", None))
        category = attrs.get("category", getattr(self.instance, "category", None))
        if end < start or (end - start).days > 366:
            raise serializers.ValidationError({"end": "Choose a valid budget period of up to 367 days."})
        if not 1 <= attrs.get("alert_percent", 80) <= 100:
            raise serializers.ValidationError({"alert_percent": "Use a percentage from 1 to 100."})
        overlaps = Budget.objects.filter(category=category, start__lte=end, end__gte=start)
        if self.instance:
            overlaps = overlaps.exclude(pk=self.instance.pk)
        if overlaps.exists():
            raise serializers.ValidationError("The same category already has a budget in this period.")
        return attrs

    def get_summary(self, obj) -> dict:
        return services.json_value(services.budget_summary(obj))
