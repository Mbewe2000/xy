import csv
from collections import Counter
from datetime import date
from decimal import Decimal, InvalidOperation
from io import StringIO

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from core.dates import today_for

from .models import CENT, ZERO, Entry, EntryKind, ImportBatch, Loan, Settlement
from .services import create_entry, json_value

MAX_ROWS = 2000
MAX_BYTES = 1024 * 1024
FIELDS = {"date", "amount", "kind", "payee", "category"}


def fingerprint(date_value, signed, kind, payee):
    return (date_value, signed, kind, payee.casefold())


def posted_fingerprints(account, start, end):
    entries = account.entries.filter(date__range=(start, end), voided_at__isnull=True)
    return Counter(
        fingerprint(*row) for row in entries.values_list("date", "amount", "kind", "payee").iterator()
    )


def parse_row(row, mapping, account, today, date_style):
    def get(field):
        return (row.get(mapping.get(field, field)) or "").strip()

    raw_date = get("date")
    if date_style == "day_first":
        from datetime import datetime

        posted_on = datetime.strptime(raw_date, "%d/%m/%Y").date()
    else:
        posted_on = date.fromisoformat(raw_date)
    if not account.opening_date <= posted_on <= today:
        raise ValueError("Date must be between account opening and today.")

    value = Decimal(get("amount"))
    if not value.is_finite() or not ZERO < abs(value) < Decimal("100000000000000"):
        raise ValueError("Enter a nonzero decimal amount within the allowed range.")
    if value != value.quantize(CENT):
        raise ValueError("Use at most two decimal places.")
    kind = get("kind").lower() or (EntryKind.INCOME if value > ZERO else EntryKind.EXPENSE)
    if kind not in (EntryKind.INCOME, EntryKind.EXPENSE):
        raise ValueError("CSV rows support income and expenses. Record linked movements in Money.")
    signed = abs(value) if kind == EntryKind.INCOME else -abs(value)
    payee, category = get("payee"), get("category")
    if len(payee) > 120 or len(category) > 100:
        raise ValueError("A transaction label, note, or category exceeds its allowed length.")
    return {
        "date": posted_on,
        "amount": signed,
        "kind": kind,
        "payee": payee,
        "category": category,
    }


def preview(user, account, text, mapping, date_style):
    if account.closed_on or len(text.encode("utf-8")) > MAX_BYTES:
        raise ValidationError("Use an active account and a CSV smaller than 1 MiB.")
    if set(mapping) - FIELDS:
        raise ValidationError({"mapping": "Choose supported transaction fields."})
    errors, rows = [], []
    reader = csv.DictReader(StringIO(text.lstrip("\ufeff"), newline=""), strict=True)
    try:
        names = reader.fieldnames or []
        if len(names) != len(set(names)) or any(
            mapping.get(field, field) not in names for field in ("amount", "date")
        ):
            raise ValidationError("The CSV needs distinct headers with mapped amount and date columns.")
        if set(mapping.values()) - set(names):
            raise ValidationError({"mapping": "A mapped source column is missing."})
        today = today_for(user)
        for index, row in enumerate(reader, start=2):
            if index > MAX_ROWS + 1:
                raise ValidationError("Import at most 2,000 transactions at a time.")
            try:
                if None in row:
                    raise ValueError("This row contains extra columns.")
                rows.append({"row": index, **parse_row(row, mapping, account, today, date_style)})
            except (InvalidOperation, ValueError) as exc:
                errors.append(
                    {
                        "row": index,
                        "error": str(exc) if isinstance(exc, ValueError) else "Invalid decimal amount.",
                    }
                )
    except csv.Error as exc:
        raise ValidationError({"csv": f"Invalid CSV format: {exc}"}) from None
    if not rows and not errors:
        raise ValidationError("Add at least one transaction row.")
    if rows:
        start = min(row["date"] for row in rows)
        end = max(row["date"] for row in rows)
        duplicates = posted_fingerprints(account, start, end)
        for row in rows:
            key = fingerprint(row["date"], row["amount"], row["kind"], row["payee"])
            row["duplicate"] = bool(duplicates[key])
            duplicates[key] += 1
    payload = json_value({"rows": rows, "errors": errors})
    return ImportBatch.objects.create(owner=user, account=account, data=payload)


def commit(user, batch, selected, include_duplicates):
    if batch.committed_at:
        return batch.entries.count()
    rows = [row for row in batch.data["rows"] if row["row"] in selected]
    if not rows or len(rows) != len(set(selected)):
        raise ValidationError({"rows": "Choose only valid rows from the preview."})
    selected_rows = [row for row in rows if include_duplicates or not row["duplicate"]]
    if not selected_rows:
        raise ValidationError(
            {"rows": "Choose at least one nonduplicate row or allow duplicates explicitly."}
        )
    start = min(date.fromisoformat(row["date"]) for row in selected_rows)
    end = max(date.fromisoformat(row["date"]) for row in selected_rows)
    duplicates = posted_fingerprints(batch.account, start, end)
    categories = {}
    for category in user.category_set.order_by("parent_id", "pk"):
        categories.setdefault(category.name.casefold(), category)
    for row in selected_rows:
        posted_on, amount = date.fromisoformat(row["date"]), Decimal(row["amount"])
        key = fingerprint(posted_on, amount, row["kind"], row["payee"])
        if duplicates[key] and not include_duplicates:
            raise ValidationError("A matching transaction was posted after preview. Preview again.")
        label = row["category"].casefold()
        if label and label not in categories:
            raise ValidationError({"rows": f"Row {row['row']} names an unknown category."})
        create_entry(
            user,
            batch.account,
            posted_on,
            amount,
            row["kind"],
            payee=row["payee"],
            category=categories.get(label),
            import_batch=batch,
        )
        duplicates[key] += 1
    batch.committed_at = timezone.now()
    batch.save(update_fields=["committed_at"])
    return len(selected_rows)


def undo(user, batch):
    if not batch.committed_at:
        raise ValidationError("Confirm this import before undoing it.")
    entries = batch.entries.filter(voided_at__isnull=True)
    if (
        Settlement.objects.filter(entry__in=entries, ended_at__isnull=True).exists()
        or Loan.objects.filter(disbursement__in=entries).exists()
        or Entry.objects.filter(refund_of__in=entries, voided_at__isnull=True).exists()
    ):
        raise ValidationError("Undo related settlements and refunds before reversing this import.")
    count = entries.update(voided_at=timezone.now())
    if batch.undone_at is None:
        batch.undone_at = timezone.now()
        batch.save(update_fields=["undone_at"])
    return count
