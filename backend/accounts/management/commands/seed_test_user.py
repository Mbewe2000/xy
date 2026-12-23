import os
from datetime import datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from allauth.account.models import EmailAddress
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from core.dates import cycle_bounds, today_for
from money.models import (
    Account,
    Budget,
    Category,
    EntryKind,
    Loan,
    Provider,
    SavingsGoal,
    Schedule,
)
from money.planning import allocation_create
from money.services import create_entry, create_loan, materialize
from projects.models import Project
from tasks.models import Event, PriorityItem, PriorityPlan, Task

USERNAME = "planner_test"
EMAIL = "planner-test@daybook.example"


class Command(BaseCommand):
    help = "Create a local test user and seed sample planner records."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Test user seeding is available in local development only.")
        password = os.getenv("PLANNER_TEST_USER_PASSWORD")
        if not password:
            raise CommandError("Set PLANNER_TEST_USER_PASSWORD before running seed_test_user.")
        user_model = get_user_model()
        existing = user_model.objects.filter(username__iexact=USERNAME).first()
        if existing:
            if existing.email != EMAIL or existing.is_staff or not existing.check_password(password):
                raise CommandError("An existing account uses the test identity with different credentials.")
            self.stdout.write("Test account already exists.")
            return
        validate_password(password, user_model(username=USERNAME, email=EMAIL))
        user = user_model.objects.create_user(
            username=USERNAME, email=EMAIL, password=password, first_name="Maya", last_name="Banda"
        )
        EmailAddress.objects.create(user=user, email=EMAIL, verified=True, primary=True)
        day = today_for(user)
        start, end = cycle_bounds(day, user.cycle_start)
        opening = min(start, day - timedelta(days=20))
        fnb = Provider.objects.get(key="first-national-bank-zambia")
        airtel = Provider.objects.get(key="airtel-money")
        bank = Account.objects.create(
            owner=user,
            name="Everyday Bank",
            type="bank",
            provider=fnb,
            subtype="current",
            opening_date=opening,
            opening_balance=Decimal("1390"),
        )
        wallet = Account.objects.create(
            owner=user,
            name="Airtel Money",
            type="mobile_money",
            provider=airtel,
            opening_date=opening,
            opening_balance=Decimal("640"),
        )
        Account.objects.create(
            owner=user,
            name="Savings",
            type="bank",
            provider=fnb,
            subtype="savings",
            opening_date=opening,
            opening_balance=Decimal("2200"),
        )
        categories = {
            name: Category.objects.get_or_create(owner=user, name=name)[0]
            for name in (
                "Groceries",
                "Transport",
                "Utilities",
                "Housing",
                "Entertainment",
                "Salary",
                "Eating out",
            )
        }
        create_entry(
            user,
            bank,
            max(opening, day - timedelta(days=13)),
            Decimal("6200"),
            EntryKind.INCOME,
            payee="Studio salary",
            category=categories["Salary"],
        )
        for offset, label, amount, category, account in (
            (0, "Shoprite", "146.50", "Groceries", bank),
            (1, "Yango", "58", "Transport", wallet),
            (2, "The Daily Grind", "88", "Eating out", bank),
            (3, "Pick n Pay", "218", "Groceries", bank),
            (4, "Airtime bundle", "75", "Utilities", wallet),
            (5, "Arcades Cinema", "120", "Entertainment", bank),
            (6, "Weekend market", "175", "Groceries", wallet),
            (7, "City bus", "52", "Transport", bank),
            (10, "Home supplies", "135", "Groceries", bank),
        ):
            create_entry(
                user,
                account,
                day - timedelta(days=offset),
                -Decimal(amount),
                EntryKind.EXPENSE,
                payee=label,
                category=categories[category],
            )
        for name, kind, amount, account, category, due, preset in (
            ("Apartment rent", "rent", "2400", bank, "Housing", min(day + timedelta(days=3), end), "rent"),
            (
                "ZESCO electricity",
                "bill",
                "450",
                bank,
                "Utilities",
                min(day + timedelta(days=2), end),
                "electricity",
            ),
            (
                "Netflix",
                "subscription",
                "185",
                wallet,
                "Entertainment",
                day + timedelta(days=5),
                "tv_streaming",
            ),
            ("Studio salary", "income", "6200", bank, "Salary", day + timedelta(days=13), ""),
        ):
            Schedule.objects.create(
                owner=user,
                name=name,
                kind=kind,
                amount=Decimal(amount),
                account=account,
                category=categories[category],
                starts_on=due,
                frequency="monthly",
                reminder_days=2,
                biller_category=preset,
            )
        create_loan(
            user,
            counterparty="Family loan",
            direction=Loan.Direction.OWES,
            account=bank,
            principal=Decimal("650"),
            opening_outstanding=Decimal("350"),
            starts_on=day - timedelta(days=12),
            due=min(day + timedelta(days=5), end),
        )
        create_loan(
            user,
            counterparty="Lunch advance",
            direction=Loan.Direction.OWED,
            account=wallet,
            principal=Decimal("120"),
            starts_on=day - timedelta(days=2),
            due=day + timedelta(days=7),
        )
        for label, amount in (("Groceries", "1000"), ("Transport", "550"), ("Entertainment", "300")):
            Budget.objects.create(owner=user, category=categories[label], start=start, end=end, limit=amount)
        trip = SavingsGoal.objects.create(
            owner=user,
            name="Livingstone weekend",
            kind="savings",
            target="1800",
            due=day + timedelta(days=65),
        )
        allocation_create(user, trip, bank, Decimal("450"))
        SavingsGoal.objects.create(
            owner=user, name="Annual car service", kind="expense", target="1200", due=day + timedelta(days=95)
        )
        project = Project.objects.create(
            owner=user,
            title="Refresh the home office",
            description="A calmer place to work, one small upgrade at a time.",
            deadline=day + timedelta(days=18),
        )
        priorities = []
        for title, due, priority, linked in (
            ("Review the month's budget", day, 3, None),
            ("Measure the desk and shelves", day, 2, project),
            ("Pick up a few groceries", day + timedelta(days=1), 1, None),
            ("Compare desk lamps", day + timedelta(days=3), 2, project),
            ("Clear out the old drawers", day + timedelta(days=8), 1, project),
        ):
            priorities.append(
                Task.objects.create(owner=user, title=title, due=due, priority=priority, project=linked)
            )
        Task.objects.create(owner=user, title="Weekly planning session", due=day, frequency="weekly")
        daily = PriorityPlan.objects.create(owner=user, date=day, period="daily")
        PriorityItem.objects.bulk_create(
            PriorityItem(plan=daily, task=task, position=index) for index, task in enumerate(priorities[:2])
        )
        start_time = datetime.combine(day + timedelta(days=2), time(10), tzinfo=ZoneInfo(user.timezone))
        Event.objects.create(
            owner=user,
            title="Coffee with Tasha",
            starts_at=start_time,
            ends_at=start_time + timedelta(hours=1),
        )
        materialize(user, day + timedelta(days=40))
        self.stdout.write(
            self.style.SUCCESS("Created planner_test with accounts, entries, loans, plans, and tasks.")
        )
