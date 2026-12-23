from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import serializers
from rest_framework.decorators import action

from core.api import InputSerializer, ModelSerializer, OwnedPK

from . import imports
from .api import FinancialView, response, validated
from .models import Account, ImportBatch


class PreviewInput(InputSerializer):
    account = OwnedPK(queryset=Account.objects.all())
    csv = serializers.CharField(trim_whitespace=False, max_length=imports.MAX_BYTES)
    mapping = serializers.DictField(child=serializers.CharField(max_length=120), required=False)
    date_style = serializers.ChoiceField(choices=("iso", "day_first"), default="iso")


class ImportInput(InputSerializer):
    rows = serializers.ListField(
        child=serializers.IntegerField(min_value=2), min_length=1, max_length=imports.MAX_ROWS
    )
    include_duplicates = serializers.BooleanField(default=False)


class BatchSerializer(ModelSerializer):
    class Meta:
        model = ImportBatch
        fields = ("id", "account", "created_at", "committed_at", "undone_at", "data")
        read_only_fields = fields


class ImportView(FinancialView):
    queryset = ImportBatch.objects.all()
    serializer_class = BatchSerializer
    http_method_names = ["get", "post", "delete", "head", "options"]

    @extend_schema(request=PreviewInput, responses={201: BatchSerializer})
    def create(self, request, *args, **kwargs):
        def operation(request):
            data = validated(PreviewInput, request)
            batch = imports.preview(
                request.user, data["account"], data["csv"], data.get("mapping", {}), data["date_style"]
            )
            return response(self.get_serializer(batch).data, 201)

        return self._locked(operation, request)

    @extend_schema(request=ImportInput, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["post"])
    def commit(self, request, pk=None):
        def operation(request):
            data = validated(ImportInput, request)
            batch = self.get_object()
            count = imports.commit(request.user, batch, data["rows"], data["include_duplicates"])
            return response({"id": batch.pk, "posted": count})

        return self._locked(operation, request)

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["post"])
    def undo(self, request, pk=None):
        def operation(request):
            batch = self.get_object()
            return response({"id": batch.pk, "reversed": imports.undo(request.user, batch)})

        return self._locked(operation, request)
