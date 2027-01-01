from uuid import uuid4

from django.contrib.auth.models import AbstractUser
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models.functions import Lower


class User(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    email = models.EmailField()
    timezone = models.CharField(max_length=64, default="Africa/Lusaka")
    currency = models.CharField(max_length=3, default="ZMW")
    cycle_start = models.PositiveSmallIntegerField(
        default=1, validators=[MinValueValidator(1), MaxValueValidator(31)]
    )
    week_start = models.PositiveSmallIntegerField(default=0, validators=[MaxValueValidator(6)])
    privacy_mode = models.BooleanField(default=False)
    theme = models.CharField(
        max_length=6, choices=[(v, v) for v in ("normal", "glass", "system", "light", "dark")], default="normal"
    )
    card_design = models.CharField(
        max_length=16,
        choices=[(v, v) for v in ("jade", "chrome", "ember", "tide", "silk", "plasma")],
        default="jade",
    )
    reminders_enabled = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(Lower("username"), name="accounts_username_ci"),
            models.UniqueConstraint(Lower("email"), condition=~models.Q(email=""), name="accounts_email_ci"),
        ]


class ReminderDelivery(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    date = models.DateField()
    delivered_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "date"], name="accounts_daily_digest_once")]
