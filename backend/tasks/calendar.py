from datetime import timedelta
from zoneinfo import ZoneInfo

from django.db.models import Q
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view

from core.dates import date_range, repeat_dates, today_for
from money.api import response
from money.planning import expected_movements
from money.services import serialized_money
from projects.models import Project

from .models import PriorityPlan, Task, TaskOccurrence


def dated_tasks(user, start, end):
    tasks = Task.objects.filter(owner=user, due__lte=end).filter(Q(due__gte=start) | ~Q(frequency="once"))
    overrides = (
        TaskOccurrence.objects.filter(owner=user)
        .select_related("task")
        .filter(
            Q(original_due__range=(start, end)) | Q(due__range=(start, end)),
        )
    )
    changes = {(item.task_id, item.original_due): item for item in overrides}
    for item in overrides:
        if item.original_due < start or item.original_due > end:
            if not item.skipped and start <= item.due <= end:
                yield occurrence_item(item.task, item.due, item.original_due, item.completed_at)
    for task in tasks:
        limit = min(end, task.repeat_until) if task.repeat_until else end
        for original in repeat_dates(task.due, task.frequency, limit, lower=start, interval=task.interval):
            item = changes.get((task.pk, original))
            if item is None:
                yield occurrence_item(task, original, original, task.completed_at)
            elif not item.skipped and start <= item.due <= end:
                yield occurrence_item(task, item.due, original, item.completed_at)


def occurrence_item(task, due, original, completed_at):
    return {
        "id": task.pk,
        "type": "task",
        "label": task.title,
        "due": due,
        "original_due": original,
        "project_id": task.project_id,
        "completed_at": completed_at,
        "reminder_days": task.reminder_days,
    }


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(["GET"])
def calendar(request):
    @serialized_money
    def collect(user):
        start, end = date_range(request)
        types = set(request.query_params.get("types", "task,project,loan,occurrence,event").split(","))
        items = []
        if "task" in types:
            items.extend(dated_tasks(user, start, end))
        if "project" in types:
            projects = Project.objects.filter(owner=user, deadline__range=(start, end)).exclude(
                status=Project.Status.ARCHIVED
            )
            items.extend(
                {"id": p.pk, "type": "project", "label": p.title, "due": p.deadline} for p in projects
            )
        if {"loan", "occurrence"} & types:
            items.extend(
                item
                for item in expected_movements(user, end, start, include_arrears=False)
                if item["type"] in types
            )
        if "event" in types:
            from .events import calendar_events

            items.extend(calendar_events(user, start, end))
        items.sort(key=lambda item: (item["due"], item["type"], item["label"], item["id"]))
        return response({"start": start, "end": end, "items": items})

    return collect(request.user)


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(["GET"])
def today(request):
    @serialized_money
    def collect(user):
        from rest_framework import serializers

        from core.api import owned
        from money.models import Account
        from money.services import safe_to_spend

        day = today_for(user)
        end = day + timedelta(days=7)
        zone = ZoneInfo(user.timezone)
        overdue = Task.objects.filter(owner=user, frequency="once", due__lt=day, completed_at__isnull=True)
        tasks = [
            occurrence_item(task, task.due, task.due, None) for task in overdue.order_by("due", "pk")[:50]
        ]
        tasks.extend(dated_tasks(user, day, end))
        pending = sorted(
            expected_movements(user, end), key=lambda item: (item["due"], item["label"], item["id"])
        )
        key = request.query_params.get("account_id")
        account = (
            owned(Account, user, serializers.UUIDField().run_validation(key))
            if key
            else (
                Account.objects.filter(owner=user, closed_on__isnull=True).exclude(subtype="savings")
                .order_by("created_at", "pk")
                .first()
            )
        )
        priorities = PriorityPlan.objects.filter(owner=user, period="daily", date=day).first()
        return response(
            {
                "date": day,
                "timezone": zone.key,
                "tasks": tasks,
                "commitments": pending,
                "priorities": priorities.task_ids if priorities else [],
                "safe_to_spend": safe_to_spend(user, account, day) if account else None,
            }
        )

    return collect(request.user)
