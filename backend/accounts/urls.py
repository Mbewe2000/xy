from django.urls import path

from .api import Me, csrf
from .portability import delete_account, export_account

urlpatterns = [
    path("csrf/", csrf),
    path("me/", Me.as_view()),
    path("me/export/", export_account),
    path("me/delete/", delete_account),
]
