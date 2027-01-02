# Daybook frontend

Daybook is the Next.js interface for the Django personal planner. Sign in with your regular Django planner username and password.

## Run locally

From `frontend`, install dependencies with `npm ci` and run `npm run dev -- --hostname 127.0.0.1`. Open [Daybook](http://127.0.0.1:3000). Keep Django running on `127.0.0.1:8000`. Use `.env.local` to change `PLANNER_BACKEND_URL`.

The local `planner_test` account has seeded records in PostgreSQL. Run `python manage.py seed_test_user` from `backend` with `PLANNER_TEST_USER_PASSWORD` set to create this account on a fresh local database. The command preserves later edits. Django's console email backend prints verification and password reset links during local development.

## Optimized phone preview

For testing on a phone, use the compiled frontend on port 3000. Keep Django running on port 8000. With port 3000 free, run these PowerShell commands from `frontend`.

```powershell
$env:PLANNER_BUILD_DIR = ".next-verify"
npm.cmd run build
npm.cmd run start -- --hostname 0.0.0.0 --port 3000
```

Open the configured LAN address on the phone. This preview uses the files from the last build. For live editing, stop the preview, open a fresh terminal in `frontend`, and run `npm.cmd run dev`.

## Connected views

The dock switches between Analytics, Home and Settings. Use `AppLink` from `components/navigation.tsx` and `navigate` from `lib/navigation.ts` to preserve each tab’s section, filters and scroll position. Home shortcuts and their sheets share `components/quick-actions.tsx`. Income, Expense and Transfer use the numeric keypad in `components/numpad.tsx`. Sheets fit their visible fields and scroll when the content exceeds the available height.

- **Analytics** shows cash flow, transaction history, budgets and detailed reviews. Budget management includes categories.
- **Home** shows the balance, daily allowance, shortcuts, savings progress, payments, credit and tasks. Its calendar opens the agenda.
- **Settings** manages accounts, bills, loans, savings, preferences, security, imports and downloads.
- **Tasks & projects** opens from Settings or Home as a separate screen with its own sections. Work projects organize tasks. Savings projects link purchases to the ledger.

The Next.js route handler forwards planner and Allauth requests to Django. The browser uses same-origin session cookies and CSRF. Django remains responsible for access control, custom categories, calculations, and mutations.

## Verify the project

- `npm run typecheck`
- `npm run build`
- `npm run test:e2e -- navigation calculator` with Next.js running. It answers API requests itself and needs no account.
- `npm run test:e2e` with Django and Next.js running. Set `PLAYWRIGHT_TEST_PASSWORD` to the seeded account's password for the read checks. Set `PLAYWRIGHT_PLANNER_USER` and `PLAYWRIGHT_PLANNER_PASSWORD` to a separate disposable verified account for the write workflow. The browser tests use installed Chrome on Windows or Playwright Chromium where available.

Dashboard and task navigation references include [Monarch’s dashboard overview](https://help.monarch.com/hc/en-us/articles/360048393272-Getting-Started-with-Monarch) and [Linear’s project organization](https://linear.app/docs/projects).
