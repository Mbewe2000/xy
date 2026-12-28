from django.db import migrations, models


def remove_presets(apps, schema_editor):
    database = schema_editor.connection.alias
    account = apps.get_model("money", "Account").objects.using(database)
    provider = apps.get_model("money", "Provider").objects.using(database)
    legacy_types = ("wallet", "deposit_institution")
    retired = provider.filter(type__in=legacy_types)
    for provider_id, name in retired.values_list("pk", "name"):
        linked = account.filter(provider_id=provider_id)
        linked.filter(custom_provider="").update(custom_provider=name)
        linked.update(type="other", provider=None, subtype="")
    account.filter(type__in=legacy_types).update(type="other", provider=None, subtype="")
    retired.delete()


class Migration(migrations.Migration):
    dependencies = [("money", "0008_project_purchase_categories")]
    operations = [
        migrations.RunPython(remove_presets, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="account", name="type",
            field=models.CharField(max_length=24, choices=[
                ("cash", "Cash"), ("bank", "Bank"), ("mobile_money", "Mobile"), ("other", "Other"),
            ]),
        ),
        migrations.AlterField(
            model_name="provider", name="type",
            field=models.CharField(max_length=24, choices=[
                ("cash", "Cash"), ("bank", "Bank"), ("mobile_money", "Mobile"), ("other", "Other"),
            ]),
        ),
    ]
