from django.test import TestCase
from rest_framework.test import APIClient

from core.dates import today_for

from .models import Account, Entry
from .tests import MONEY, make_user


class PurchaseProjectTests(TestCase):
    def setUp(self):
        self.user = make_user("purchase-owner")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.day = today_for(self.user)
        self.account = Account.objects.create(
            owner=self.user, type="cash", name="Wallet", opening_date=self.day, opening_balance=700
        )
        goal = self.post("goals/", {"name": "Set up a workspace", "kind": "project"})
        self.assertEqual(goal.status_code, 201, goal.data)
        self.goal = goal.json()["id"]
        self.item = self.create_item("Desk", "120.00")

    def post(self, path, data, key=None):
        return self.client.post(MONEY + path, data, format="json", HTTP_IDEMPOTENCY_KEY=key or path)

    def create_item(self, name, price):
        response = self.post("purchase-items/", {"goal": self.goal, "name": name, "price": price})
        self.assertEqual(response.status_code, 201, response.data)
        return response.json()["id"]

    def reserve(self, amount, key):
        response = self.post("allocations/", {"goal": self.goal, "account": self.account.pk, "amount": amount}, key)
        self.assertEqual(response.status_code, 201, response.data)

    def estimate(self):
        result = self.client.get(MONEY + "safe-to-spend/", {"account_id": self.account.pk})
        self.assertEqual(result.status_code, 200, result.data)
        return result.json()

    def test_purchase_uses_existing_reserve_once_and_undo_restores_it(self):
        self.reserve("200.00", "first-reserve")
        path = f"purchase-items/{self.item}/purchase/"
        before = self.estimate()
        result = self.post(path, {"account": self.account.pk})
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.json(), self.post(path, {"account": self.account.pk}).json())
        self.assertEqual(Entry.objects.filter(owner=self.user).count(), 1)
        estimate = self.estimate()
        self.assertEqual(estimate["available"], before["available"])
        self.assertEqual(estimate["protected_savings"], "80.00")
        self.reserve("60.00", "later-reserve")
        self.assertEqual(self.estimate()["protected_savings"], "140.00")
        undone = self.post(f"purchase-items/{self.item}/undo-purchase/", {})
        self.assertFalse(undone.json()["purchased"])
        self.assertEqual(self.estimate()["protected_savings"], "260.00")
        self.assertEqual(self.estimate()["balance"], before["balance"])

    def test_linking_existing_expense_never_posts_it_twice(self):
        transaction = self.post(
            "transactions/", {"kind": "expense", "account": self.account.pk, "amount": "100.00", "date": self.day},
        )
        self.assertEqual(transaction.status_code, 201, transaction.data)
        entry = transaction.json()["id"]
        self.reserve("150.00", "later-reserve")
        linked = self.post(f"purchase-items/{self.item}/purchase/", {"entry": entry})
        self.assertEqual(linked.status_code, 200, linked.data)
        self.assertEqual(linked.json()["entry"], entry)
        self.assertEqual(self.estimate()["protected_savings"], "150.00")
        undone = self.post(f"purchase-items/{self.item}/undo-purchase/", {})
        self.assertFalse(undone.json()["purchased"])
        self.assertIsNone(Entry.objects.get(pk=entry).voided_at)

    def test_deleting_items_and_goal_preserves_posted_expenses(self):
        self.reserve("200.00", "reserve")
        result = self.post(f"purchase-items/{self.item}/purchase/", {"account": self.account.pk})
        self.assertEqual(result.status_code, 200, result.data)
        entry = result.json()["entry"]
        self.assertEqual(self.client.delete(MONEY + f"purchase-items/{self.item}/").status_code, 204)
        self.assertEqual(self.client.get(MONEY + f"purchase-items/{self.item}/").status_code, 404)
        self.assertEqual(self.estimate()["protected_savings"], "80.00")
        self.assertEqual(self.client.delete(MONEY + f"goals/{self.goal}/").status_code, 204)
        self.assertEqual(self.estimate()["protected_savings"], "0.00")
        self.assertIsNone(Entry.objects.get(pk=entry).voided_at)

    def test_purchase_routes_are_owner_scoped_and_notes_are_rejected(self):
        self.client.force_authenticate(make_user("other-shopper"))
        self.assertEqual(self.client.get(MONEY + f"purchase-items/{self.item}/").status_code, 404)
        self.assertEqual(self.post(f"purchase-items/{self.item}/purchase/", {"account": self.account.pk}).status_code, 404)
        self.assertEqual(self.client.delete(MONEY + f"goals/{self.goal}/").status_code, 404)
        self.assertEqual(self.client.post("/api/v1/tasks/", {"title": "Task", "notes": "old"}, format="json").status_code, 400)

    def test_deleting_wallet_with_history_closes_it_and_deleting_entry_reverses(self):
        purchase = self.post(f"purchase-items/{self.item}/purchase/", {"account": self.account.pk})
        path = MONEY + f"transactions/{purchase.json()['entry']}/"
        self.assertEqual(self.client.delete(MONEY + f"accounts/{self.account.pk}/").status_code, 204)
        self.account.refresh_from_db()
        self.assertEqual(self.account.closed_on, self.day)
        self.assertEqual(self.client.delete(path).status_code, 204)
        self.assertIsNotNone(self.client.get(path).json()["voided_at"])

    def test_purchase_category_is_assigned_without_a_category_field(self):
        purchase = self.post(f"purchase-items/{self.item}/purchase/", {"account": self.account.pk})
        self.assertEqual(purchase.status_code, 200, purchase.data)
        entry = Entry.objects.select_related("category").get(pk=purchase.json()["entry"])
        self.assertEqual(entry.category.name, "Saving projects")
        self.assertEqual(entry.category.owner_id, self.user.pk)

    def test_linked_purchase_gets_the_project_category(self):
        expense = self.post("transactions/", {"kind": "expense", "account": self.account.pk,
                           "amount": "100", "date": self.day})
        purchase = self.post(f"purchase-items/{self.item}/purchase/", {"entry": expense.json()["id"]})
        self.assertEqual(purchase.status_code, 200, purchase.data)
        self.assertEqual(Entry.objects.get(pk=expense.json()["id"]).category.name, "Saving projects")
        self.assertEqual(Entry.objects.filter(owner=self.user).count(), 1)

    def test_purchase_cannot_overdraw_the_payment_account(self):
        purchase = self.post(f"purchase-items/{self.item}/purchase/", {"account": self.account.pk, "amount": "701"})
        self.assertEqual(purchase.status_code, 400, purchase.data)
        self.assertFalse(Entry.objects.filter(owner=self.user).exists())
        self.assertFalse(self.client.get(MONEY + f"purchase-items/{self.item}/").json()["purchased"])

    def test_savings_account_has_no_safe_to_spend(self):
        self.account.subtype = "savings"
        self.account.save(update_fields=["subtype"])
        result = self.estimate()
        self.assertEqual(result["balance"], "700.00")
        self.assertEqual(result["available"], "0.00")
        self.assertEqual(result["daily_amount"], "0.00")
        self.assertIsNone(self.client.get("/api/v1/today/").json()["safe_to_spend"])
