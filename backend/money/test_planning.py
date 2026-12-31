from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient

from core.dates import cycle_bounds, repeat_dates, today_for

from .models import Account, Allocation, Entry, Provider, SavingsGoal, Schedule
from .tests import MONEY, make_user


class PlanningTests(TestCase):
    def setUp(self):
        self.user = make_user("ahead")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.day = today_for(self.user)
        self.account = self.account_named("Cash", 700)
        self.savings = self.account_named("Savings", 0)

    def account_named(self, name, opening):
        return Account.objects.create(
            owner=self.user, type="cash", name=name, opening_date=self.day, opening_balance=opening
        )

    def post(self, url, data, key=None):
        return self.client.post(MONEY + url, data, format="json", HTTP_IDEMPOTENCY_KEY=key or url)

    def estimate(self):
        return self.client.get(MONEY + "safe-to-spend/", {"account_id": self.account.pk}).json()

    def test_calendar_boundary_and_monthly_anchor(self):
        self.assertEqual(
            list(repeat_dates(date(2028, 1, 31), "monthly", date(2028, 3, 31))),
            [date(2028, 1, 31), date(2028, 2, 29), date(2028, 3, 31)],
        )
        self.assertEqual(cycle_bounds(date(2028, 2, 29), 31), (date(2028, 2, 29), date(2028, 3, 30)))

    def test_directory(self):
        self.assertEqual(Provider.objects.filter(type="bank").count(), 15)
        self.assertEqual(Provider.objects.filter(type__in=["deposit_institution", "wallet"]).count(), 0)
        self.assertEqual(Provider.objects.filter(type="mobile_money").count(), 3)
        rows = self.client.get(MONEY + "providers/", {"type": "mobile_money", "q": "Zamtel Kwacha"})
        self.assertEqual(rows.data["results"][0]["name"], "Zamtel Money")

    def test_custom_providers_only_appear_for_owner(self):
        Account.objects.create(
            owner=self.user,
            name="Personal",
            type="other",
            custom_provider="My Wallet",
            opening_date=self.day,
        )
        query = {"type": "other", "q": "my wallet"}
        result = self.client.get(MONEY + "providers/", query)
        self.assertEqual(result.json()["custom"], [{"name": "My Wallet", "type": "other"}])
        self.client.force_authenticate(make_user("provider-viewer"))
        self.assertEqual(self.client.get(MONEY + "providers/", query).json()["custom"], [])

    def test_forecast_returns_payday_outside_requested_range(self):
        payday = self.day + timedelta(days=65)
        schedule = self.post(
            "schedules/",
            {
                "name": "Salary",
                "kind": "income",
                "amount": "1500",
                "account": self.account.pk,
                "starts_on": payday,
                "frequency": "monthly",
            },
        )
        self.assertEqual(schedule.status_code, 201, schedule.data)
        result = self.client.get(MONEY + f"accounts/{self.account.pk}/forecast/", {"to": self.day})
        self.assertEqual(result.json()["timeline"], [])
        self.assertEqual(result.json()["next_payday"]["due"], payday.isoformat())
        self.assertEqual(result.json()["next_payday"]["amount"], "1500.00")
        self.assertEqual(self.estimate()["balance"], "700.00")

    def test_subscription_matches_are_case_insensitive(self):
        schedule = self.post(
            "schedules/",
            {
                "name": "Home Internet",
                "kind": "subscription",
                "amount": "150",
                "account": self.account.pk,
                "starts_on": self.day,
                "frequency": "monthly",
            },
        )
        self.assertEqual(schedule.status_code, 201, schedule.data)
        result = self.client.get(MONEY + "schedules/subscription-matches/", {"name": "home internet"})
        self.assertEqual([row["id"] for row in result.json()["results"]], [schedule.data["id"]])

    def test_goal_emoji_round_trips_through_the_api(self):
        created = self.post(
            "goals/", {"name": "Travel", "kind": "savings", "target": "500", "emoji": "✈️"}
        )
        self.assertEqual(created.status_code, 201, created.data)
        path = MONEY + f"goals/{created.data['id']}/"
        self.assertEqual(self.client.get(path).data["emoji"], "✈️")

        updated = self.client.patch(path, {"emoji": ""}, format="json")
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(self.client.get(path).data["emoji"], "")

    def test_reserve_transfer_and_reverse(self):
        goal = self.post("goals/", {"name": "Repairs", "kind": "expense", "target": "500"})
        self.assertEqual(goal.status_code, 201, goal.data)
        reserve = self.post(
            "allocations/", {"goal": goal.data["id"], "account": self.account.pk, "amount": "200"}
        )
        self.assertEqual(reserve.status_code, 201, reserve.data)
        self.assertEqual(self.estimate()["available"], "500.00")
        moved = self.post(
            "allocations/",
            {
                "goal": goal.data["id"],
                "account": self.account.pk,
                "amount": "200",
                "destination": self.savings.pk,
                "prior": reserve.data["id"],
            },
            "move",
        )
        self.assertEqual(moved.status_code, 201, moved.data)
        self.assertEqual(self.estimate()["available"], "500.00")
        entry = Entry.objects.filter(transfer_id=moved.data["transfer_id"]).first()
        self.assertEqual(self.post(f"transactions/{entry.pk}/reverse/", {}).status_code, 200)
        self.assertEqual(self.estimate()["protected_savings"], "200.00")
        self.assertEqual(self.estimate()["available"], "500.00")

    @patch("django.utils.timezone.now", return_value=datetime(2027, 1, 1, 12, tzinfo=timezone.utc))
    def test_safe_to_spend_splits_arrears_and_current_payments_before_savings(self, mock_now):
        self.account.opening_date = date(2026, 12, 1)
        self.account.opening_balance = "5495.50"
        self.account.save()
        for name, start, amount in [
            ("Rent", date(2026, 12, 26), "2400"),
            ("Subscription", date(2026, 12, 31), "35"),
            ("Electricity", date(2027, 1, 25), "450"),
        ]:
            Schedule.objects.create(
                owner=self.user, account=self.account, name=name, kind="bill",
                starts_on=start, amount=amount, frequency="monthly",
            )
        goal = SavingsGoal.objects.create(owner=self.user, name="Travel", kind="savings", target="900")
        Allocation.objects.create(owner=self.user, account=self.account, goal=goal, amount="450")

        result = self.estimate()
        self.assertEqual(result["overdue_amount"], "2435.00")
        self.assertEqual(result["upcoming_amount"], "2885.00")
        self.assertEqual(result["committed"], "5320.00")
        self.assertEqual(result["after_payments"], "175.50")
        self.assertEqual(result["protected_savings"], "450.00")
        self.assertEqual(result["shortfall"], "274.50")
        self.assertEqual(result["daily_amount"], "0.00")

    def test_forecast_reconciliation_and_bill_cancel(self):
        self.post(
            "schedules/",
            {
                "name": "Salary",
                "kind": "income",
                "amount": "500",
                "account": self.account.pk,
                "starts_on": self.day,
            },
            "salary",
        )
        rent = self.post(
            "schedules/",
            {
                "name": "Rent",
                "kind": "rent",
                "amount": "900",
                "account": self.account.pk,
                "starts_on": self.day,
            },
            "rent",
        )
        self.assertEqual(rent.status_code, 201, rent.data)
        self.assertEqual(self.estimate()["shortfall"], "200.00")
        forecast = self.client.get(MONEY + f"accounts/{self.account.pk}/forecast/")
        self.assertEqual(forecast.json()["timeline"][0]["projected"], "300.00")
        preview = self.client.get(
            MONEY + f"accounts/{self.account.pk}/reconciliation-preview/", {"date": self.day, "actual": "800"}
        )
        self.assertEqual(preview.json()["difference"], "100.00")
        self.assertEqual(self.estimate()["balance"], "700.00")
        reconcile = self.post(
            f"accounts/{self.account.pk}/reconcile/",
            {"actual": "800", "expected": "700", "date": self.day, "reason": "Statement"},
        )
        self.assertEqual(reconcile.status_code, 201, reconcile.data)
        self.assertEqual(self.estimate()["shortfall"], "100.00")
        cancel = self.post(f"schedules/{rent.data['id']}/cancel/", {})
        self.assertEqual(cancel.status_code, 204, cancel.data)
        self.assertEqual(self.estimate()["balance"], "800.00")
        self.assertEqual(self.estimate()["committed"], "0.00")

    def test_recurring_task_occurrence_idempotent(self):
        created = self.client.post(
            "/api/v1/tasks/", {"title": "Run", "due": self.day, "frequency": "weekly"}, format="json"
        )
        self.assertEqual(created.status_code, 201, created.data)
        url = f"/api/v1/tasks/{created.data['id']}/occurrence/"
        for _ in range(2):
            result = self.client.post(url, {"original_due": self.day, "completed": True}, format="json")
            self.assertEqual(result.status_code, 200, result.data)
        planned = self.client.get("/api/v1/calendar/", {"from": self.day, "to": self.day + timedelta(days=7)})
        tasks = planned.json()["items"]
        self.assertEqual(len(tasks), 2)
        self.assertIsNotNone(tasks[0]["completed_at"])
        self.assertIsNone(tasks[1]["completed_at"])

    @patch("django.utils.timezone.now", return_value=datetime(2028, 3, 7, 12, tzinfo=timezone.utc))
    def test_full_safe_to_spend_worked_example(self, mock_now):
        day = date(2028, 3, 7)
        account = Account.objects.create(
            owner=self.user, type="cash", name="Example", opening_date=day, opening_balance=2500
        )

        def estimate():
            result = self.client.get(MONEY + "safe-to-spend/", {"account_id": account.pk})
            self.assertEqual(result.status_code, 200, result.data)
            data = result.json()
            self.assertEqual(data["days_left"], 25)
            return data["balance"], data["committed"], data["available"], data["daily_amount"]

        self.assertEqual(
            self.post(
                "schedules/",
                {"name": "Rent", "kind": "rent", "account": account.pk, "amount": "1000", "starts_on": day},
            ).status_code,
            201,
        )
        loan = self.post(
            "loans/",
            {
                "account": account.pk,
                "counterparty": "Lender",
                "direction": "i_owe",
                "principal": "500",
                "starts_on": day,
                "due": day,
            },
        ).json()["id"]
        self.assertEqual(estimate(), ("2500.00", "1500.00", "1000.00", "40.00"))
        self.assertEqual(
            self.post("settlements/", {"loan": loan, "amount": "200"}, "partial").status_code, 201
        )
        self.assertEqual(estimate(), ("2300.00", "1300.00", "1000.00", "40.00"))
        final = self.post("settlements/", {"loan": loan}, "final")
        self.assertEqual(final.status_code, 201, final.data)
        self.assertEqual(final.data["status"], "settled")
        self.assertEqual(estimate(), ("2000.00", "1000.00", "1000.00", "40.00"))
        purchase = self.post(
            "transactions/",
            {"account": account.pk, "kind": "expense", "payee": "Groceries", "amount": "100", "date": day},
        )
        self.assertEqual(purchase.status_code, 201, purchase.data)
        self.assertEqual(estimate(), ("1900.00", "1000.00", "900.00", "36.00"))
        self.assertEqual(self.post(f"transactions/{final.data['entry']}/reverse/", {}).status_code, 200)
        self.assertEqual(estimate(), ("2200.00", "1300.00", "900.00", "36.00"))

    def test_matches_are_owner_scoped_and_exclude_used_entries(self):
        loan = self.post(
            "loans/",
            {
                "account": self.account.pk,
                "counterparty": "Lender",
                "direction": "i_owe",
                "principal": "100",
                "starts_on": self.day,
                "due": self.day,
            },
        ).json()["id"]
        Entry.objects.create(
            owner=self.user, account=self.account, kind="expense", date=self.day, amount=-200
        )
        correct = Entry.objects.create(
            owner=self.user, account=self.account, kind="expense", date=self.day, amount=-50
        )
        Entry.objects.create(owner=self.user, account=self.account, kind="income", date=self.day, amount=50)
        stranger = make_user("matches-viewer")
        account = Account.objects.create(owner=stranger, type="cash", name="Cash", opening_date=self.day)
        Entry.objects.create(owner=stranger, account=account, kind="expense", date=self.day, amount=-50)

        def matches():
            return self.client.get(MONEY + "payment-matches/", {"loan": loan})

        self.assertEqual([item["id"] for item in matches().json()["results"]], [str(correct.pk)])
        self.assertEqual(self.post("settlements/", {"loan": loan, "entry": correct.pk}).status_code, 201)
        self.assertEqual(matches().json()["results"], [])
        totals = self.client.get(MONEY + "loans/totals/")
        self.assertEqual(totals.json(), {"i_owe": "50.00", "owed_to_me": "0.00"})
        self.client.force_authenticate(stranger)
        self.assertEqual(matches().status_code, 404)

    def test_replacing_series_preserves_partial_payment_without_duplicate_reserve(self):
        fields = {
            "name": "Internet",
            "kind": "subscription",
            "account": self.account.pk,
            "amount": "100",
            "starts_on": self.day,
            "frequency": "monthly",
        }
        original = self.post("schedules/", fields)
        self.assertEqual(original.status_code, 201, original.data)
        occurrences = self.client.get(MONEY + "occurrences/", {"from": self.day, "to": self.day})
        original_due = occurrences.json()["results"][0]["id"]
        payment = self.post("settlements/", {"occurrence": original_due, "amount": "40"})
        self.assertEqual(payment.status_code, 201, payment.data)
        result = self.post(f"schedules/{original.data['id']}/replace-future/", {**fields, "amount": "120"})
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(self.estimate()["committed"], "60.00")
        self.assertEqual(self.estimate()["balance"], "660.00")
        occurrences = self.client.get(MONEY + "occurrences/", {"from": self.day, "to": self.day})
        states = {row["id"]: row["payment_status"] for row in occurrences.json()["results"]}
        self.assertEqual(states[original_due], "partially_paid")
        self.assertEqual(list(states.values()).count("skipped"), 1)
