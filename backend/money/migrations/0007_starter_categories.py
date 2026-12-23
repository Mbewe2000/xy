from collections import defaultdict

from django.conf import settings
from django.db import migrations


def add_starter_categories(apps, schema_editor):
    category = apps.get_model("money", "Category")
    user = apps.get_model(settings.AUTH_USER_MODEL)
    database = schema_editor.connection.alias
    existing = defaultdict(set)
    for owner_id, name in (
        category.objects.using(database).filter(parent__isnull=True).values_list("owner_id", "name").iterator()
    ):
        existing[owner_id].add(name.casefold())

    names = (
        "Education", "Entertainment", "Food", "Freelance", "Health", "Housing",
        "Other", "Salary", "Shopping", "Transport", "Utilities",
    )
    for owner_id in user.objects.using(database).filter(is_staff=False).values_list("pk", flat=True).iterator():
        category.objects.using(database).bulk_create(
            [category(owner_id=owner_id, name=name) for name in names if name.casefold() not in existing[owner_id]],
            ignore_conflicts=True,
        )


class Migration(migrations.Migration):
    dependencies = [
        ("money", "0006_purchaseitem_remove_entry_notes_remove_loan_notes_and_more"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [migrations.RunPython(add_starter_categories, migrations.RunPython.noop)]
