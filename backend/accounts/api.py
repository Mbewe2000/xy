from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db import transaction
from django.middleware.csrf import get_token
from django.views.decorators.csrf import ensure_csrf_cookie
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import generics, serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from core.api import ModelSerializer

from .models import User


class DiscoveryThrottle(AnonRateThrottle):
    scope = "discovery"


@extend_schema(responses=inline_serializer("CSRFBootstrap", fields={"token": serializers.CharField()}))
@ensure_csrf_cookie
@api_view(["GET"])
@permission_classes([AllowAny])
@throttle_classes([DiscoveryThrottle])
def csrf(request):
    return Response({"token": get_token(request)})


class ProfileSerializer(ModelSerializer):
    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "email",
            "first_name",
            "last_name",
            "timezone",
            "currency",
            "cycle_start",
            "week_start",
            "privacy_mode",
            "theme",
            "card_design",
            "reminders_enabled",
        )
        read_only_fields = ("id", "username", "email")

    def validate_timezone(self, value):
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError):
            raise serializers.ValidationError("Enter a valid IANA timezone.") from None
        return value

    def validate_currency(self, value):
        value = value.upper()
        if value not in {"ZMW", "USD", "EUR", "GBP", "ZAR"}:
            raise serializers.ValidationError("Choose a supported currency.")
        return value

    def update(self, instance, validated_data):
        from money.models import Account

        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=instance.pk)
            if (
                validated_data.get("currency", user.currency) != user.currency
                and Account.objects.filter(owner=user).exists()
            ):
                raise serializers.ValidationError({"currency": "Currency is fixed once an account exists."})
            return super().update(user, validated_data)


class Me(generics.RetrieveUpdateAPIView):
    serializer_class = ProfileSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.user
