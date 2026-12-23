from django.contrib.auth import get_user_model
from django.db import transaction
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core.api import InputSerializer, OwnedPK

from .models import PriorityItem, PriorityPlan, Task


class PriorityInput(InputSerializer):
    date = serializers.DateField()
    period = serializers.ChoiceField(choices=("daily", "weekly"))
    tasks = serializers.ListField(child=OwnedPK(queryset=Task.objects.all()), max_length=3)

    def validate_tasks(self, values):
        if len(values) != len(set(values)):
            raise serializers.ValidationError("Choose distinct tasks.")
        return values


@extend_schema(request=PriorityInput, responses=OpenApiTypes.OBJECT)
@api_view(["PUT"])
@transaction.atomic
def priorities(request):
    get_user_model().objects.select_for_update().get(pk=request.user.pk)
    form = PriorityInput(data=request.data, context={"request": request})
    form.is_valid(raise_exception=True)
    data = form.validated_data
    tasks = data.pop("tasks")
    plan, _ = PriorityPlan.objects.get_or_create(owner=request.user, **data)
    plan.items.all().delete()
    PriorityItem.objects.bulk_create(
        [PriorityItem(plan=plan, task=task, position=index) for index, task in enumerate(tasks)]
    )
    return Response({**data, "tasks": plan.task_ids})
