from django.db import models

from core.models import OwnedRecord


class Task(OwnedRecord):
    frequency = models.CharField(
        max_length=16,
        default="once",
        choices=[
            (value, value)
            for value in ("once", "daily", "weekly", "fortnightly", "monthly", "quarterly", "annually")
        ],
    )
    interval = models.PositiveSmallIntegerField(default=1)
    repeat_until = models.DateField(null=True, blank=True)
    project = models.ForeignKey(
        "projects.Project", null=True, blank=True, on_delete=models.SET_NULL, related_name="tasks"
    )
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="subtasks"
    )
    title = models.CharField(max_length=160)
    due = models.DateField(null=True, blank=True)
    priority = models.PositiveSmallIntegerField(
        choices=[(0, "none"), (1, "low"), (2, "normal"), (3, "high")], default=0
    )
    position = models.PositiveIntegerField(default=0)
    completed_at = models.DateTimeField(null=True, blank=True)
    reminder_days = models.PositiveSmallIntegerField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["owner", "due"])]


class TaskOccurrence(OwnedRecord):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="occurrences")
    original_due = models.DateField()
    due = models.DateField()
    completed_at = models.DateTimeField(null=True, blank=True)
    skipped = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["task", "original_due"], name="task_occurrence_unique")
        ]
        indexes = [models.Index(fields=["owner", "due"])]


class Event(OwnedRecord):
    title = models.CharField(max_length=160)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()

    class Meta:
        indexes = [models.Index(fields=["owner", "starts_at"])]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(ends_at__gt=models.F("starts_at")), name="event_time_order"
            )
        ]


class CarryForward(OwnedRecord):
    task = models.ForeignKey(Task, on_delete=models.CASCADE)
    old_due = models.DateField(null=True)
    new_due = models.DateField()


class PriorityPlan(OwnedRecord):
    date = models.DateField()
    period = models.CharField(max_length=8, choices=[("daily", "Daily"), ("weekly", "Weekly")])

    class Meta:
        constraints = [models.UniqueConstraint(fields=["owner", "date", "period"], name="one_priority_plan")]

    @property
    def task_ids(self):
        return list(self.items.order_by("position").values_list("task_id", flat=True))


class PriorityItem(models.Model):
    plan = models.ForeignKey(PriorityPlan, on_delete=models.CASCADE, related_name="items")
    task = models.ForeignKey(Task, on_delete=models.CASCADE)
    position = models.PositiveSmallIntegerField()

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(position__lt=3), name="priority_position_under_three"),
            models.UniqueConstraint(fields=["plan", "position"], name="priority_plan_position"),
            models.UniqueConstraint(fields=["plan", "task"], name="priority_plan_task"),
        ]
