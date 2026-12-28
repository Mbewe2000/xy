from django.db import migrations
from django.db.models import Q


def categorise_project_purchases(apps, schema_editor):
    items = apps.get_model("money", "PurchaseItem").objects.using(schema_editor.connection.alias)
    categories = apps.get_model("money", "Category").objects.using(schema_editor.connection.alias)
    entries = apps.get_model("money", "Entry").objects.using(schema_editor.connection.alias)
    linked = items.filter(entry_id__isnull=False)
    for owner_id in linked.order_by().values_list("owner_id", flat=True).distinct():
        category, _ = categories.get_or_create(owner_id=owner_id, parent_id=None, name="Saving projects")
        purchases = linked.filter(owner_id=owner_id).values("entry_id")
        entries.filter(owner_id=owner_id).filter(Q(pk__in=purchases) | Q(refund_of_id__in=purchases)).update(category_id=category.pk)


class Migration(migrations.Migration):
    dependencies = [("money", "0007_starter_categories")]
    operations = [migrations.RunPython(categorise_project_purchases, migrations.RunPython.noop)]
