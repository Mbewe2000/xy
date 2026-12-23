from datetime import datetime, time, timedelta, timezone

from django.test import TestCase
from rest_framework.test import APIClient

from core.dates import today_for
from money.models import Account, Category, Entry
from money.tests import make_user


class ReviewTests(TestCase):
    def setUp(self):
        self.user = make_user("review")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.day = today_for(self.user)

    def test_cash_flow_uses_net_entries_and_filters_owner(self):
        for user, income in ((self.user, 1200), (make_user("neighbor"), 9000)):
            account = Account.objects.create(owner=user, name="Cash", type="cash", opening_date=self.day)
            for kind, amount in (
                ("income", income),
                ("expense", -100),
                ("refund", 25),
                ("transfer", 200),
                ("loan", 50),
                ("adjustment", -5),
            ):
                Entry.objects.create(owner=user, account=account, date=self.day, kind=kind, amount=amount)
        result = self.client.get("/api/v1/reports/cash-flow/", {"from": self.day, "to": self.day})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(
            result.json()["totals"],
            {
                "earned_income": "1200.00",
                "expenses": "100.00",
                "refunds": "25.00",
                "loan_movements": "50.00",
                "adjustments": "-5.00",
                "net_change": "1170.00",
            },
        )

    def test_categories_roll_up_subcategories_and_separate_income(self):
        account = Account.objects.create(owner=self.user, name="Cash", type="cash", opening_date=self.day)
        food = Category.objects.get(owner=self.user, name="Food")
        groceries = Category.objects.create(owner=self.user, name="Groceries", parent=food)
        utilities = Category.objects.get(owner=self.user, name="Utilities")
        salary = Category.objects.get(owner=self.user, name="Salary")
        for kind, amount, category in (
            ("expense", -30, food),
            ("expense", -70, groceries),
            ("expense", -40, utilities),
            ("expense", -12, None),
            ("fee", -3, None),
            ("income", 900, salary),
            ("refund", 20, groceries),
        ):
            Entry.objects.create(
                owner=self.user, account=account, date=self.day, kind=kind, amount=amount, category=category
            )
        Entry.objects.create(
            owner=self.user, account=account, date=self.day - timedelta(days=1),
            kind="expense", amount=-900, category=food,
        )
        Entry.objects.create(
            owner=self.user, account=account, date=self.day, kind="expense", amount=-800,
            category=food, voided_at=datetime.combine(self.day, time(), tzinfo=timezone.utc),
        )
        result = self.client.get("/api/v1/reports/cash-flow/", {"from": self.day, "to": self.day})
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(
            result.json()["categories"],
            {
                "expenses": [
                    {"id": str(food.pk), "label": "Food", "amount": "100.00"},
                    {"id": str(utilities.pk), "label": "Utilities", "amount": "40.00"},
                    {"id": None, "label": "Uncategorized", "amount": "12.00"},
                    {"id": None, "label": "Fees", "amount": "3.00"},
                ],
                "income": [{"id": str(salary.pk), "label": "Salary", "amount": "900.00"}],
            },
        )
        entries = self.client.get(
            "/api/v1/money/transactions/",
            {"category_group": food.pk, "kind": "expense", "from": self.day, "to": self.day},
        )
        self.assertEqual(entries.status_code, 200, entries.data)
        self.assertCountEqual([row["category"] for row in entries.json()["results"]], [str(food.pk), str(groceries.pk)])

    def test_review_priorities_search_and_calendar_event(self):
        project = self.client.post("/api/v1/projects/", {"title": "Garden"}, format="json")
        task = self.client.post(
            "/api/v1/tasks/", {"title": "Water", "project_id": project.data["id"]}, format="json"
        )
        now = datetime.combine(self.day, time(13), tzinfo=timezone.utc)
        event = self.client.post(
            "/api/v1/events/",
            {"title": "Appointment", "starts_at": now, "ends_at": now + timedelta(hours=1)},
            format="json",
        )
        self.assertEqual(event.status_code, 201, event.data)
        picked = self.client.put(
            "/api/v1/priorities/",
            {"date": self.day, "period": "daily", "tasks": [task.data["id"]]},
            format="json",
        )
        self.assertEqual(picked.status_code, 200, picked.data)
        self.assertEqual(self.client.get("/api/v1/today/").json()["priorities"], [task.data["id"]])
        carried = self.client.post(
            f"/api/v1/tasks/{task.data['id']}/carry-forward/",
            {"due": self.day + timedelta(days=1)},
            format="json",
        )
        self.assertEqual(carried.status_code, 200, carried.data)
        review = self.client.get("/api/v1/reviews/weekly/")
        self.assertEqual(review.status_code, 200, review.data)
        self.assertEqual(review.json()["tasks"]["carried"][0]["task_id"], task.data["id"])
        self.assertEqual(
            self.client.get("/api/v1/search/", {"q": "wat"}).json()["tasks"][0]["label"], "Water"
        )
        calendar = self.client.get("/api/v1/calendar/", {"from": self.day, "to": self.day, "types": "event"})
        self.assertEqual(calendar.json()["items"][0]["label"], "Appointment")
