from io import BytesIO
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from core.dates import today_for

from .models import Account, Entry
from .tests import MONEY, make_user


class PortabilityTests(TestCase):
    def setUp(self):
        self.user = make_user("archives")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.day = today_for(self.user)
        self.account = Account.objects.create(
            owner=self.user, name="Cash", type="cash", opening_date=self.day
        )

    def test_import_preview_commit_retry_and_undo(self):
        preview = self.client.post(
            MONEY + "imports/",
            {
                "account": self.account.pk,
                "mapping": {"date": "Day", "amount": "Value"},
                "csv": f"Day,Value,payee\n{self.day},40,Allowance\n{self.day},-10,Groceries\ninvalid,2,Bad date",
            },
            format="json",
        )
        self.assertEqual(preview.status_code, 201, preview.data)
        self.assertEqual(len(preview.data["data"]["rows"]), 2)
        self.assertEqual(len(preview.data["data"]["errors"]), 1)
        self.assertEqual(Entry.objects.count(), 0)
        base = MONEY + f"imports/{preview.data['id']}/"
        for _ in range(2):
            result = self.client.post(base + "commit/", {"rows": [2, 3]}, format="json")
            self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(Entry.objects.count(), 2)
        self.assertEqual(self.client.post(base + "undo/", {}, format="json").json()["reversed"], 2)
        self.assertEqual(Entry.objects.filter(voided_at__isnull=True).count(), 0)

    def test_private_receipt_and_export(self):
        entry = Entry.objects.create(
            owner=self.user, account=self.account, date=self.day, amount=-10, kind="expense"
        )
        with TemporaryDirectory() as folder, override_settings(MEDIA_ROOT=folder):
            receipt = self.client.post(
                MONEY + "receipts/",
                {
                    "entry": entry.pk,
                    "file": SimpleUploadedFile("proof.pdf", b"%PDF-1.7\n"),
                },
                format="multipart",
            )
            self.assertEqual(receipt.status_code, 201, receipt.data)
            url = MONEY + f"receipts/{receipt.data['id']}/download/"
            self.assertEqual(b"".join(self.client.get(url).streaming_content), b"%PDF-1.7\n")
            export = self.client.get("/api/v1/me/export/")
            with ZipFile(BytesIO(b"".join(export.streaming_content))) as archive:
                self.assertTrue(any(name.startswith("receipts/") for name in archive.namelist()))
                self.assertIn(b"proof.pdf", archive.read("receipt.json"))
            self.client.force_authenticate(make_user("stranger"))
            self.assertEqual(self.client.get(url).status_code, 404)
            self.client.force_authenticate(self.user)
            with self.captureOnCommitCallbacks(execute=True):
                self.assertEqual(
                    self.client.delete(MONEY + f"receipts/{receipt.data['id']}/").status_code, 204
                )
