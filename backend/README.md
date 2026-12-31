# Personal Planner backend

Django 5.2, Django REST Framework, Allauth Headless, and PostgreSQL implement the planner API. Django owns the database and the calculation of balances, Safe to Spend, commitments, and repayments. Projects and tasks share calendar and dashboard views with Money through separate queries.

## Local setup

Run from this directory in PowerShell. Use Python 3.12–3.14 and PostgreSQL 16 or later.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe setup_db.py
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py test
.\.venv\Scripts\python.exe manage.py createsuperuser
.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000
```

Local defaults match this workspace's PostgreSQL listener. The database is `personal_planner` on `127.0.0.1:5433`, using the requested development role and password `postgres`. Change `PGPORT` in `.env` if your instance uses 5432. `setup_db.py` creates the database only if it is missing. Django creates a separate test database, so the local development role needs permission to create databases. The provider seed is applied automatically by migrations.

Open [Django admin](http://127.0.0.1:8000/admin/) to manage users and groups with a Django superuser. The admin route is enabled under the local development configuration.

## Local sample history

Run `python manage.py seed_test_user` with `PLANNER_TEST_USER_PASSWORD` set to create the local `planner_test` login. Running it again preserves existing data.

To replace that user's planner data with 12 complete calendar months plus the current month to date, run `python manage.py seed_test_user --reset`. This deletes the test user's planner records and receipts. It preserves the login, preferences, other users and shared provider directory. Both modes require development settings.

## API

Planner OpenAPI is available at `/api/v1/schema/` to a verified session. The Allauth specification is available at `/_allauth/openapi.json`. Use the `/_allauth/browser/v1/` endpoints for sign-up, verification, sign-in, password recovery, MFA, and sessions. Development email appears in the Django console. Verification and reset pages use the decoded route parameter as the Allauth `key`.

Send browser requests to the same origin. Before an unsafe request, get the masked CSRF token from `GET /api/v1/csrf/` and send it as `X-CSRFToken`. Refresh the token after sign-in. The browser carries Django's session cookie.

| Area | Routes under `/api/v1/` |
|---|---|
| Profile and portability | `me/`, `me/export/`, `me/delete/` |
| Today and calendar | `today/`, `calendar/`, `priorities/` |
| Projects and planning | `projects/`, `tasks/`, `events/`, `reviews/{weekly or monthly}/` |
| Search and reports | `search/?q=...`, `reports/{budget-actual, cash-flow, upcoming, savings, tasks}/` |
| Accounts and dropdowns | `money/accounts/`, `money/providers/`, `money/presets/`, `money/categories/` |
| Money movements | `money/transactions/`, `money/transactions/transfer/`, `money/settlements/`, `money/loans/` |
| Schedules and savings | `money/schedules/`, `money/occurrences/`, `money/goals/`, `money/allocations/`, `money/budgets/` |
| Calculations | `money/safe-to-spend/?account_id=...`, `money/accounts/{id}/forecast/`, `money/accounts/{id}/reconcile/` |
| Files and imports | `money/receipts/`, `money/imports/`, `money/transactions/export/` |

Provider search returns shared presets in `results` and the user's saved custom names in `custom`. Use `money/payment-matches/` with a loan or occurrence ID to search eligible posted entries from the last 30 days. The optional date sets the end of the search window. Use `money/schedules/subscription-matches/?name=...` to check for an existing subscription before saving.

Forecasts include `next_payday` even when it falls after the selected date range. Use `money/accounts/{id}/reconciliation-preview/?date=...&actual=...` to get the tracked balance and difference before posting a reconciliation. The adjustment checks the submitted `expected` balance against the ledger again before writing.

Posting a transaction, transfer, loan, settlement, reconciliation, savings allocation, or correction requires an `Idempotency-Key` header. Use a unique key for each intended action and reuse it only when retrying that action. Money inputs use decimal strings in the user's configured currency. Dates use ISO format.

The CSV import endpoint accepts `account`, `csv`, an optional `mapping` from planner fields to CSV column names, and `date_style` (`iso` or `day_first`). It returns a preview with line numbers, errors, and duplicate candidates. Submit selected line numbers to `POST money/imports/{id}/commit/`. Undo uses `POST money/imports/{id}/undo/`.

## Production configuration

Set `PLANNER_DEBUG=0`, `PLANNER_SECRET_KEY`, `PLANNER_ALLOWED_HOSTS`, `PLANNER_ORIGIN`, and `PLANNER_CACHE_URL`. Set `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, and `PGPASSWORD` for the provisioned database and application role. Configure SMTP through the `PLANNER_EMAIL_*` and `PLANNER_FROM_EMAIL` settings. Keep the HTTPS reverse proxy in front of Django. Set `PLANNER_TRUST_PROXY=1` only when the proxy sets and sanitizes `X-Forwarded-Proto`. Keep `.private-media` on a persistent private volume and access receipts through the authenticated API.

```powershell
.\.venv\Scripts\python.exe manage.py check --deploy
.\.venv\Scripts\python.exe manage.py spectacular --validate
.\.venv\Scripts\waitress-serve.exe --listen=127.0.0.1:8000 config.wsgi:application
```

An optional scheduler can invoke `manage.py send_planner_reminders` periodically. Notifications require profile opt-in and verified email. Back up PostgreSQL and the private media volume together. Restore into a separate database and directory and run the application against that copy to verify the backup.

The frontend handles the browser UI, local date refresh, PWA installation, and offline display. User-facing dashboard views should revalidate the session and reload financial data on resume or reconnect.
