from django.db import transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver
from django.http import FileResponse
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, MultiPartParser

from core.api import ModelSerializer, OwnedPK

from .api import FinancialView
from .models import Entry, Receipt

MAX_RECEIPT_BYTES = 8 * 1024 * 1024


class ReceiptSerializer(ModelSerializer):
    entry = OwnedPK(queryset=Entry.objects.all())

    class Meta:
        model = Receipt
        fields = ("id", "entry", "file", "filename", "mime", "created_at")
        extra_kwargs = {"file": {"write_only": True}}
        read_only_fields = ("filename", "mime")

    def validate_file(self, upload):
        if not 0 < upload.size <= MAX_RECEIPT_BYTES:
            raise serializers.ValidationError("Upload a receipt up to 8 MiB.")
        header = upload.read(16)
        upload.seek(0)
        signatures = [
            (b"%PDF-", "application/pdf"),
            (bytes.fromhex("89504e470d0a1a0a"), "image/png"),
            (bytes.fromhex("ffd8ff"), "image/jpeg"),
        ]
        self.mime = next((kind for magic, kind in signatures if header.startswith(magic)), None)
        if self.mime is None:
            raise serializers.ValidationError("Upload a PDF, PNG, or JPEG receipt.")
        return upload

    def create(self, validated_data):
        return super().create(
            {**validated_data, "filename": validated_data["file"].name[:180], "mime": self.mime}
        )


class ReceiptView(FinancialView):
    queryset = Receipt.objects.all()
    serializer_class = ReceiptSerializer
    parser_classes = [MultiPartParser, FormParser]
    http_method_names = ["get", "post", "delete", "head", "options"]

    def get_queryset(self):
        receipts = super().get_queryset()
        if self.action == "list" and (entry := self.request.query_params.get("entry")):
            receipts = receipts.filter(entry_id=serializers.UUIDField().run_validation(entry))
        return receipts

    @extend_schema(parameters=[OpenApiParameter("entry", OpenApiTypes.UUID)])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(responses=OpenApiTypes.BINARY)
    @action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        row = self.get_object()
        return FileResponse(
            row.file.open("rb"), filename=row.filename, as_attachment=True, content_type=row.mime
        )


@receiver(post_delete, sender=Receipt)
def remove_receipt_file(sender, instance, **kwargs):
    storage, filename = instance.file.storage, instance.file.name
    if filename:
        transaction.on_commit(lambda: storage.delete(filename))
