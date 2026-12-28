from django.db.models import Sum
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from core.api import InputSerializer, ModelSerializer, OwnedPK, owned
from core.dates import today_for

from . import services
from .api import FinancialView, mutation, response, validated
from .models import ZERO, Account, Category, Entry, EntryKind, PurchaseItem, SavingsGoal
from .serializers import money_input


def update_target(goal):
    target = goal.items.filter(removed_at__isnull=True).aggregate(total=Sum("price", default=ZERO))["total"]
    SavingsGoal.objects.filter(pk=goal.pk).update(target=target)


class ItemSerializer(ModelSerializer):
    goal = OwnedPK(queryset=SavingsGoal.objects.filter(kind=SavingsGoal.Kind.PROJECT))
    purchased = serializers.SerializerMethodField()
    paid = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseItem
        fields = ("id", "goal", "name", "price", "entry", "purchased", "paid")
        read_only_fields = ("entry",)

    def get_purchased(self, item) -> bool:
        return bool(item.entry_id and not item.entry.voided_at)

    def get_paid(self, item) -> str | None:
        return str(-item.entry.amount) if self.get_purchased(item) else None

    def validate(self, attrs):
        item = self.instance
        if item and "goal" in attrs and attrs["goal"].pk != item.goal_id:
            raise serializers.ValidationError({"goal": "Create a new item to plan it in another project."})
        return attrs


class RecordPurchase(InputSerializer):
    entry = OwnedPK(queryset=Entry.objects.all(), required=False)
    account = OwnedPK(queryset=Account.objects.all(), required=False)
    date = serializers.DateField(required=False)
    amount = money_input(required=False)

    def validate(self, attrs):
        if "entry" in attrs and len(attrs) != 1:
            raise serializers.ValidationError("Choose an existing expense or enter a new purchase.")
        if "entry" not in attrs and "account" not in attrs:
            raise serializers.ValidationError({"account": "Choose the account used for this purchase."})
        return attrs


class PurchaseItemView(FinancialView):
    queryset = PurchaseItem.objects.select_related("goal", "entry")
    serializer_class = ItemSerializer

    def get_queryset(self):
        items = super().get_queryset().filter(removed_at__isnull=True)
        goal = self.request.query_params.get("goal")
        if self.action == "list" and goal:
            key = serializers.UUIDField().run_validation(goal)
            items = items.filter(goal=owned(SavingsGoal, self.request.user, key))
        return items

    @extend_schema(parameters=[OpenApiParameter("goal", OpenApiTypes.UUID)])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        item = serializer.save(owner=self.request.user)
        update_target(item.goal)

    def perform_update(self, serializer):
        item = serializer.save()
        update_target(item.goal)

    def perform_destroy(self, item):
        if item.entry_id and not item.entry.voided_at:
            item.removed_at = timezone.now()
            item.save(update_fields=["removed_at"])
        else:
            item.delete()
        update_target(item.goal)

    @extend_schema(
        request=RecordPurchase,
        responses={200: ItemSerializer},
        parameters=[OpenApiParameter("Idempotency-Key", str, OpenApiParameter.HEADER, required=True)],
    )
    @action(detail=True, methods=["post"])
    def purchase(self, request, pk=None):
        def operation(request):
            item = self.get_object()
            data = validated(RecordPurchase, request)

            def record():
                if item.entry_id and not item.entry.voided_at:
                    raise serializers.ValidationError("A transaction is already linked to this item.")
                entry = data.get("entry")
                generated = entry is None
                category, _ = Category.objects.get_or_create(owner=request.user, name="Saving projects", parent=None)
                if generated:
                    entry = services.create_entry(
                        request.user, data["account"], data.get("date") or today_for(request.user),
                        -data.get("amount", item.price), EntryKind.EXPENSE, payee=item.name, category=category,
                    )
                else:
                    services.available_link(entry, EntryKind.EXPENSE, -1)
                    entry.category = category
                    entry.save(update_fields=["category"])
                item.entry = entry
                item.generated_entry = generated
                item.save(update_fields=["entry", "generated_entry"])
                return self.get_serializer(item).data

            return response(mutation(request, "purchase_item", {"item": item.pk, **data}, record))

        return self._locked(operation, request)

    @extend_schema(request=None, responses={200: ItemSerializer})
    @action(detail=True, methods=["post"], url_path="undo-purchase")
    def undo_purchase(self, request, pk=None):
        def operation(request):
            item = self.get_object()
            if item.entry_id and item.generated_entry:
                services.reverse(request.user, item.entry)
            item.entry = None
            item.generated_entry = False
            item.save(update_fields=["entry", "generated_entry"])
            return Response(self.get_serializer(item).data)

        return self._locked(operation, request)
