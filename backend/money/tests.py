from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from threading import Barrier

from allauth.account.models import EmailAddress
from django.contrib.auth import get_user_model
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from core.dates import today_for

from .models import Account, Entry, Settlement

MONEY = "/api/v1/money/"


def make_user(name):
    user = get_user_model().objects.create_user(username=name, email=f"{name}@example.org")
    EmailAddress.objects.create(user=user, email=user.email, verified=True, primary=True)
    return user


class MoneyTests(TestCase):
    def setUp(self):
        self.user = make_user("money")
        self.other = make_user("other")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.day = today_for(self.user)
        self.account = Account.objects.create(
            owner=self.user, type="cash", name="Cash", opening_date=self.day, opening_balance=Decimal("2500")
        )

    def post(self, url, data, key=None):
        return self.client.post(MONEY + url, data, format="json", HTTP_IDEMPOTENCY_KEY=key or url)

    def plan_loan(self):
        result = self.post(
            "loans/",
            {
                "counterparty": "Lender",
                "direction": "i_owe",
                "account": self.account.pk,
                "principal": "500",
                "starts_on": self.day,
                "due": self.day,
            },
        )
        self.assertEqual(result.status_code, 201, result.data)
        return result.data["id"]

    def estimate(self):
        return self.client.get(MONEY + "safe-to-spend/", {"account_id": self.account.pk}).json()

    def test_payment_invariant_retry_and_reversal(self):
        loan = self.plan_loan()
        self.assertEqual(self.estimate()["available"], "2000.00")
        payment = self.post("settlements/", {"loan": loan, "amount": "200"}, "partial")
        self.assertEqual(payment.status_code, 201, payment.data)
        self.assertEqual(payment.data["remaining"], "300.00")
        self.assertEqual(
            self.post("settlements/", {"loan": loan, "amount": "200"}, "partial").data, payment.data
        )
        final = self.post("settlements/", {"loan": loan}, "final")
        self.assertEqual(final.status_code, 201, final.data)
        self.assertEqual(self.estimate()["available"], "2000.00")
        self.assertEqual(self.post(f"transactions/{final.data['entry']}/reverse/", {}).status_code, 200)
        self.assertEqual(self.estimate()["committed"], "300.00")
        self.assertEqual(self.estimate()["balance"], "2300.00")
        self.assertEqual(Entry.objects.filter(voided_at__isnull=True).count(), 1)

    def test_link_existing_expense_and_isolation(self):
        loan = self.plan_loan()
        entry = self.post(
            "transactions/",
            {"account": self.account.pk, "date": self.day, "amount": "150", "kind": "expense"},
        )
        result = self.post("settlements/", {"loan": loan, "entry": entry.data["id"]})
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(Entry.objects.count(), 1)
        self.assertEqual(Entry.objects.get().kind, "loan")
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f"{MONEY}loans/{loan}/").status_code, 404)
        self.assertEqual(self.post("settlements/", {"loan": loan}).status_code, 404)

    def test_same_provider_multiple_accounts_and_transfer(self):
        wallet = self.post(
            "accounts/",
            {"name": "Wallet", "type": "mobile_money", "custom_provider": "Local", "opening_date": self.day},
        )
        self.assertEqual(wallet.status_code, 201, wallet.data)
        move = self.post(
            "transactions/transfer/",
            {
                "source": self.account.pk,
                "destination": wallet.data["id"],
                "amount": "100",
                "fee": "2",
                "date": self.day,
            },
        )
        self.assertEqual(move.status_code, 201, move.data)
        self.assertEqual(self.estimate()["balance"], "2398.00")
        self.assertEqual(self.post(f"transactions/{move.data[0]['id']}/reverse/", {}).status_code, 200)
        self.assertEqual(self.estimate()["balance"], "2500.00")

    def test_project_task_never_changes_money(self):
        baseline = self.estimate()
        project = self.client.post("/api/v1/projects/", {"title": "Home"}, format="json")
        task = self.client.post(
            "/api/v1/tasks/", {"title": "Pay rent", "project_id": project.data["id"]}, format="json"
        )
        self.assertEqual(task.status_code, 201, task.data)
        url = f"/api/v1/tasks/{task.data['id']}/"
        self.assertEqual(self.client.patch(url, {"completed": True}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, {"amount": 200}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(f"/api/v1/projects/{project.data['id']}/").status_code, 204)
        self.assertIsNone(self.client.get(url).data["project_id"])
        self.assertEqual(self.estimate(), baseline)


class PostgreSQLConcurrencyTests(TransactionTestCase):
    def test_two_final_payments_post_once(self):
        user = make_user("concurrent")
        day = today_for(user)
        account = Account.objects.create(
            owner=user, type="cash", name="Cash", opening_date=day, opening_balance=500
        )
        client = APIClient()
        client.force_authenticate(user)
        loan = client.post(
            MONEY + "loans/",
            {
                "counterparty": "Lender",
                "direction": "i_owe",
                "principal": "100",
                "account": account.pk,
                "starts_on": day,
                "due": day,
            },
            format="json",
            HTTP_IDEMPOTENCY_KEY="loan",
        )
        self.assertEqual(loan.status_code, 201, loan.data)
        gate = Barrier(2)

        def pay(key):
            try:
                local = APIClient()
                local.force_authenticate(user)
                gate.wait(timeout=5)
                return local.post(
                    MONEY + "settlements/", {"loan": loan.data["id"]}, format="json", HTTP_IDEMPOTENCY_KEY=key
                ).status_code
            finally:
                from django.db import connections

                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(pay, ["first", "second"])), [201, 400])
        self.assertEqual(Settlement.objects.count(), 1)
