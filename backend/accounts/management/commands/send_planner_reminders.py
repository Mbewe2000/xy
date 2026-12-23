from datetime import timedelta

from allauth.account.models import EmailAddress
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.core.management.base import BaseCommand

from accounts.models import ReminderDelivery
from core.dates import today_for
from money.planning import expected_movements
from money.services import serialized_money
from tasks.calendar import dated_tasks


@serialized_money
def notify(user):
    if (
        not user.reminders_enabled
        or not EmailAddress.objects.filter(
            user=user,
            verified=True,
            email__iexact=user.email,
        ).exists()
    ):
        return False
    day = today_for(user)
    if ReminderDelivery.objects.filter(user=user, date=day).exists():
        return False
    end = day + timedelta(days=90)
    targets = [
        item for item in expected_movements(user, end, day, include_arrears=False) if item["amount"] < 0
    ]
    targets.extend(item for item in dated_tasks(user, day, end) if not item["completed_at"])
    if not any(
        item.get(field) == (item["due"] - day).days
        for item in targets
        for field in ("reminder_days", "review_days")
    ):
        return False
    sent = send_mail(
        "Planner reminder",
        f"You have upcoming items in your planner.\n\n{settings.ORIGIN}/today",
        settings.DEFAULT_FROM_EMAIL,
        [user.email],
    )
    if sent:
        ReminderDelivery.objects.create(user=user, date=day)
    return bool(sent)


class Command(BaseCommand):
    help = "Send one optional daily reminder digest per verified user with reminders due."

    def handle(self, *args, **options):
        users = get_user_model().objects.filter(is_active=True, reminders_enabled=True).iterator()
        sent = sum(notify(user) for user in users)
        self.stdout.write(f"Sent {sent} planner reminder digests.")
