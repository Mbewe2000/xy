from collections import defaultdict
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db.models import Q, Sum
from django.db.models.functions import Coalesce

from money.models import ZERO, Budget, Entry, EntryKind, SavingsGoal
from money.planning import expected_movements, goal_progress
from money.services import budget_summary, net_spend
from tasks.calendar import dated_tasks
from tasks.models import CarryForward, Task


def cash_flow(user, start, end):
    entries = Entry.objects.filter(owner=user, date__range=(start, end), voided_at__isnull=True).exclude(
        kind=EntryKind.TRANSFER,
    )
    names = ("earned_income", "expenses", "refunds", "loan_movements", "adjustments", "net_change")
    totals = dict.fromkeys(names, ZERO)
    series = defaultdict(lambda: dict.fromkeys(names, ZERO))
    categories = {"expenses": defaultdict(lambda: ZERO), "income": defaultdict(lambda: ZERO)}
    labels = {
        EntryKind.INCOME: "earned_income",
        EntryKind.EXPENSE: "expenses",
        EntryKind.FEE: "expenses",
        EntryKind.REFUND: "refunds",
        EntryKind.LOAN: "loan_movements",
        EntryKind.ADJUSTMENT: "adjustments",
    }
    grouped = entries.order_by().values(
        "date", "kind",
        group_id=Coalesce("category__parent_id", "category_id"),
        group_name=Coalesce("category__parent__name", "category__name"),
    ).annotate(total=Sum("amount"))
    for row in grouped:
        date, kind, total = row["date"], row["kind"], row["total"]
        label = labels[kind]
        value = -total if label == "expenses" else total
        for bucket in (series[date], totals):
            bucket[label] += value
            bucket["net_change"] += total
        if label in ("expenses", "earned_income"):
            category = row["group_name"] or ("Fees" if kind == EntryKind.FEE else "Uncategorized")
            target = categories["expenses" if label == "expenses" else "income"]
            target[row["group_id"], category] += value
    return {
        "totals": totals,
        "series": [{"date": day, **values} for day, values in sorted(series.items())],
        "categories": {
            group: [
                {"id": key, "label": label, "amount": amount}
                for (key, label), amount in sorted(amounts.items(), key=lambda item: (-item[1], item[0][1]))
                if amount > ZERO
            ]
            for group, amounts in categories.items()
        },
    }


def budget_actual(user, start, end):
    rows = Budget.objects.filter(owner=user, start__lte=end, end__gte=start).select_related(
        "category", "owner"
    )
    result = []
    for row in rows.order_by("start", "category__name"):
        partial_start, partial_end = max(start, row.start), min(end, row.end)
        result.append(
            {
                "id": row.pk,
                "category_id": row.category_id,
                "label": row.category.name,
                "start": row.start,
                "end": row.end,
                "spend_from": partial_start,
                "spend_to": partial_end,
                "period_spent": net_spend(user, row.category, partial_start, partial_end),
                "limit": row.limit,
                **budget_summary(row),
            }
        )
    return {"series": result}


def savings(user, start, end):
    from core.dates import today_for

    day = today_for(user)
    zone = ZoneInfo(user.timezone)
    goals = SavingsGoal.objects.filter(owner=user).annotate(
        period_added=Sum(
            "allocations__amount",
            filter=Q(
                allocations__created_at__gte=datetime.combine(start, time.min, zone),
                allocations__created_at__lt=datetime.combine(end + timedelta(days=1), time.min, zone),
                allocations__released_at__isnull=True,
            ),
            default=ZERO,
        )
    )
    return {
        "series": [
            {
                "id": row.pk, "label": row.name, "target": row.target, "due": row.due,
                "period_added": row.period_added, **goal_progress(row, day),
            }
            for row in goals.order_by("name", "pk")
        ]
    }


def upcoming(user, start, end):
    items = sorted(
        expected_movements(user, end, start), key=lambda item: (item["due"], item["label"], item["id"])
    )
    buckets = defaultdict(lambda: {"incoming": ZERO, "outgoing": ZERO})
    for item in items:
        bucket = item["due"] - timedelta(days=(item["due"].weekday() - user.week_start) % 7)
        amount = item["amount"]
        buckets[bucket]["incoming" if amount > ZERO else "outgoing"] += abs(amount)
    return {"items": items, "series": [{"week": day, **value} for day, value in sorted(buckets.items())]}


def task_review(user, start, end, project=None):
    zone = ZoneInfo(user.timezone)
    start_time = datetime.combine(start, time.min, tzinfo=zone)
    end_time = datetime.combine(end + timedelta(days=1), time.min, tzinfo=zone)
    all_tasks = Task.objects.filter(owner=user)
    if project:
        all_tasks = all_tasks.filter(project=project)
    completed = list(
        all_tasks.filter(completed_at__gte=start_time, completed_at__lt=end_time).values(
            "id", "title", "completed_at", "project_id"
        )
    )
    for task in all_tasks.filter(
        occurrences__completed_at__gte=start_time, occurrences__completed_at__lt=end_time
    ).values(
        "id",
        "title",
        "project_id",
        "occurrences__completed_at",
        "occurrences__original_due",
    ):
        completed.append(
            {
                "id": task["id"],
                "title": task["title"],
                "project_id": task["project_id"],
                "completed_at": task["occurrences__completed_at"],
                "original_due": task["occurrences__original_due"],
            }
        )
    still_open = [
        item
        for item in dated_tasks(user, start, end)
        if not item["completed_at"] and (project is None or item["project_id"] == project.pk)
    ]
    unscheduled = (
        all_tasks.filter(completed_at__isnull=True, frequency="once")
        .filter(
            Q(due__lt=start) | Q(due__isnull=True),
        )
        .order_by("due", "pk")
    )
    still_open.extend(
        {"id": row.pk, "label": row.title, "due": row.due, "project_id": row.project_id}
        for row in unscheduled[:200]
    )
    carried = CarryForward.objects.filter(owner=user, created_at__gte=start_time, created_at__lt=end_time)
    if project:
        carried = carried.filter(task__project=project)
    return {
        "completed": sorted(completed, key=lambda row: row["completed_at"]),
        "open": still_open,
        "carried": list(carried.values("task_id", "old_due", "new_due", "created_at")),
    }
