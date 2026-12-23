from django.db.models import Max
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework.decorators import api_view

from .api import response
from .models import Schedule

BILLERS = {
    "electricity": ("ZESCO",),
    "water": (
        "Chambeshi",
        "Eastern",
        "Kafubu",
        "Luapula",
        "Lukanga",
        "Lusaka (LWSC)",
        "Mulonga",
        "Nkana",
        "North-Western",
        "Southern",
        "Western",
    ),
    "airtime_data": ("Airtel", "MTN", "Zamtel"),
    "internet": ("Liquid Home", "Paratus", "Zamtel Fibre"),
    "tv_streaming": ("DStv", "GOtv", "TopStar", "Netflix", "Spotify"),
    "government": ("ZRA", "NAPSA"),
    "rent": (),
    "school_fees": (),
    "insurance": (),
    "other": (),
}
CATEGORIES = {
    "expense": (
        "Groceries",
        "Transport",
        "Housing",
        "Utilities",
        "Airtime and data",
        "Health",
        "Education",
        "Entertainment",
        "Fees",
    ),
    "income": ("Salary", "Business", "Freelance", "Allowance", "Gift"),
}


@extend_schema(
    parameters=[OpenApiParameter("category", str), OpenApiParameter("q", str)], responses=OpenApiTypes.OBJECT
)
@api_view(["GET"])
def presets(request):
    category = request.query_params.get("category")
    query = request.query_params.get("q", "")[:120].lower()
    billers = {
        key: [label for label in names if query in label.lower()]
        for key, names in BILLERS.items()
        if not category or key == category
    }
    schedules = Schedule.objects.filter(owner=request.user, name__icontains=query)
    if category:
        schedules = schedules.filter(biller_category=category)
    recent = (
        schedules.order_by().values("name").annotate(last_used=Max("created_at")).order_by("-last_used")[:20]
    )
    return response({"billers": billers, "recent": [row["name"] for row in recent], "categories": CATEGORIES})
