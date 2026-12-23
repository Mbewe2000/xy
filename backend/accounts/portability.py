from shutil import copyfileobj
from tempfile import SpooledTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile

from allauth.account.internal.flows.reauthentication import did_recently_reauthenticate
from allauth.usersessions.models import UserSession
from django.contrib.auth import logout
from django.contrib.sessions.models import Session
from django.core.exceptions import PermissionDenied
from django.http import FileResponse
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core.api import InputSerializer
from money.models import (
    Account,
    Allocation,
    Budget,
    Category,
    Entry,
    ImportBatch,
    Loan,
    Occurrence,
    PurchaseItem,
    Receipt,
    SavingsGoal,
    Schedule,
    Settlement,
)
from money.services import serialized_money
from projects.models import Project
from tasks.models import CarryForward, Event, PriorityPlan, Task, TaskOccurrence

from .api import ProfileSerializer

USER_RECORDS = (
    Account,
    Category,
    Entry,
    Schedule,
    Occurrence,
    Loan,
    Settlement,
    Budget,
    SavingsGoal,
    Allocation,
    PurchaseItem,
    ImportBatch,
    Receipt,
    Project,
    Task,
    TaskOccurrence,
    Event,
    CarryForward,
)


@extend_schema(responses=OpenApiTypes.BINARY)
@api_view(["GET"])
def export_account(request):
    import json

    from django.core.serializers.json import DjangoJSONEncoder

    def write_json(archive, name, rows):
        archive.writestr(f"{name}.json", json.dumps(rows, cls=DjangoJSONEncoder, ensure_ascii=False))

    @serialized_money
    def archive_for(user):
        output = SpooledTemporaryFile(max_size=8 * 1024 * 1024)
        try:
            with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
                write_json(archive, "profile", ProfileSerializer(user).data)
                for model in USER_RECORDS:
                    query = model.objects.filter(owner=user).order_by("pk")
                    fields = [
                        field.attname
                        for field in model._meta.concrete_fields
                        if field.attname not in {"owner_id", "file"}
                    ]
                    with archive.open(f"{model._meta.model_name}.json", "w") as part:
                        part.write(b"[")
                        for index, row in enumerate(query.values(*fields).iterator(chunk_size=1000)):
                            if index:
                                part.write(b",")
                            part.write(
                                json.dumps(row, cls=DjangoJSONEncoder, ensure_ascii=False).encode("utf-8")
                            )
                        part.write(b"]")
                for receipt in Receipt.objects.filter(owner=user).iterator():
                    with (
                        receipt.file.open("rb") as attachment,
                        archive.open(f"receipts/{receipt.pk}", "w") as part,
                    ):
                        copyfileobj(attachment, part)
                write_json(
                    archive,
                    "priorities",
                    [
                        {"date": plan.date, "period": plan.period, "tasks": plan.task_ids}
                        for plan in PriorityPlan.objects.filter(owner=user)
                    ],
                )
        except Exception:
            output.close()
            raise
        output.seek(0)
        return FileResponse(
            output, filename="planner-data.zip", as_attachment=True, content_type="application/zip"
        )

    return archive_for(request.user)


class DeleteAccount(InputSerializer):
    confirmation = serializers.ChoiceField(choices=["DELETE"])


@extend_schema(request=DeleteAccount, responses={204: None})
@api_view(["POST"])
def delete_account(request):
    form = DeleteAccount(data=request.data)
    form.is_valid(raise_exception=True)
    # Allauth's browser reauthentication endpoint records this in the server-side session.
    if not did_recently_reauthenticate(request._request):
        raise PermissionDenied("Reauthenticate in your current browser session to delete this account.")

    @serialized_money
    def delete(user):
        keys = list(UserSession.objects.filter(user=user).values_list("session_key", flat=True))
        Session.objects.filter(session_key__in=keys).delete()
        user.delete()
        logout(request._request)

    delete(request.user)
    return Response(status=204)
