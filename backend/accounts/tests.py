import re
from urllib.parse import unquote

from allauth.account.models import EmailAddress
from allauth.usersessions.models import UserSession
from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings

User = get_user_model()
PASSWORD = "Kudu-river-copper-594!"
BASE = "/_allauth/browser/v1"


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class BrowserSessionTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="planner", email="planner@example.org", password=PASSWORD
        )
        self.email = EmailAddress.objects.create(
            user=self.user, email=self.user.email, verified=True, primary=True
        )
        self.browser = Client(enforce_csrf_checks=True)

    def auth(self, client, username="planner"):
        token = client.get("/api/v1/csrf/").json()["token"]
        identifier = "email" if "@" in username else "username"
        return client.post(
            f"{BASE}/auth/login",
            {identifier: username, "password": PASSWORD},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )

    def test_browser_authentication_and_csrf(self):
        invalid = self.browser.post(
            f"{BASE}/auth/login",
            {"username": "planner", "password": PASSWORD},
            content_type="application/json",
        )
        self.assertEqual(invalid.status_code, 403)
        self.assertEqual(self.auth(self.browser).status_code, 200)
        profile = self.browser.get("/api/v1/me/")
        self.assertEqual(profile.json()["currency"], "ZMW")
        self.assertEqual(profile.headers["Cache-Control"], "private, no-store")
        self.assertEqual(
            self.browser.patch("/api/v1/me/", {"theme": "dark"}, content_type="application/json").status_code,
            403,
        )
        token = self.browser.get("/api/v1/csrf/").json()["token"]
        self.assertEqual(
            self.browser.patch(
                "/api/v1/me/", {"theme": "dark"}, content_type="application/json", HTTP_X_CSRFTOKEN=token
            ).status_code,
            200,
        )
        self.assertEqual(self.browser.delete(f"{BASE}/auth/session", HTTP_X_CSRFTOKEN=token).status_code, 401)
        self.assertEqual(self.browser.get("/api/v1/me/").status_code, 403)

    def test_signup_verification_and_password_reset_links(self):
        from django.core import mail

        token = self.browser.get("/api/v1/csrf/").json()["token"]

        def post(path, data):
            return self.browser.post(
                f"{BASE}/{path}", data, content_type="application/json", HTTP_X_CSRFTOKEN=token
            )

        email = "new-planner@example.org"
        signup = post("auth/signup", {"username": "newplanner", "email": email, "password": PASSWORD})
        self.assertEqual(signup.status_code, 401, signup.content)
        self.assertEqual(self.browser.get("/api/v1/me/").status_code, 403)
        verify_url = re.search(r"/verify-email/([^\s]+)", mail.outbox[-1].body)
        self.assertIsNotNone(verify_url)
        verification = post("auth/email/verify", {"key": unquote(verify_url.group(1))})
        self.assertIn(verification.status_code, (200, 401), verification.content)
        self.assertTrue(EmailAddress.objects.filter(email=email, verified=True).exists())
        self.assertEqual(self.browser.get("/_allauth/openapi.json").status_code, 200)

        self.browser = Client(enforce_csrf_checks=True)
        token = self.browser.get("/api/v1/csrf/").json()["token"]
        self.assertEqual(post("auth/password/request", {"email": email}).status_code, 200)
        reset_url = re.search(r"/reset-password/([^\s]+)", mail.outbox[-1].body)
        self.assertIsNotNone(reset_url)
        password = "mopane-rain-1138!"
        reset = post("auth/password/reset", {"key": unquote(reset_url.group(1)), "password": password})
        self.assertIn(reset.status_code, (200, 401), reset.content)
        self.assertTrue(User.objects.get(email=email).check_password(password), reset.content)

    def test_unverified_and_revocation(self):
        self.email.verified = False
        self.email.save()
        self.assertEqual(self.auth(self.browser, self.user.email).status_code, 401)
        self.assertEqual(self.browser.get("/api/v1/me/").status_code, 403)
        self.email.verified = True
        self.email.save()
        self.assertEqual(self.auth(self.browser, self.user.email).status_code, 200)
        other_browser = Client(enforce_csrf_checks=True)
        self.assertEqual(self.auth(other_browser, self.user.email).status_code, 200)
        tracked = UserSession.objects.get(user=self.user, session_key=self.browser.session.session_key)
        token = other_browser.get("/api/v1/csrf/").json()["token"]
        revoked = other_browser.delete(
            f"{BASE}/auth/sessions",
            {"sessions": [tracked.pk]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(revoked.status_code, 200, revoked.content)
        self.assertEqual(self.browser.get("/api/v1/me/").status_code, 403)

    def test_totp_required_before_planner_access(self):
        from allauth.mfa.totp.internal.auth import (
            format_hotp_value,
            hotp_value,
            yield_hotp_counters_from_time,
        )

        self.assertEqual(self.auth(self.browser).status_code, 200)
        token = self.browser.get("/api/v1/csrf/").json()["token"]

        def post(path, data):
            return self.browser.post(
                f"{BASE}/{path}", data, content_type="application/json", HTTP_X_CSRFTOKEN=token
            )

        self.assertEqual(post("auth/reauthenticate", {"password": PASSWORD}).status_code, 200)
        enroll = self.browser.get(f"{BASE}/account/authenticators/totp")
        self.assertEqual(enroll.status_code, 404, enroll.content)
        secret = enroll.json()["meta"]["secret"]

        def code():
            return format_hotp_value(hotp_value(secret, next(yield_hotp_counters_from_time())))

        enrolled = post("account/authenticators/totp", {"code": code()})
        self.assertEqual(enrolled.status_code, 200, enrolled.content)
        self.browser = Client(enforce_csrf_checks=True)
        self.assertEqual(self.auth(self.browser).status_code, 401)
        self.assertEqual(self.browser.get("/api/v1/me/").status_code, 403)
        token = self.browser.get("/api/v1/csrf/").json()["token"]
        result = post("auth/2fa/authenticate", {"code": code()})
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(self.browser.get("/api/v1/me/").status_code, 200)

    def test_password_change_revokes_all_devices(self):
        other_browser = Client(enforce_csrf_checks=True)
        self.assertEqual(self.auth(other_browser).status_code, 200)
        self.assertEqual(self.auth(self.browser).status_code, 200)
        token = self.browser.get("/api/v1/csrf/").json()["token"]
        change = self.browser.post(
            f"{BASE}/account/password/change",
            {"current_password": PASSWORD, "new_password": "miombo-wildlife-G17x!"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertIn(change.status_code, (200, 401), change.content)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("miombo-wildlife-G17x!"), change.content)
        self.assertFalse(UserSession.objects.filter(user=self.user).exists())
        self.assertEqual(other_browser.get("/api/v1/me/").status_code, 403)
        self.assertEqual(self.browser.get("/api/v1/me/").status_code, 403)

    def test_account_deletion_requires_reauthentication_and_revokes_devices(self):
        other_browser = Client(enforce_csrf_checks=True)
        self.assertEqual(self.auth(other_browser).status_code, 200)
        self.assertEqual(self.auth(self.browser).status_code, 200)
        token = self.browser.get("/api/v1/csrf/").json()["token"]

        def post(path, data):
            return self.browser.post(path, data, content_type="application/json", HTTP_X_CSRFTOKEN=token)

        from core.dates import today_for
        from money.models import Account, Entry

        date = today_for(self.user)
        account = Account.objects.create(owner=self.user, name="Cash", type="cash", opening_date=date)
        Entry.objects.create(owner=self.user, account=account, date=date, amount=100, kind="income")
        self.assertEqual(post("/api/v1/me/delete/", {"confirmation": "DELETE"}).status_code, 403)
        self.assertEqual(post(f"{BASE}/auth/reauthenticate", {"password": PASSWORD}).status_code, 200)
        result = post("/api/v1/me/delete/", {"confirmation": "DELETE"})
        self.assertEqual(result.status_code, 204, result.content)
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())
        self.assertFalse(Entry.objects.filter(account=account).exists())
        self.assertEqual(other_browser.get("/api/v1/me/").status_code, 403)
