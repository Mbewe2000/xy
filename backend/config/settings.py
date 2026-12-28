import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def env(name, default=None):
    return os.environ.get(name, default)


DEBUG = env("PLANNER_DEBUG", "1") == "1"
SECRET_KEY = env("PLANNER_SECRET_KEY", "django-insecure-local-development-only" if DEBUG else None)
if not SECRET_KEY:
    raise RuntimeError("Set PLANNER_SECRET_KEY in production.")
ORIGIN = env("PLANNER_ORIGIN", "http://localhost:3000").rstrip("/")
ALLOWED_HOSTS = env("PLANNER_ALLOWED_HOSTS", "localhost,127.0.0.1" if DEBUG else "").split(",")
CSRF_TRUSTED_ORIGINS = [ORIGIN] if not DEBUG else [ORIGIN, "http://127.0.0.1:3000"]
if DEBUG and (dev_origin := env("PLANNER_DEV_ORIGIN")):
    CSRF_TRUSTED_ORIGINS.append(dev_origin.rstrip("/"))
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
USE_TZ = True
TIME_ZONE = "UTC"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_USER_MODEL = "accounts.User"

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "drf_spectacular",
    "allauth",
    "allauth.account",
    "allauth.headless",
    "allauth.mfa",
    "allauth.usersessions",
    "accounts.apps.AccountsConfig",
    "money",
    "projects",
    "tasks",
    "reports",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "allauth.account.middleware.AccountMiddleware",
    "allauth.usersessions.middleware.UserSessionsMiddleware",
    "core.api.PrivateResponsesMiddleware",
]
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]
STATIC_URL = "/static/"
MEDIA_ROOT = BASE_DIR / ".private-media"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": env("PGHOST", "127.0.0.1"),
        "PORT": env("PGPORT", "5433" if DEBUG else "5432"),
        "NAME": env("PGDATABASE", "personal_planner"),
        "USER": env("PGUSER", "postgres" if DEBUG else None),
        "PASSWORD": env("PGPASSWORD", "postgres" if DEBUG else None),
    }
}
if not DEBUG and (not DATABASES["default"]["USER"] or not DATABASES["default"]["PASSWORD"]):
    raise RuntimeError("Set PGUSER and PGPASSWORD for the production application role.")

cache_url = env("PLANNER_CACHE_URL")
if not DEBUG and not cache_url:
    raise RuntimeError("Set PLANNER_CACHE_URL to a shared Redis cache in production.")
CACHES = {
    "default": (
        {"BACKEND": "django.core.cache.backends.redis.RedisCache", "LOCATION": cache_url}
        if cache_url
        else {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}
    )
}
SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_HTTPONLY = True
SECURE_SSL_REDIRECT = not DEBUG
SECURE_HSTS_SECONDS = 31536000 if not DEBUG else 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = SECURE_HSTS_PRELOAD = not DEBUG
X_FRAME_OPTIONS = "DENY"
MIDDLEWARE.insert(1, "django.middleware.clickjacking.XFrameOptionsMiddleware")
if env("PLANNER_TRUST_PROXY") == "1":
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
    "allauth.account.auth_backends.AuthenticationBackend",
]
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": f"django.contrib.auth.password_validation.{name}"}
    for name in (
        "UserAttributeSimilarityValidator",
        "MinimumLengthValidator",
        "CommonPasswordValidator",
        "NumericPasswordValidator",
    )
]
ACCOUNT_LOGIN_METHODS = {"username", "email"}
ACCOUNT_SIGNUP_FIELDS = ["username*", "email*", "password1*"]
ACCOUNT_EMAIL_VERIFICATION = "mandatory"
ACCOUNT_PREVENT_ENUMERATION = True
ACCOUNT_LOGOUT_ON_PASSWORD_CHANGE = True
MFA_SUPPORTED_TYPES = ["totp", "recovery_codes"]
MFA_RECOVERY_CODES_SHOW_ONCE = True
HEADLESS_ONLY = True
HEADLESS_CLIENTS = ("browser",)
HEADLESS_SERVE_SPECIFICATION = True
HEADLESS_FRONTEND_URLS = {
    "account_confirm_email": ORIGIN + "/verify-email/{key}",
    "account_reset_password_from_key": ORIGIN + "/reset-password/{key}",
    "account_signup": ORIGIN + "/signup",
}
EMAIL_BACKEND = env(
    "PLANNER_EMAIL_BACKEND",
    "django.core.mail.backends.console.EmailBackend"
    if DEBUG
    else "django.core.mail.backends.smtp.EmailBackend",
)
EMAIL_HOST = env("PLANNER_EMAIL_HOST", "localhost")
EMAIL_PORT = int(env("PLANNER_EMAIL_PORT", "587"))
EMAIL_HOST_USER = env("PLANNER_EMAIL_USER", "")
EMAIL_HOST_PASSWORD = env("PLANNER_EMAIL_PASSWORD", "")
EMAIL_USE_TLS = env("PLANNER_EMAIL_TLS", "1") == "1"
DEFAULT_FROM_EMAIL = env("PLANNER_FROM_EMAIL", "planner@localhost")

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["core.permissions.VerifiedSession"],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 50,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_THROTTLE_RATES": {"discovery": "120/min"},
}
SPECTACULAR_SETTINGS = {"TITLE": "Personal Planner API", "VERSION": "1.0.0", "SERVE_INCLUDE_SCHEMA": False}
