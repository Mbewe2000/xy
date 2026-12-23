from calendar import monthrange
from datetime import date, timedelta
from zoneinfo import ZoneInfo

from django.utils import timezone
from rest_framework import serializers


def today_for(user):
    return timezone.localdate(timezone=ZoneInfo(user.timezone))


def month_date(year, month, day):
    return date(year, month, min(day, monthrange(year, month)[1]))


def shift_months(anchor, count, day=None):
    year, month = divmod(anchor.year * 12 + anchor.month - 1 + count, 12)
    return month_date(year, month + 1, day or anchor.day)


def cycle_bounds(day, start_day):
    start = month_date(day.year, day.month, start_day)
    if start > day:
        start = shift_months(start, -1, start_day)
    return start, shift_months(start, 1, start_day) - timedelta(days=1)


def repeat_dates(start, frequency, until, *, lower=None, interval=1):
    if frequency == "once":
        if start <= until and (lower is None or start >= lower):
            yield start
        return

    week_step = {"weekly": 7, "fortnightly": 14, "daily": 1}.get(frequency)
    if week_step:
        step = week_step * interval
        skipped = max(0, ((lower - start).days + step - 1) // step) if lower else 0
        first = start.toordinal() + skipped * step
        for ordinal in range(first, until.toordinal() + 1, step):
            yield date.fromordinal(ordinal)
        return

    step = {"monthly": 1, "quarterly": 3, "annually": 12}[frequency] * interval
    months = (lower.year - start.year) * 12 + lower.month - start.month if lower else 0
    first = max(0, months // step * step)
    last = (until.year - start.year) * 12 + until.month - start.month
    for offset in range(first, last + 1, step):
        current = shift_months(start, offset)
        if current > until:
            return
        if lower is None or current >= lower:
            yield current


class DateRange(serializers.Serializer):
    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)


def date_range(request, *, days=31):
    params = DateRange(
        data={
            field: request.query_params[key]
            for field, key in (("start", "from"), ("end", "to"))
            if key in request.query_params
        }
    )
    params.is_valid(raise_exception=True)
    today = today_for(request.user)
    start = params.validated_data.get("start", today.replace(day=1))
    end = params.validated_data.get("end") or date.fromordinal(
        min(start.toordinal() + days - 1, date.max.toordinal())
    )
    if end < start or (end - start).days > 366:
        raise serializers.ValidationError("Choose a date range of at most 367 days.")
    return start, end
