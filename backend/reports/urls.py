from django.urls import path

from .api import report, review, search

urlpatterns = [
    path("reports/<slug:report>/", report),
    path("reviews/<slug:period>/", review),
    path("search/", search),
]
