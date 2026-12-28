# Daybook frontend

Daybook is the Next.js interface for the Django personal planner. Sign in with your regular Django planner username and password.

## Run locally

From `frontend`, install dependencies with `npm ci` and run `npm run dev -- --hostname 127.0.0.1`. Open [Daybook](http://127.0.0.1:3000). Keep Django running on `127.0.0.1:8000`. Use `.env.local` to change `PLANNER_BACKEND_URL`.

The local `planner_test` account has seeded records in PostgreSQL. Run `python manage.py seed_test_user` from `backend` with `PLANNER_TEST_USER_PASSWORD` set to create this account on a fresh local database. The command preserves later edits. Django's console email backend prints verification and password reset links during local development.

## Connected views

All three tabs (Tasks & projects, Home, and Money) are mounted on one page and the dock switches between them. Use `AppLink` and `navigate` from `lib/navigation.tsx` for links inside the workspace. They change the URL without a server request, so each tab keeps its section, filters, and scroll position. Settings and the Add new menu open from Home. Reports is a section of Home, and Calendar is a section of Money. On phones, dialogs become bottom sheets and `Amount` fields open the calculator keypad in `components/numpad.tsx`.

- **Home** displays the backend calculation, spending, accounts, commitments, and task occurrences.
- **Money** handles transactions and CSV export, provider search, transfers, recurring bills, payment matching, loans, budgets, savings allocations, receipts, forecasts, and reconciliation.
- **Tasks, Projects, and Calendar** organize work and events with no impact on the ledger.
- **Reports** displays the backend cash flow, budgets, upcoming movements, savings, task summaries, and reviews.
- **Settings** manages preferences, email, sessions, authentication, CSV imports, and data export. **API tools** reads the live OpenAPI contract and can run planner operations that don’t have a dedicated screen.

The Next.js route handler forwards planner and Allauth requests to Django. The browser uses same-origin session cookies and CSRF. Django remains responsible for access control, custom categories, calculations, and mutations.

## Verify the project

- `npm run typecheck`
- `npm run build`
- `npm run test:e2e -- navigation calculator` with Next.js running. It answers API requests itself and needs no account.
- `npm run test:e2e` with Django and Next.js running. Set `PLAYWRIGHT_TEST_PASSWORD` to the seeded account's password for the read checks. Set `PLAYWRIGHT_PLANNER_USER` and `PLAYWRIGHT_PLANNER_PASSWORD` to a separate disposable verified account for the write workflow. The browser tests use installed Chrome on Windows or Playwright Chromium where available.

Dashboard and task navigation references include [Monarch’s dashboard overview](https://help.monarch.com/hc/en-us/articles/360048393272-Getting-Started-with-Monarch) and [Linear’s project organization](https://linear.app/docs/projects).
