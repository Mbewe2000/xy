import os
from datetime import datetime, time, timedelta
from decimal import Decimal
from random import Random
from zoneinfo import ZoneInfo

from allauth.account.models import EmailAddress
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from accounts.models import ReminderDelivery
from core.dates import cycle_bounds, shift_months, today_for
from money.category_defaults import STARTER_CATEGORIES
from money.models import (
    Account,
    Allocation,
    Budget,
    Category,
    Entry,
    EntryKind,
    ImportBatch,
    Loan,
    Mutation,
    Occurrence,
    Provider,
    PurchaseItem,
    Receipt,
    SavingsGoal,
    Schedule,
)
from money.planning import allocation_create
from money.services import create_entry, create_loan, materialize, settle, transfer
from projects.models import Project
from tasks.models import Event, PriorityItem, PriorityPlan, Task

USERNAME = "planner_test"
EMAIL = "planner-test@daybook.example"


class Command(BaseCommand):
    help = "Seed the local planner_test account with 12 full months plus the current month."

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset", action="store_true",
            help="Replace only planner_test's planner records. Keep its login and preferences.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Test user seeding is available in local development only.")
        users = get_user_model()
        user = users.objects.select_for_update().filter(username__iexact=USERNAME).first()
        if options["reset"]:
            if not user or user.username != USERNAME or user.email != EMAIL or user.is_staff or user.is_superuser:
                raise CommandError("Reset requires the existing non-staff planner_test identity.")
            self.clear_planner(user)
        else:
            password = os.getenv("PLANNER_TEST_USER_PASSWORD")
            if not password:
                raise CommandError("Set PLANNER_TEST_USER_PASSWORD before running seed_test_user.")
            if user:
                if user.email != EMAIL or user.is_staff or user.is_superuser or not user.check_password(password):
                    raise CommandError("An existing account uses the test identity with different credentials.")
                self.stdout.write("Test account already exists.")
                return
            validate_password(password, users(username=USERNAME, email=EMAIL))
            user = users.objects.create_user(
                username=USERNAME, email=EMAIL, password=password, first_name="Maya", last_name="Banda"
            )
            EmailAddress.objects.create(user=user, email=EMAIL, verified=True, primary=True)

        today = today_for(user)
        opening = shift_months(today, -12, 1)
        self.seed_money(user, opening, today)
        self.seed_planner(user, opening, today)
        entries = Entry.objects.filter(owner=user)
        if entries.dates("date", "month").count() != 13 or not entries.filter(date=today).exists():
            raise CommandError("Incomplete transaction history. Rolling back the seed.")
        self.stdout.write(self.style.SUCCESS(
            f"Seeded {USERNAME} with {entries.count()} ledger entries from {opening} through {today}."
        ))

    @staticmethod
    def clear_planner(user):
        # Remove dependants before restricted ledger entries and accounts. Schedules
        # own occurrences and settlements, goals own allocations and shopping items.
        for model in (
            Receipt, Mutation, SavingsGoal, Schedule, Loan, Entry, ImportBatch, Account, Category,
            PriorityPlan, Task, Event, Project,
        ):
            model.objects.filter(owner=user).delete()
        ReminderDelivery.objects.filter(user=user).delete()
        Category.objects.bulk_create(Category(owner=user, name=name) for name in STARTER_CATEGORIES)

    def seed_money(self, user, opening, today):
        rng = Random(42)
        categories = {row.name: row for row in Category.objects.filter(owner=user)}
        bank_provider = Provider.objects.get(key="first-national-bank-zambia")
        wallet_provider = Provider.objects.get(key="airtel-money")

        def account(name, kind, amount, provider=None, subtype=""):
            return Account.objects.create(
                owner=user, name=name, type=kind, provider=provider, subtype=subtype,
                opening_date=opening, opening_balance=amount,
            )

        bank = account("Everyday Bank", "bank", 2600, bank_provider, "current")
        wallet = account("Airtel Money", "mobile_money", 540, wallet_provider)
        cash = account("Cash", "cash", 360)
        savings = account("Savings", "bank", 1200, bank_provider, "savings")
        emergency = SavingsGoal.objects.create(owner=user, name="Emergency fund", kind="savings", target=12000, emoji="🛟")

        for name, kind, amount, source, category, due, preset in (
            ("Studio salary", "income", 7400, bank, "Salary", 1, ""),
            ("ZESCO electricity", "bill", 425, bank, "Utilities", 3, "electricity"),
            ("Apartment rent", "rent", 2400, bank, "Housing", 4, "rent"),
            ("Netflix", "subscription", 185, wallet, "Entertainment", 6, "tv_streaming"),
            ("Home internet", "bill", 500, bank, "Utilities", 10, "internet"),
            ("Spotify", "subscription", 35, bank, "Entertainment", 16, "tv_streaming"),
        ):
            Schedule.objects.create(
                owner=user, name=name, kind=kind, amount=amount, account=source,
                category=categories[category], starts_on=opening.replace(day=due),
                frequency="monthly", reminder_days=2, biller_category=preset,
            )
        materialize(user, today + timedelta(days=40))
        for index in range(13):
            month = shift_months(opening, index)
            end = min(today, cycle_bounds(month, 1)[1])
            # Link payments and deposits to the schedule, leaving future items open.
            for bill in Occurrence.objects.filter(owner=user, due__range=(month, end)).order_by("due"):
                settle(user, occurrence=bill, date=bill.due)
            self.monthly_activity(user, month, today, rng, bank, wallet, cash, categories)
            deposit_date = month.replace(day=7)
            if deposit_date <= today:
                amount = Decimal(rng.choice((500, 550, 600, 650, 700)))
                movement = transfer(user, bank, savings, deposit_date, amount)[0]
                allocation = Allocation.objects.create(
                    owner=user, goal=emergency, account=bank, destination=savings,
                    transfer_id=movement.transfer_id, amount=amount,
                )
                # Savings reports group by the allocation timestamp, not the entry date.
                Allocation.objects.filter(pk=allocation.pk).update(
                    created_at=datetime.combine(deposit_date, time(10), ZoneInfo(user.timezone))
                )
        self.seed_budgets(user, categories, today)
        self.seed_loans(user, bank, wallet, today)
        self.seed_goals(user, bank, categories, today)

    @staticmethod
    def monthly_activity(user, month, today, rng, bank, wallet, cash, categories):
        transfer(user, bank, wallet, month, Decimal("1100"))
        transfer(user, bank, cash, month, Decimal("490"))
        payday = month.replace(day=15)
        if payday <= today:
            create_entry(
                user, bank, payday, Decimal(rng.randrange(400, 1100, 50)), EntryKind.INCOME,
                payee=rng.choice(("Logo design", "Photography", "Website maintenance")),
                category=categories["Freelance"],
            )

        # Vary the merchant, date and price without changing the sample on every refresh.
        for category, source, vendors, days, low, high in (
            ("Food", bank, ("Shoprite", "Pick n Pay", "Choppies"), (1, 10, 18, 25), 145, 325),
            ("Transport", wallet, ("Yango", "Ulendo"), (1, 5, 13, 20, 26), 40, 92),
            ("Food", wallet, ("The Daily Grind", "Hungry Lion", "Debonairs"), (4, 11, 19), 72, 130),
            ("Utilities", wallet, ("Airtel data", "Airtime"), (2, 17), 50, 95),
            ("Transport", cash, ("City bus",), (3, 9, 16, 23), 25, 46),
            ("Food", cash, ("Lusaka City Market", "Weekend market"), (7, 21), 95, 165),
            ("Transport", bank, ("TotalEnergies", "Puma Energy"), (12,), 220, 460),
            ("Shopping", bank, ("Home supplies", "PEP", "Bata"), (6, 22), 90, 260),
            ("Entertainment", bank, ("Arcades Cinema", "Movie night"), (14,), 80, 175),
            ("Health", bank, ("Pharmacy", "Dental check-up"), (24,), 80, 250),
        ):
            for day in days:
                when = month.replace(day=day if day == 1 else day + rng.randint(-1, 1))
                if when <= today:
                    cost = Decimal(rng.randint(low * 100, high * 100)) / 100
                    create_entry(
                        user, source, when, -cost, EntryKind.EXPENSE,
                        payee=rng.choice(vendors), category=categories[category],
                    )

    @staticmethod
    def seed_budgets(user, categories, today):
        limits = {"Food": 1550, "Transport": 900, "Entertainment": 350, "Utilities": 1100, "Shopping": 420}
        current, _ = cycle_bounds(today, user.cycle_start)
        budgets = []
        for offset in range(-12, 1):
            start = shift_months(current, offset, user.cycle_start)
            end = cycle_bounds(start, user.cycle_start)[1]
            for name, limit in limits.items():
                budgets.append(Budget(owner=user, category=categories[name], start=start, end=end, limit=limit))
        Budget.objects.bulk_create(budgets)

    @staticmethod
    def seed_loans(user, bank, wallet, today):
        for name, direction, source, principal, age, days_due in (
            ("Laptop repair", Loan.Direction.OWES, bank, 900, 320, -290),
            ("Travel advance", Loan.Direction.OWED, wallet, 250, 195, -178),
            ("Family loan", Loan.Direction.OWES, bank, 650, 21, 6),
            ("Lunch advance", Loan.Direction.OWED, wallet, 120, 2, 7),
        ):
            due = today + timedelta(days=days_due)
            loan = create_loan(
                user, new=True, counterparty=name, direction=direction, account=source,
                principal=Decimal(principal), starts_on=today - timedelta(days=age), due=due,
            )
            if due <= today:
                settle(user, loan=loan, date=due)
            elif direction == Loan.Direction.OWES:
                settle(user, loan=loan, amount=Decimal("300"), date=today - timedelta(days=4))

    @staticmethod
    def seed_goals(user, bank, categories, today):
        for name, kind, emoji, target, reserve, days in (
            ("Livingstone weekend", "savings", "✈️", 1800, 450, 65),
            ("Annual car service", "expense", "🚗", 1200, 550, 95),
        ):
            goal = SavingsGoal.objects.create(
                owner=user, name=name, kind=kind, emoji=emoji, target=target, due=today + timedelta(days=days)
            )
            allocation_create(user, goal, bank, Decimal(reserve))

        items = {"Desk lamp": 250, "Office chair": 1450, "Monitor stand": 400}
        project = SavingsGoal.objects.create(
            owner=user, name="Home office upgrades", kind="project", emoji="💻",
            target=sum(items.values()), due=today + timedelta(days=110),
        )
        allocation_create(user, project, bank, Decimal("800"))
        for name, price in items.items():
            item = PurchaseItem(owner=user, goal=project, name=name, price=price)
            if name == "Desk lamp":
                item.entry = create_entry(
                    user, bank, today, -Decimal(price), EntryKind.EXPENSE,
                    payee=name, category=categories["Shopping"],
                )
                item.generated_entry = True
            item.save()

    @staticmethod
    def seed_planner(user, opening, day):
        zone = ZoneInfo(user.timezone)
        for index in range(12):
            month = shift_months(opening, index)
            review = month.replace(day=27)
            Task.objects.create(
                owner=user, title=f"Review {month:%B} spending", due=review,
                completed_at=datetime.combine(review, time(17), zone), priority=2,
            )
            meeting = datetime.combine(month.replace(day=12), time(10), zone)
            Event.objects.create(
                owner=user, title="Studio check-in", starts_at=meeting, ends_at=meeting + timedelta(hours=1)
            )
        for age, title, tasks in (
            (270, "Organise family photos", ("Back up the photos", "Print the favourites")),
            (85, "Kitchen refresh", ("Measure the shelves", "Install new shelves")),
        ):
            deadline = day - timedelta(days=age)
            finished = Project.objects.create(owner=user, title=title, deadline=deadline, status=Project.Status.COMPLETE)
            for offset, task in enumerate(tasks):
                due = deadline - timedelta(days=1 - offset)
                Task.objects.create(
                    owner=user, project=finished, title=task, due=due,
                    completed_at=datetime.combine(due, time(15), zone),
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
            ("Compare office chairs", day + timedelta(days=3), 2, project),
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
        start_time = datetime.combine(day + timedelta(days=2), time(10), tzinfo=zone)
        Event.objects.create(
            owner=user,
            title="Coffee with Tasha",
            starts_at=start_time,
            ends_at=start_time + timedelta(hours=1),
        )
