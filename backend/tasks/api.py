from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from core.api import InputSerializer, ModelSerializer, OwnedPK, OwnedViewSet
from core.dates import repeat_dates, today_for
from projects.models import Project

from .models import CarryForward, Task, TaskOccurrence


class TaskSerializer(ModelSerializer):
    project_id = OwnedPK(queryset=Project.objects.all(), source="project", allow_null=True, required=False)
    completed = serializers.BooleanField(write_only=True, required=False)
    parent = OwnedPK(queryset=Task.objects.all(), allow_null=True, required=False)

    class Meta:
        model = Task
        fields = (
            "id",
            "project_id",
            "title",
            "due",
            "priority",
            "position",
            "parent",
            "reminder_days",
            "completed",
            "completed_at",
            "frequency",
            "interval",
            "repeat_until",
        )
        read_only_fields = ("completed_at",)

    def validate(self, attrs):
        frequency = attrs.get("frequency", getattr(self.instance, "frequency", "once"))
        due = attrs.get("due", getattr(self.instance, "due", None))
        repeat_until = attrs.get("repeat_until", getattr(self.instance, "repeat_until", None))
        interval = attrs.get("interval", getattr(self.instance, "interval", 1))
        if frequency != "once" and (not due or interval < 1 or repeat_until and repeat_until < due):
            raise serializers.ValidationError(
                "Repeating tasks need a start date, valid interval, and optional end date."
            )
        if (
            self.instance
            and self.instance.occurrences.exists()
            and ({"frequency", "interval", "due"} & attrs.keys())
        ):
            raise serializers.ValidationError("Use occurrence edits or end the series and create a new one.")
        project = attrs.get("project", getattr(self.instance, "project", None))
        parent = attrs.get("parent", getattr(self.instance, "parent", None))
        if parent:
            if (
                parent.parent_id
                or parent == self.instance
                or (self.instance and self.instance.subtasks.exists())
            ):
                raise serializers.ValidationError({"parent": "Choose a top-level task."})
            if "project" in attrs and project != parent.project:
                raise serializers.ValidationError({"project_id": "A subtask shares its parent's project."})
            project = attrs["project"] = parent.project
        if (
            project
            and project.status == Project.Status.ARCHIVED
            and project != getattr(self.instance, "project", None)
        ):
            raise serializers.ValidationError(
                {"project_id": "Restore this project before assigning new tasks."}
            )
        if "completed" in attrs:
            if frequency != "once":
                raise serializers.ValidationError("Complete an individual occurrence of a repeating task.")
            complete = attrs.pop("completed")
            previous = getattr(self.instance, "completed_at", None)
            attrs["completed_at"] = (previous or timezone.now()) if complete else None
        return attrs

    def update(self, instance, validated_data):
        moved = "project" in validated_data
        task = super().update(instance, validated_data)
        if moved:
            task.subtasks.update(project=task.project)
        return task


class OccurrenceInput(InputSerializer):
    original_due = serializers.DateField()
    due = serializers.DateField(required=False)
    completed = serializers.BooleanField(required=False)
    skipped = serializers.BooleanField(required=False)


class CarryInput(InputSerializer):
    due = serializers.DateField()


class TaskView(OwnedViewSet):
    queryset = Task.objects.select_related("project", "parent")
    serializer_class = TaskSerializer

    @extend_schema(request=CarryInput, responses=TaskSerializer)
    @action(detail=True, methods=["post"], url_path="carry-forward")
    @transaction.atomic
    def carry_forward(self, request, pk=None):
        task = self.get_object()
        task = Task.objects.select_for_update().get(pk=task.pk)
        form = CarryInput(data=request.data)
        form.is_valid(raise_exception=True)
        due = form.validated_data["due"]
        if task.completed_at or task.frequency != "once" or due < today_for(request.user):
            raise serializers.ValidationError(
                "Choose a current or future date for an unfinished, one-off task."
            )
        if task.due != due:
            CarryForward.objects.create(owner=request.user, task=task, old_due=task.due, new_due=due)
            task.due = due
            task.save(update_fields=["due"])
        return Response(self.get_serializer(task).data)

    @extend_schema(request=OccurrenceInput, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["post"])
    @transaction.atomic
    def occurrence(self, request, pk=None):
        task = self.get_object()
        Task.objects.select_for_update().get(pk=task.pk)
        task.refresh_from_db()
        form = OccurrenceInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        original = data.pop("original_due")
        if (
            task.frequency == "once"
            or not task.due
            or (task.repeat_until and original > task.repeat_until)
            or not any(
                repeat_dates(task.due, task.frequency, original, lower=original, interval=task.interval)
            )
        ):
            raise serializers.ValidationError("This date is not part of the repeating task.")
        row, _ = TaskOccurrence.objects.get_or_create(
            owner=request.user, task=task, original_due=original, defaults={"due": original}
        )
        if "completed" in data:
            data["completed_at"] = (row.completed_at or timezone.now()) if data.pop("completed") else None
        for field, value in data.items():
            setattr(row, field, value)
        row.save(update_fields=list(data))
        return Response(
            {
                "task": task.pk,
                "original_due": original,
                "due": row.due,
                "completed_at": row.completed_at,
                "skipped": row.skipped,
            }
        )

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action != "list":
            return queryset
        filters = self.request.query_params
        project = filters.get("project")
        if project:
            queryset = queryset.filter(project_id=serializers.UUIDField().run_validation(project))
        if filters.get("view") == "inbox":
            queryset = queryset.filter(project__isnull=True, completed_at__isnull=True)
        day = today_for(self.request.user)
        lookups = {"today": {"due": day}, "upcoming": {"due__gt": day}, "overdue": {"due__lt": day}}
        if filters.get("view") in lookups:
            queryset = queryset.filter(completed_at__isnull=True, **lookups[filters["view"]])
        return queryset.order_by("position", "due", "pk")
