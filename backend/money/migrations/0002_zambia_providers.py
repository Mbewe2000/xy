from datetime import date
from uuid import NAMESPACE_URL, uuid5

from django.db import migrations
from django.utils.text import slugify

PROVIDERS = (
    ("bank", "AB Bank Zambia", "AB Bank, ABB", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Absa Bank Zambia", "Absa", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Access Bank Zambia", "Access", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Bank of China Zambia", "BOC", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Citibank Zambia", "Citi", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Ecobank Zambia", "Ecobank", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "First Alliance Bank Zambia", "FAB", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "First Capital Bank Zambia", "FCB", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "First National Bank Zambia", "FNB", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Indo-Zambia Bank", "Indo Zambia, IZB", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Stanbic Bank Zambia", "Stanbic", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Standard Chartered Bank Zambia", "Standard Chartered, StanChart, SCB", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "United Bank for Africa Zambia", "UBA", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Zambia Industrial Commercial Bank", "ZICB", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("bank", "Zambia National Commercial Bank", "Zanaco", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("mobile_money", "Airtel Money", "Airtel, Airtel Mobile Commerce", "https://www.airtel.co.zm/zm/personal/my-airtel-app"),
    ("mobile_money", "MTN MoMo", "MTN, MTN Mobile Money, MoMo", "https://www.mtn.zm/momo/"),
    ("mobile_money", "Zamtel Money", "Zamtel, Zamtel Kwacha, Zamtel Mobile Money", "https://www.mots.gov.zm/?p=7890"),
    ("wallet", "Bevura (Yafika)", "", "https://yafika.net/products/"),
    ("wallet", "Chipper Cash", "", "https://support.chippercash.com/en/articles/11894893-zambia-add-cash-overview"),
    ("wallet", "ChitChat", "", "https://onchitchat.com/wallet-terms-and-conditions"),
    ("wallet", "eTumba (AB Bank)", "", "https://www.abbank.co.zm/wp-content/uploads/2025/07/2024-AB-Bank-Zambia-Annual-Report-comp.pdf#page=15"),
    ("wallet", "FNB eWallet", "", "https://www.fnbzambia.co.zm/services/eWallet.html"),
    ("wallet", "Lupiya Wallet", "", "https://www.lupiya.com/payments"),
    ("wallet", "Mukuru Wallet", "", "https://www.mukuru.com/zm/services/mukuru-wallet/"),
    ("wallet", "MyPay", "", "https://mypay.solutions/about"),
    ("wallet", "Mytalu", "", "https://www.mytalu.io/"),
    ("wallet", "Sampay", "", "https://www.payments.samafricaonline.com/"),
    ("wallet", "SPENN", "", "https://www.spenn.com/faq/"),
    ("wallet", "VitPay", "", "https://www.vitpayzambia.com/wallet-faq"),
    ("wallet", "Zampost Money", "", "https://zampost.com.zm/zampost_wallet.html"),
    ("deposit_institution", "Bayport Financial Services Zambia", "Bayport", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("deposit_institution", "FINCA Zambia", "", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("deposit_institution", "LOLC Finance Zambia", "", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("deposit_institution", "Madison Finance", "", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("deposit_institution", "Micro Finance Zambia", "", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("deposit_institution", "National Savings and Credit Bank", "NATSAVE", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("deposit_institution", "Pulse Financial Services", "EFC Zambia", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("deposit_institution", "VisionFund Zambia", "", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
    ("deposit_institution", "Zambia National Building Society", "ZNBS", "https://www.boz.zm/financial-stability/registered-financial-institutions"),
)

def seed(apps, schema_editor):
    provider = apps.get_model("money", "Provider")
    for kind, name, aliases, source in PROVIDERS:
        key = slugify(name)
        provider.objects.using(schema_editor.connection.alias).get_or_create(
            key=key, defaults={"id": uuid5(NAMESPACE_URL, "personal-planner/providers/" + key),
                               "type": kind, "name": name, "aliases": aliases, "source_url": source,
                               "reviewed_on": date(2026, 12, 23)},
        )

class Migration(migrations.Migration):
    dependencies = [("money", "0001_initial")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
