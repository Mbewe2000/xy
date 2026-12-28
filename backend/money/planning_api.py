from datetime import timedelta

from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from core.api import InputSerializer, ModelSerializer, OwnedPK, owned
from core.dates import today_for

from . import planning, services
from .api import AccountView, FinancialView, mutation, response, validated
from .models import ZERO, Account, Allocation, Occurrence, SavingsGoal
from .serializers import money_input


class ReconcilePreview(InputSerializer):
    date = serializers.DateField()
    actual = serializers.DecimalField(max_digits=16, decimal_places=2)


class ReconcileInput(ReconcilePreview):
    expected = serializers.DecimalField(max_digits=16, decimal_places=2)
    reason = serializers.CharField(max_length=4000)


class PlannedAccountView(AccountView):
    @extend_schema(parameters=[ReconcilePreview], responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["get"], url_path="reconciliation-preview")
    def reconciliation_preview(self, request, pk=None):
        data = validated(ReconcilePreview, request, request.query_params.dict())
        account = self.get_object()
        services.validate_post(request.user, account, data["date"])
        recorded = services.balance(account, data["date"])
        return response(
            {
                "date": data["date"],
                "actual": data["actual"],
                "expected": recorded,
                "difference": data["actual"] - recorded,
            }
        )

    @extend_schema(request=ReconcileInput, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["post"])
    def reconcile(self, request, pk=None):
        def operation(request):
            data = validated(ReconcileInput, request)
            account = self.get_object()
            return response(
                mutation(
                    request,
                    "reconcile",
                    {"account": account.pk, **data},
                    lambda: planning.reconcile(request.user, account, **data),
                ),
                201,
            )

        return self._locked(operation, request)

    @extend_schema(parameters=[OpenApiParameter("to", OpenApiTypes.DATE)], responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["get"])
    def forecast(self, request, pk=None):
        def operation(request):
            end = serializers.DateField().run_validation(
                request.query_params.get("to", (today_for(request.user) + timedelta(days=31)).isoformat()),
            )
            return response(planning.forecast(request.user, self.get_object(), end))

        return self._locked(operation, request)


class GoalSerializer(ModelSerializer):
    progress = serializers.SerializerMethodField()

    class Meta:
        model = SavingsGoal
        fields = ("id", "name", "emoji", "kind", "target", "due", "progress")

    def validate(self, attrs):
        current = self.instance
        kind = attrs.get("kind", getattr(current, "kind", None))
        if current and kind != current.kind:
            raise serializers.ValidationError({"kind": "The type of an existing goal is fixed."})
        if kind == SavingsGoal.Kind.PROJECT:
            if "target" in attrs:
                raise serializers.ValidationError({"target": "A project's items determine its target."})
        elif attrs.get("target", getattr(current, "target", ZERO)) <= ZERO:
            raise serializers.ValidationError({"target": "Enter a positive savings target."})
        return attrs

    def get_progress(self, goal) -> dict:
        return services.json_value(planning.goal_progress(goal, today_for(self.context["request"].user)))


class GoalView(FinancialView):
    queryset = SavingsGoal.objects.all()
    serializer_class = GoalSerializer

    def get_queryset(self):
        goals = super().get_queryset()
        kind = self.request.query_params.get("kind")
        if self.action == "list" and kind:
            if kind == "standard":
                return goals.exclude(kind=SavingsGoal.Kind.PROJECT)
            return goals.filter(kind=kind)
        return goals

    @extend_schema(parameters=[OpenApiParameter("kind", str)])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)


class AllocationSerializer(ModelSerializer):
    class Meta:
        model = Allocation
        fields = (
            "id",
            "goal",
            "account",
            "destination",
            "amount",
            "transfer_id",
            "replaces",
            "converted_to",
            "released_at",
            "created_at",
        )
        read_only_fields = fields


class AllocationCreate(InputSerializer):
    goal = OwnedPK(queryset=SavingsGoal.objects.all())
    account = OwnedPK(queryset=Account.objects.all())
    amount = money_input()
    destination = OwnedPK(queryset=Account.objects.all(), required=False)
    prior = OwnedPK(queryset=Allocation.objects.all(), required=False)


class ConvertReserve(InputSerializer):
    occurrence = OwnedPK(queryset=Occurrence.objects.all())


class AllocationView(FinancialView):
    queryset = Allocation.objects.all()
    serializer_class = AllocationSerializer
    http_method_names = ["get", "post", "delete", "head", "options"]

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action == "list" and (goal := self.request.query_params.get("goal")):
            key = serializers.UUIDField().run_validation(goal)
            queryset = queryset.filter(goal=owned(SavingsGoal, self.request.user, key))
        return queryset

    @extend_schema(parameters=[OpenApiParameter("goal", OpenApiTypes.UUID)])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(request=AllocationCreate, responses={201: AllocationSerializer})
    def create(self, request, *args, **kwargs):
        def operation(request):
            data = validated(AllocationCreate, request)
            return response(
                mutation(
                    request,
                    "allocation",
                    data,
                    lambda: self.get_serializer(planning.allocation_create(request.user, **data)).data,
                ),
                201,
            )

        return self._locked(operation, request)

    @action(detail=True, methods=["post"])
    def release(self, request, pk=None):
        from django.utils import timezone

        def operation(request):
            row = self.get_object()
            if row.transfer_id:
                raise serializers.ValidationError("Reverse the savings transfer to undo this allocation.")
            if not row.released_at:
                row.released_at = timezone.now()
                row.save(update_fields=["released_at"])
            return Response(self.get_serializer(row).data)

        return self._locked(operation, request)

    @extend_schema(request=ConvertReserve, responses={204: None})
    @action(detail=True, methods=["post"])
    def convert(self, request, pk=None):
        def operation(request):
            data = validated(ConvertReserve, request)
            planning.convert_reserve(request.user, self.get_object(), data["occurrence"])
            return Response(status=204)

        return self._locked(operation, request)
