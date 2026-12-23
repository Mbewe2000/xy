from django.urls import path
from rest_framework.routers import SimpleRouter

from . import api
from .import_api import ImportView
from .planning_api import AllocationView, GoalView, PlannedAccountView
from .presets import presets
from .purchase_api import PurchaseItemView
from .receipts import ReceiptView

router = SimpleRouter()
for prefix, view in (
    ("providers", api.ProviderView),
    ("accounts", PlannedAccountView),
    ("categories", api.CategoryView),
    ("transactions", api.EntryView),
    ("schedules", api.ScheduleView),
    ("occurrences", api.OccurrenceView),
    ("loans", api.LoanView),
    ("budgets", api.BudgetView),
    ("goals", GoalView),
    ("purchase-items", PurchaseItemView),
    ("allocations", AllocationView),
    ("imports", ImportView),
    ("receipts", ReceiptView),
):
    router.register(prefix, view)
router.register("", api.MoneyActions, basename="money")
urlpatterns = [path("presets/", presets), *router.urls]
