from django.urls import path
from rest_framework.routers import SimpleRouter

from .api import TaskView
from .calendar import calendar, today
from .events import EventView
from .priorities import priorities

router = SimpleRouter()
router.register("tasks", TaskView)
router.register("events", EventView)
urlpatterns = [
    path("calendar/", calendar),
    path("today/", today),
    path("priorities/", priorities),
    *router.urls,
]
