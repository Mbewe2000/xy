from django.db.models import Count, Min, Q
from rest_framework import serializers

from core.api import ModelSerializer, OwnedViewSet

from .models import Project


class ProjectSerializer(ModelSerializer):
    tasks_total = serializers.IntegerField(read_only=True)
    tasks_completed = serializers.IntegerField(read_only=True)
    next_due = serializers.DateField(read_only=True)

    class Meta:
        model = Project
        fields = (
            "id",
            "title",
            "description",
            "deadline",
            "status",
            "tasks_total",
            "tasks_completed",
            "next_due",
        )


class ProjectView(OwnedViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectSerializer

    def get_queryset(self):
        return (
            super()
            .get_queryset()
            .annotate(
                tasks_total=Count("tasks", filter=Q(tasks__parent__isnull=True)),
                tasks_completed=Count(
                    "tasks", filter=Q(tasks__parent__isnull=True, tasks__completed_at__isnull=False)
                ),
                next_due=Min("tasks__due", filter=Q(tasks__completed_at__isnull=True)),
            )
        )
