from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from rest_framework import serializers

from core.api import ModelSerializer, OwnedViewSet

from .models import Event


class EventSerializer(ModelSerializer):
    class Meta:
        model = Event
        fields = ("id", "title", "starts_at", "ends_at")

    def validate(self, attrs):
        start = attrs.get("starts_at", getattr(self.instance, "starts_at", None))
        end = attrs.get("ends_at", getattr(self.instance, "ends_at", None))
        if end <= start:
            raise serializers.ValidationError({"ends_at": "End time must follow start time."})
        return attrs


class EventView(OwnedViewSet):
    queryset = Event.objects.all()
    serializer_class = EventSerializer


def calendar_events(user, start, end):
    zone = ZoneInfo(user.timezone)
    start_time = datetime.combine(start, time.min, tzinfo=zone)
    end_time = datetime.combine(end + timedelta(days=1), time.min, tzinfo=zone)
    for event in Event.objects.filter(owner=user, starts_at__lt=end_time, ends_at__gt=start_time):
        yield {
            "id": event.pk,
            "type": "event",
            "label": event.title,
            "due": max(start, event.starts_at.astimezone(zone).date()),
            "starts_at": event.starts_at,
            "ends_at": event.ends_at,
        }
