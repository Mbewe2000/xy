import csv

from django.db import transaction
from django.db.models import F, OuterRef, Q, Subquery, Sum
from django.db.models.deletion import RestrictedError
from django.db.models.functions import Abs
from django.http import StreamingHttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response

from core.api import OwnedViewSet, owned
from core.dates import date_range, today_for

from . import serializers as dto
from . import services
from .models import (
    ZERO,
    Account,
    Allocation,
    Budget,
    Category,
    Entry,
    EntryKind,
    Loan,
    Occurrence,
    Provider,
    Schedule,
    ScheduleKind,
    Settlement,
)


def response(data, status=200):
    return Response(services.json_value(data), status=status)


def validated(serializer, request, data=None):
    form = serializer(data=request.data if data is None else data, context={"request": request})
    form.is_valid(raise_exception=True)
    return form.validated_data


def mutation(request, operation, data, perform):
    return services.once(request.user, request.headers.get("Idempotency-Key"), operation, data, perform)


class FinancialView(OwnedViewSet):
    def create(self, request, *args, **kwargs):
        return self._locked(super().create, request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        return self._locked(super().update, request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        try:
            return self._locked(super().destroy, request, *args, **kwargs)
        except RestrictedError:
            raise serializers.ValidationError("This item is referenced by existing records.") from None

    def _locked(self, operation, request, *args, **kwargs):
        @services.serialized_money
        def run(user):
            request.user = user
            return operation(request, *args, **kwargs)

        return run(request.user)


class ProviderPagination(PageNumberPagination):
    page_size = 50

    def get_paginated_response_schema(self, schema):
        result = super().get_paginated_response_schema(schema)
        result["properties"]["custom"] = {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "type": {"type": "string"},
                    "name": {"type": "string"},
                },
            },
        }
        return result


class ProviderView(viewsets.ReadOnlyModelViewSet):
    serializer_class = dto.ProviderSerializer
    queryset = Provider.objects.all()
    pagination_class = ProviderPagination

    def get_queryset(self):
        queryset = self.queryset.filter(active=True)
        provider_type = self.request.query_params.get("type")
        if provider_type:
            queryset = queryset.filter(type=provider_type)
        for term in self.request.query_params.get("q", "")[:150].split():
            queryset = queryset.filter(Q(name__icontains=term) | Q(aliases__icontains=term))
        return queryset.order_by("type", "name")

    @extend_schema(parameters=[OpenApiParameter("type", str), OpenApiParameter("q", str)])
    def list(self, request, *args, **kwargs):
        result = super().list(request, *args, **kwargs)
        custom = Account.objects.filter(owner=request.user).exclude(custom_provider="")
        if provider_type := request.query_params.get("type"):
            custom = custom.filter(type=provider_type)
        for term in request.query_params.get("q", "")[:150].split():
            custom = custom.filter(custom_provider__icontains=term)
        names = (
            custom.order_by("type", "custom_provider").values_list("type", "custom_provider").distinct()[:50]
        )
        result.data["custom"] = [{"type": kind, "name": name} for kind, name in names]
        return result


class AccountView(FinancialView):
    queryset = Account.objects.select_related("provider")
    serializer_class = dto.AccountSerializer
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def perform_destroy(self, account):
        try:
            with transaction.atomic():
                account.delete()
        except RestrictedError:
            account.closed_on = account.closed_on or today_for(self.request.user)
            account.save(update_fields=["closed_on"])
            Schedule.objects.filter(account=account).update(account=None)
            Occurrence.objects.filter(account=account, status=Occurrence.Status.OPEN).update(account=None)
            Allocation.objects.filter(account=account, destination__isnull=True, released_at__isnull=True).update(
                released_at=timezone.now()
            )

    def get_queryset(self):
        return (
            super()
            .get_queryset()
            .annotate(
                posted_total=Sum(
                    "entries__amount",
                    filter=Q(
                        entries__date__lte=today_for(self.request.user), entries__voided_at__isnull=True
                    ),
                    default=ZERO,
                )
            )
        )

    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        def operation(request):
            account = self.get_object()
            day = today_for(request.user)
            summary = services.safe_to_spend(request.user, account, day)
            if (
                summary["balance"]
                or summary["protected_savings"]
                or services.has_open_commitment(request.user, account, day)
            ):
                raise serializers.ValidationError(
                    "Resolve this account's balance, savings, and commitments first."
                )
            account.closed_on = account.closed_on or day
            account.save(update_fields=["closed_on"])
            return Response(self.get_serializer(account).data)

        return self._locked(operation, request)


class CategoryView(FinancialView):
    queryset = Category.objects.all()
    serializer_class = dto.CategorySerializer


class BudgetView(FinancialView):
    queryset = Budget.objects.select_related("owner", "category")
    serializer_class = dto.BudgetSerializer


class EntryView(FinancialView):
    queryset = Entry.objects.all()
    serializer_class = dto.EntrySerializer
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def perform_destroy(self, entry):
        services.reverse(self.request.user, entry)

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action not in {"list", "export"}:
            return queryset
        if self.request.query_params.get("status") != "all":
            queryset = queryset.filter(voided_at__isnull=self.request.query_params.get("status") != "voided")
        params = self.request.query_params
        filters = {}
        for key, field in (("account", "account_id"), ("category", "category_id")):
            if key in params:
                filters[field] = serializers.UUIDField().run_validation(params[key])
        if group := params.get("category_group"):
            if group == "uncategorized":
                queryset = queryset.filter(category__isnull=True)
            else:
                group_id = serializers.UUIDField().run_validation(group)
                queryset = queryset.filter(Q(category_id=group_id) | Q(category__parent_id=group_id))
        if "kind" in params:
            filters["kind"] = serializers.ChoiceField(choices=EntryKind).run_validation(params["kind"])
        if params.get("unlinked") == "true":
            queryset = services.linkable_entries(queryset, self.request.user)
        if "from" in params and "to" in params:
            filters["date__range"] = date_range(self.request)
        elif "from" in params:
            filters["date__gte"] = serializers.DateField().run_validation(params["from"])
        elif "to" in params:
            filters["date__lte"] = serializers.DateField().run_validation(params["to"])
        for key, comparator in (("min", "gte"), ("max", "lte")):
            if key in params:
                queryset = queryset.alias(magnitude=Abs("amount"))
                filters[f"magnitude__{comparator}"] = dto.money_input(minimum=ZERO).run_validation(
                    params[key]
                )
        term = params.get("q", "")[:150]
        if term:
            queryset = queryset.filter(
                Q(payee__icontains=term) | Q(category__name__icontains=term)
            )
        return queryset.filter(**filters).order_by("-date", "-created_at", "pk")

    @extend_schema(
        request=dto.Posting,
        responses={201: dto.EntrySerializer},
        parameters=[OpenApiParameter("Idempotency-Key", str, OpenApiParameter.HEADER, required=True)],
    )
    def create(self, request, *args, **kwargs):
        def operation(request):
            data = validated(dto.Posting, request)
            return response(
                mutation(
                    request,
                    "entry",
                    data,
                    lambda: self.get_serializer(services.post_manual(request.user, **data)).data,
                ),
                201,
            )

        return self._locked(operation, request)

    def get_serializer_class(self):
        return dto.EntryEdit if self.action == "partial_update" else super().get_serializer_class()

    def partial_update(self, request, *args, **kwargs):
        result = super().partial_update(request, *args, **kwargs)
        return Response(dto.EntrySerializer(self.get_object()).data, status=result.status_code)

    @extend_schema(request=dto.Transfer, responses={201: dto.EntrySerializer(many=True)})
    @action(detail=False, methods=["post"])
    def transfer(self, request):
        def operation(request):
            data = validated(dto.Transfer, request)
            return response(
                mutation(
                    request,
                    "transfer",
                    data,
                    lambda: self.get_serializer(services.transfer(request.user, **data), many=True).data,
                ),
                201,
            )

        return self._locked(operation, request)

    def end_entry(self, request, unlink):
        def operation(request):
            entry = self.get_object()
            services.reverse(request.user, entry, unlink)
            entry.refresh_from_db()
            return Response(self.get_serializer(entry).data)

        return self._locked(operation, request)

    @action(detail=True, methods=["post"])
    def reverse(self, request, pk=None):
        return self.end_entry(request, False)

    @action(detail=True, methods=["post"])
    def unlink(self, request, pk=None):
        return self.end_entry(request, True)

    @extend_schema(request=dto.Posting, responses={201: dto.EntrySerializer})
    @action(detail=True, methods=["post"])
    def replace(self, request, pk=None):
        def operation(request):
            current = self.get_object()
            data = validated(dto.Posting, request)

            def correct():
                if current.voided_at or current.kind not in (
                    EntryKind.EXPENSE,
                    EntryKind.INCOME,
                    EntryKind.REFUND,
                ):
                    raise serializers.ValidationError("Choose an active manual entry to correct.")
                if current.settlements.filter(ended_at__isnull=True).exists():
                    raise serializers.ValidationError("Unlink a settlement before correcting its entry.")
                services.reverse(request.user, current)
                entry = services.post_manual(request.user, **data, replaces=current)
                if entry.kind == EntryKind.EXPENSE and (item := getattr(current, "purchase_item", None)):
                    item.entry = entry
                    item.save(update_fields=["entry"])
                return self.get_serializer(entry).data

            return response(mutation(request, "replace", {"original": current.pk, **data}, correct), 201)

        return self._locked(operation, request)

    @extend_schema(responses=OpenApiTypes.BINARY)
    @action(detail=False, methods=["get"])
    def export(self, request):
        rows = self.filter_queryset(self.get_queryset()).values_list(
            "id",
            "account__name",
            "date",
            "amount",
            "kind",
            "category__name",
            "payee",
        )

        def lines():
            writer = csv.writer(CsvBuffer())
            yield writer.writerow(["id", "account", "date", "amount", "kind", "category", "payee"])
            for row in rows.iterator(chunk_size=2000):
                yield writer.writerow([csv_text(value) for value in row])

        result = StreamingHttpResponse(lines(), content_type="text/csv; charset=utf-8")
        result["Content-Disposition"] = 'attachment; filename="transactions.csv"'
        return result


class CsvBuffer:
    def write(self, value):
        return value


def csv_text(value):
    if isinstance(value, str) and (
        value.lstrip().startswith(("=", "+", "-", "@")) or value.startswith(("\t", "\r", "\n"))
    ):
        return "'" + value
    return value


class ScheduleView(FinancialView):
    queryset = Schedule.objects.all()
    serializer_class = dto.ScheduleSerializer
    http_method_names = ["get", "post", "delete", "head", "options"]

    @extend_schema(
        parameters=[OpenApiParameter("name", str, required=True)], responses=dto.ScheduleSerializer(many=True)
    )
    @action(detail=False, methods=["get"], url_path="subscription-matches")
    def subscription_matches(self, request):
        name = serializers.CharField(max_length=120).run_validation(request.query_params.get("name"))
        today = today_for(request.user)
        matches = self.get_queryset().filter(kind=ScheduleKind.SUBSCRIPTION, name__iexact=name)
        matches = matches.filter(Q(ends_on__isnull=True) | Q(ends_on__gte=today))
        page = self.paginate_queryset(matches)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    @extend_schema(request=dto.ScheduleSerializer, responses=dto.ScheduleSerializer)
    @action(detail=True, methods=["post"], url_path="replace-future")
    def replace_future(self, request, pk=None):
        def operation(request):
            schedule = self.get_object()
            form = self.get_serializer(data=request.data)
            form.is_valid(raise_exception=True)
            start = form.validated_data["starts_on"]
            if start < today_for(request.user) or start < schedule.starts_on:
                raise serializers.ValidationError("Choose a future boundary within the original schedule.")
            if schedule.ends_on and start > schedule.ends_on:
                raise serializers.ValidationError("The replacement starts after this schedule ends.")
            services.end_schedule(schedule, start)
            new = form.save(owner=request.user)
            services.preserve_paid_occurrences(schedule, new)
            return Response(self.get_serializer(new).data, status=201)

        return self._locked(operation, request)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        def operation(request):
            services.end_schedule(self.get_object(), today_for(request.user))
            return Response(status=204)

        return self._locked(operation, request)


class OccurrenceView(FinancialView):
    queryset = Occurrence.objects.select_related("schedule").annotate(
        last_payment_account=Subquery(
            Settlement.objects.filter(occurrence=OuterRef("pk"), ended_at__isnull=True)
            .order_by("-created_at", "-pk")
            .values("entry__account_id")[:1]
        )
    )
    serializer_class = dto.OccurrenceSerializer
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def perform_destroy(self, occurrence):
        occurrence.status = Occurrence.Status.DELETED
        occurrence.save(update_fields=["status"])

    def get_queryset(self):
        queryset = services.remaining(super().get_queryset().exclude(status=Occurrence.Status.DELETED))
        if self.action == "list":
            start, end = date_range(self.request)
            due = Q(due__range=(start, end))
            if self.request.query_params.get("arrears") == "true":
                due |= Q(due__lt=start, status=Occurrence.Status.OPEN, paid__lt=F("amount"))
            queryset = queryset.filter(due)
        return queryset.order_by("due", "pk")

    def list(self, request, *args, **kwargs):
        def operation(request):
            services.materialize(request.user, date_range(request)[1])
            return super(OccurrenceView, self).list(request, *args, **kwargs)

        return self._locked(operation, request)

    @extend_schema(request=dto.OccurrenceEdit, responses=dto.OccurrenceSerializer)
    def partial_update(self, request, *args, **kwargs):
        def operation(request):
            item = self.get_object()
            data = validated(dto.OccurrenceEdit, request)
            if item.paid > ZERO and (
                data.get("amount", item.amount) < item.paid
                or data.get("status", item.status) != Occurrence.Status.OPEN
            ):
                raise serializers.ValidationError(
                    "Keep existing payments covered before editing this occurrence."
                )
            if "date" in data:
                data["due"] = data.pop("date")
            if data.get("account") and data["account"].closed_on:
                raise serializers.ValidationError("Choose an active account.")
            for field, value in data.items():
                setattr(item, field, value)
            item.save(update_fields=list(data))
            return Response(self.get_serializer(item).data)

        return self._locked(operation, request)


class LoanView(FinancialView):
    queryset = Loan.objects.all()
    serializer_class = dto.LoanSerializer
    http_method_names = ["get", "post", "delete", "head", "options"]

    def get_queryset(self):
        return services.remaining(super().get_queryset())

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False, methods=["get"])
    def totals(self, request):
        rows = self.get_queryset().order_by().values_list("direction", "opening_outstanding", "paid")
        totals = dict.fromkeys(Loan.Direction.values, ZERO)
        for direction, opening, paid in rows.iterator(chunk_size=1000):
            totals[direction] += opening - paid
        return response(totals)

    @extend_schema(request=dto.LoanCreate, responses={201: dto.LoanSerializer})
    def create(self, request, *args, **kwargs):
        def operation(request):
            data = validated(dto.LoanCreate, request)

            def create():
                loan = services.create_loan(request.user, **data)
                loan.paid = ZERO
                return self.get_serializer(loan).data

            return response(mutation(request, "loan", data, create), 201)

        return self._locked(operation, request)

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        rows = (
            self.get_object()
            .settlements.order_by("-entry__date")
            .values(
                "id",
                "entry_id",
                "entry__account_id",
                "entry__date",
                "entry__payee",
                "amount",
                "ended_at",
            )
        )
        return response(list(rows))


class MoneyActions(viewsets.GenericViewSet):
    @extend_schema(parameters=[dto.PaymentSearch], responses=dto.EntrySerializer(many=True))
    @action(detail=False, methods=["get"], url_path="payment-matches")
    def payment_matches(self, request):
        data = request.query_params.dict()
        data.pop("page", None)
        matches = services.payment_candidates(request.user, **validated(dto.PaymentSearch, request, data))
        page = self.paginate_queryset(matches)
        return self.get_paginated_response(dto.EntrySerializer(page, many=True).data)

    @extend_schema(
        request=dto.SettlementCreate,
        responses={201: OpenApiTypes.OBJECT},
        parameters=[OpenApiParameter("Idempotency-Key", str, OpenApiParameter.HEADER, required=True)],
    )
    @action(detail=False, methods=["post"])
    def settlements(self, request):
        @services.serialized_money
        def operation(user):
            data = validated(dto.SettlementCreate, request)
            return response(mutation(request, "settlement", data, lambda: services.settle(user, **data)), 201)

        return operation(request.user)

    @extend_schema(
        responses=OpenApiTypes.OBJECT,
        parameters=[OpenApiParameter("account_id", OpenApiTypes.UUID, required=True)],
    )
    @action(detail=False, methods=["get"], url_path="safe-to-spend")
    def safe_to_spend(self, request):
        @services.serialized_money
        def operation(user):
            pk = serializers.UUIDField().run_validation(request.query_params.get("account_id"))
            return response(services.safe_to_spend(user, owned(Account, user, pk)))

        return operation(request.user)
