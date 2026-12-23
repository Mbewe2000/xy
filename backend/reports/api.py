from datetime import timedelta

from django.db.models import Q
from django.http import Http404
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import serializers
from rest_framework.decorators import api_view

from core.api import owned
from core.dates import date_range, shift_months, today_for
from money.api import response
from money.models import Entry, Schedule
from money.services import serialized_money
from projects.models import Project
from tasks.models import PriorityPlan, Task

from . import services

DATE_PARAMETERS = [OpenApiParameter(name, OpenApiTypes.DATE) for name in ("from", "to")]
REPORTS = {
    "cash-flow": services.cash_flow,
    "budget-actual": services.budget_actual,
    "savings": services.savings,
    "upcoming": services.upcoming,
    "tasks": services.task_review,
}


@extend_schema(parameters=DATE_PARAMETERS, responses=OpenApiTypes.OBJECT)
@api_view(["GET"])
def report(request, report):
    formula = REPORTS.get(report)
    if formula is None:
        raise Http404
    start, end = date_range(request)

    @serialized_money
    def collect(user):
        kwargs = {}
        if report == "tasks" and "project" in request.query_params:
            key = serializers.UUIDField().run_validation(request.query_params["project"])
            kwargs["project"] = owned(Project, user, key)
        return response({"from": start, "to": end, **formula(user, start, end, **kwargs)})

    return collect(request.user)


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(["GET"])
def review(request, period):
    @serialized_money
    def collect(user):
        today = today_for(user)
        if period == "weekly":
            start = today - timedelta(days=(today.weekday() - user.week_start) % 7)
            end = start + timedelta(days=6)
        elif period == "monthly":
            start = today.replace(day=1)
            end = shift_months(start, 1) - timedelta(days=1)
        else:
            raise Http404
        priority = PriorityPlan.objects.filter(
            owner=user, date=end + timedelta(days=1), period="weekly"
        ).first()
        return response(
            {
                "from": start,
                "to": end,
                "budgets": services.budget_actual(user, start, end),
                "cash_flow": services.cash_flow(user, start, end),
                "tasks": services.task_review(user, start, end),
                "next_priorities": priority.task_ids if priority else [],
                "savings": services.savings(user, start, end) if period == "monthly" else [],
            }
        )

    return collect(request.user)


@extend_schema(parameters=[OpenApiParameter("q", str, required=True)], responses=OpenApiTypes.OBJECT)
@api_view(["GET"])
def search(request):
    text = request.query_params.get("q", "").strip()
    if not 2 <= len(text) <= 120:
        raise serializers.ValidationError({"q": "Enter between 2 and 120 characters."})
    user = request.user
    matches = {}
    for name, model, fields, label in (
        ("tasks", Task, ("title",), "title"),
        ("projects", Project, ("title", "description"), "title"),
        ("transactions", Entry, ("payee",), "payee"),
        ("billers", Schedule, ("name",), "name"),
    ):
        predicate = Q()
        for field in fields:
            predicate |= Q(**{f"{field}__icontains": text})
        rows = model.objects.filter(predicate, owner=user)
        if model is Entry:
            rows = rows.filter(voided_at__isnull=True)
        matches[name] = [
            {"id": key, "label": title}
            for key, title in rows.order_by(
                "-created_at",
                "pk",
            ).values_list("id", label)[:20]
        ]
    return response(matches)
