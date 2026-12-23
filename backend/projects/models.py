from django.db import models

from core.models import OwnedRecord


class Project(OwnedRecord):
    class Status(models.TextChoices):
        ACTIVE = "active"
        COMPLETE = "completed"
        ARCHIVED = "archived"

    title = models.CharField(max_length=160)
    description = models.TextField(blank=True, max_length=8000)
    deadline = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=12, choices=Status, default=Status.ACTIVE)
