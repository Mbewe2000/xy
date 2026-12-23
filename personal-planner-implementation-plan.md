# Personal finance and planning app

[Safe to Spend](#safe-to-spend) · [Loans](#loans-and-repayments) · [Dropdowns](#forms-and-dropdowns) · [Zambia directory](#zambia-provider-directory) · [Projects](#tasks-and-projects) · [Quality of life](#quality-of-life) · [Sign-in](#authentication-and-authorization) · [Build order](#build-order) · [Acceptance checks](#acceptance-checks)

## Goal

Build a private, mobile-first planner that answers three questions when the user opens **Today**.

1. How much can I spend today after covering commitments?
2. What should I work on today, and which projects do those tasks belong to?
3. What bills, repayments, and deadlines are coming up?

**Safe to Spend** is the only daily spending figure. A payment is recorded once and reflected everywhere it matters. Projects organize tasks. Creating, editing, completing, or archiving a project or task can never move money or change a financial calculation.

Start with Zambia defaults of **ZMW** (displayed as K) and **Africa/Lusaka**. The user confirms these during setup, adds an account and its opening balance, then enters upcoming commitments. All money movement is recorded manually. Choosing a provider does not connect to a bank or initiate a payment.

## Architecture

Deploy Next.js and Django behind a single HTTPS origin with PostgreSQL as the database. Both services can share a host. Use one Django project with five apps.

| Component | Responsibility |
|---|---|
| Next.js App Router | Render pages, forms, and charts. Use TypeScript, Tailwind CSS, shadcn/ui, TanStack Query for private client data, and Recharts for reports. |
| Django REST Framework (DRF) | Own all validation, permissions, payments, scheduling, balances, and Safe to Spend. Return authoritative amounts and dates to the UI. |
| PostgreSQL | Store planner records, user accounts, Django sessions, and transactional constraints. Only Django accesses the database. |
| `accounts` | Custom user, Allauth, profile, privacy preferences, currency, timezone, and cycle settings. |
| `money` | Provider directory, tracked accounts, entries, categories, budgets, schedules, loans, payments, reserves, and forecasts. |
| `tasks` | Inbox, scheduling, priorities, optional project membership, subtasks, completion, events, and recurrence. |
| `projects` | Project names, descriptions, deadlines, status, and task lists. |
| `reports` | Read-only summaries scoped to the signed-in user. Reuse Money and Tasks calculations. |

Route `/api/v1/*` and `/_allauth/*` to Django. Route pages and assets to Next.js. Mount app URL configurations from `config/urls.py`. Keep route details in the [API contract](#api-contract). Use the [Allauth Headless installation guide](https://docs.allauth.org/en/latest/headless/installation.html) for the pinned version, including applicable callback routes.

Today, Calendar, and reviews combine separate finance and planning results. Calculate summaries and in-app reminders on demand. Introduce a scheduled Django job only when outbound reminders are enabled.

## Navigation and daily use

Use a mobile bottom bar with **Today · Money · Add · Tasks · Calendar**. Group Tasks, Projects, and Savings projects in one workspace. Expose Reports and Settings in the main menu. Keep Add available on desktop and mobile.

| View | Primary actions |
|---|---|
| Today | See Safe to Spend and its breakdown, switch accounts, record an expense or income, add a task, pick up to three daily priorities, and review overdue and upcoming items. |
| Money | Switch between accounts, transactions, budgets, bills, subscriptions, loans, savings, and forecast. Show balances, amounts due, and paid history separately. |
| Tasks and projects | Create standalone tasks or add tasks from a project. Open savings projects to plan and record purchases. |
| Calendar | Toggle tasks, events, project deadlines, bills, renewals, repayments, and expected income. Opening an item edits the original record. |
| Reports | Explore current-month cash flow in an interactive doughnut chart and see budget, payment, and savings summaries. |
| Settings | Manage profile, sign-in, sessions, appearance, privacy, detailed reports, downloads, and account deletion. |

On first use, let the user start with tasks alone. Show **Add an account** in place of a spending figure until setup. After entry of a balance, prompt for recurring commitments and clearly label the estimate as based on recorded items.

## Safe to Spend

The headline on Today answers **How much can I spend per day through the end of this cycle?** Show the selected account, posted balance, committed amount, protected savings, days remaining, and an expandable list of deductions. Show spending already recorded today beside the estimate. Today's figure updates after every entry.

### Calculation

Django calculates one estimate per selected account. Use the user's local date. Default to the calendar month. For a custom payday cycle, start on the chosen day of each month and end the day before the next start. Clamp a missing start day to the final day of that month and preserve the original day for the next month.

| Input | Include |
|---|---|
| Posted balance | Opening balance plus all posted movements through today, including transfers, loan movements, refunds, fees, and corrections. |
| Unpaid commitments | Outstanding portions of outgoing bills, rent, subscriptions, and loan payments assigned to this account, due on or before cycle end. Include overdue items from earlier cycles. |
| Protected savings | Amounts explicitly set aside within this account for goals or irregular expenses, still held in its balance. |
| Days left | Calendar days from today through cycle end, inclusive. At least one. |

```text
available = posted balance − unpaid commitments − protected savings
Safe to Spend per day = round down(max(available, 0) / days left)
shortfall = max(−available, 0)
```

Calculate with decimals and round down only the final daily figure to the currency's smallest unit. If funds fall short, display **K0.00/day** and the shortfall. On the last day show the full positive amount available. Provide a direct link from every deduction to its source.

- Assign each outgoing commitment to one funding account. Preselect the only account or ask the user to choose. Keep unassigned drafts visible with a warning that the estimate is incomplete. Never silently assign every obligation to every account.
- Include each occurrence once. A posted payment reduces both the balance and the amount outstanding in the same operation. Early payments, partial payments, payments from another account, and reversals update all affected accounts. A fee is a separate expense.
- Exclude unpaid income, expected loan collections, unused budget limits, unallocated goal targets, and future cycles. Show those expected cash movements separately in Forecast. Skip cancelled or explicitly skipped occurrences.
- Money transferred into a separate savings account has already left the source. Release any matching reserve there. When a saved-for expense becomes a commitment, convert the matching reserve to that commitment atomically so the same money is protected once.
- Update after posting, linking, reversing, editing a schedule, changing a reserve, switching accounts, or changing cycle settings. Refresh at local midnight, when an open tab resumes, and after reconnecting. Use the server's cycle dates across all screens.

### Worked example

With 25 days left, the selected account holds K2,500. Rent of K1,000 and a loan of K500 are due this cycle. There are no savings reserves or fees.

| Action on the same day | Posted balance | Unpaid rent | Loan outstanding | Available | Safe to Spend |
|---|---:|---:|---:|---:|---:|
| Before payment | K2,500 | K1,000 | K500 | K1,000 | K40/day |
| Pay K200 toward the loan | K2,300 | K1,000 | K300 | K1,000 | K40/day |
| Pay the remaining K300 | K2,000 | K1,000 | K0 | K1,000 | K40/day |
| Spend K100 on groceries | K1,900 | K1,000 | K0 | K900 | K36/day |

## Money

### Accounts and transactions

- Track multiple accounts, including two at the same provider. Give each a nickname, opening date, opening balance, and type. Use a single currency per user. Lock currency changes after the first entry until an explicit conversion or migration is available.
- Record income, expenses, transfers, and refunds with date, amount, account, category where applicable, and payee. Future entries stay scheduled until confirmed. Search and filter by text, account, date, category, type, status, and amount.
- Post transfers between two distinct owned accounts atomically. Exclude both principal movements from user-wide income and spending. Record any bank or mobile money fee once against the paying account. Link refunds to purchases and reduce category spending in the refund period.
- Allow edits to descriptions and categories. Correct posted financial amounts by reversing and replacing the entry with a history trail. Reverse both legs of a transfer together. Reversing an applied payment reopens the amount due. Unlinking a mistakenly matched entry preserves the original account movement.
- Reconcile against a statement or wallet balance by showing the difference, checking for missed entries, and offering an explicit dated adjustment with a reason. Exclude adjustments and opening balances from income and spending.
- Close an account only after resolving its balance and moving or releasing outstanding commitments and reserves. Preserve the history and hide closed accounts from new entries.

### Bills, subscriptions, and income

Use one schedule for each repeating item. Types include Bill, Rent, Subscription, and Income. Support one-off items too. Store the account, category, amount, start date, repeat rule, optional end date, and reminder. Use one-time or recurring estimates for variable bills. Let the user confirm the actual total before settling.

1. Generate unique occurrences by schedule and original due date. Keep an occurrence's identity when rescheduling. Clamp dates such as the 31st to the last valid day and restore the original day next month. Allow **This occurrence** or **This and future occurrences** edits. Preserve posted history and earlier unpaid amounts.
2. Show upcoming, due today, overdue, partially paid, paid, skipped, and cancelled items. A due date never moves money. Confirm incoming salary or other recurring income before increasing a balance.
3. On **Record payment** or **Record receipt**, create a transaction or link a matching existing entry. Show possible matches by account, amount, direction, and date, with explicit user selection. Record against the actual account used. Offer **Pay remaining** for partial payments.
4. A subscription is one scheduled item with optional renewal review and cancellation reminders. Show normalized monthly and annual costs, and warn on likely duplicates. Cancelling a series stops future occurrences while preserving past payments.
5. Forecast balances by date from posted cash and outstanding scheduled inflows and outflows. Show the first projected shortfall, clearly distinguishing estimates from posted cash. Keep the next payday visible even when it falls outside this cycle.

### Loans and repayments

| Direction | Initial movement if recorded now | Settlement | Safe to Spend treatment |
|---|---|---|---|
| **I owe** | Incoming borrowed principal | Pay out from a tracked account | Reserve the unpaid amount due by cycle end, including arrears. |
| **Owed to me** | Outgoing principal lent | Receive into a tracked account | Count receipts only when posted. |

- Enter the person or institution, direction, principal, start date, due date, account, and optional note. For an existing loan, enter its opening outstanding balance without posting the original disbursement again. For a new loan, record or link the actual disbursement once. The disbursement and future repayment may use different accounts.
- Show separate totals for **I owe** and **Owed to me**. Each loan shows original principal, opening amount outstanding, amount settled since tracking began, remaining balance, next due date, and dated history with account and reference.
- Allow **Record repayment**, **Record receipt**, **Settle remaining**, or **Link transaction**. Default the amount to the remaining balance. Accept positive partial amounts up to that balance. Reject overpayment. Flag overdue whenever an amount remains after its due date, including partially settled loans.
- Derive the remainder from opening outstanding less unreversed settlements. When it reaches zero, mark the loan settled and clear reminders. Reversing a settlement restores the correct amount and due status.
- Use one due date initially. Both directions generate a calendar item. Only **I owe** creates a reservation. Never create a duplicate bill. If instalment schedules are added later, reserve only instalments due in the cycle plus arrears.
- Borrowing, lending, and principal repayments change cash balances. Report these separately from earned income and category spending. Reclassify an existing entry when linked and restore its prior classification if unlinked. Record fees or interest paid separately as expenses. Defer interest calculations and amortization tables.

### Payment integrity

Use one Django service for bill payments, subscription renewals, receipts, and loan settlements. In a database transaction, lock the target and any existing entry, verify ownership, currency, direction, current remainder, and matching amount, then create or link the entry and update settlement history. Return refreshed balances, status, and Safe to Spend for affected accounts.

Enforce a unique request key per user for each submission. A retry with the same data returns the recorded result. Reject a reused key with different data. Enforce one active settlement per posted transaction and exactly one target per settlement. Concurrent requests cannot pay more than remains. Support many distinct partial settlements against one target. Initial loan disbursements cannot also be settlements. The app records payments without sending funds.

### Budgets, savings, and irregular expenses

- Set category and subcategory limits per month or configured cycle. Show posted spending net of refunds, remaining budget, and configurable alerts at 80% and 100%. Offer opt-in rollover of positive unused balances once at cycle close.
- For annual insurance, school fees, repairs, gifts, or travel, set a target and deadline. Show progress and the amount needed per remaining saving period. If the deadline has passed, show the remaining gap immediately.
- For goals, choose **Set aside in this account** or **Transfer to savings**. Record allocations and releases explicitly. Show the target, amount funded, date, and next action. Never count the full target as a commitment simply because it exists.

## Forms and dropdowns

Use searchable dropdowns for long lists and simple selectors for short lists. Support touch, keyboard navigation, visible labels, and screen readers. Search acronyms, full names, and common aliases. Show recent choices first, then alphabetical results. Preserve entered fields when adding a missing account, payee, category, or project inline. Allow **Other / Add custom** for user-defined names. Keep directions, types, and statuses constrained to supported values.

| Form | Choices and dependent fields |
|---|---|
| Add account | Cash, Bank, Mobile money, Digital wallet, Other deposit-taking institution, or Other. Filter providers by type using the Zambia directory below. Cash skips the provider field. For a bank offer Current, Savings, or Other. Ask for nickname and opening balance. |
| Expense or income | Choose a tracked account, then category and optional subcategory, payee or source, and date. Offer Groceries, Transport, Housing, Utilities, Airtime and data, Health, Education, Entertainment, and Fees for expenses. Offer Salary, Business, Freelance, Allowance, and Gift for income. |
| Transfer | Choose From and To from active accounts, exclude the source from To, and offer an optional fee and fee account. |
| Bill or subscription | Choose a type, category, biller, funding account, fixed or estimated amount, due date, repeat rule, and reminder. Filter billers by category. Offer a custom name for a landlord, school, or local business. |
| Schedule | Once, Weekly, Every two weeks, Monthly, Quarterly, Annually, or Custom. Remind me Off, On the day, 1, 3, or 7 days before, or Custom. |
| Loan | I owe or Owed to me, existing balance or new loan, saved person or institution or Add new, intended account, and due date. For a settlement select the actual account, full or partial amount, and new or existing transaction. |
| Budget or goal | Choose category, period, and rollover for a budget. Choose funding account, target date, and savings method for a goal. |
| Task | Project or No project, priority, due date, repeat, reminder, and optional parent task. Inside a project preselect that project. |

For example, **Add bill → Electricity → ZESCO → Airtel Money · Personal → Monthly** asks for the amount and first due date. The biller is the recipient. The funding account is the user's own tracked balance. A new provider name alone never creates a tracked account.

### Zambia provider directory

Seed the following choices for Zambia, reviewed **23 December 2026**. Store stable provider IDs, display names, type, aliases, status, source URL, and last review date. Refresh the list before release and quarterly. Preserve historical names and account IDs through renames and mergers. Custom entries are private. Do not collect banking credentials, PINs, or full account numbers.

**Commercial banks** — The [Bank of Zambia register](https://www.boz.zm/financial-stability/registered-financial-institutions) and its [4 March 2026 membership notice, page 57](https://www.boz.zm/sites/default/files/2026-06/Zambanker%20-%20March%202026.pdf#page=57) identify 15 commercial banks. Use the following display names and search terms.

| Bank | Additional search terms |
|---|---|
| AB Bank Zambia | AB Bank, ABB |
| Absa Bank Zambia | Absa |
| Access Bank Zambia | Access |
| Bank of China Zambia | BOC |
| Citibank Zambia | Citi |
| Ecobank Zambia | Ecobank |
| First Alliance Bank Zambia | FAB |
| First Capital Bank Zambia | FCB |
| First National Bank Zambia | FNB |
| Indo-Zambia Bank | Indo Zambia, IZB |
| Stanbic Bank Zambia | Stanbic |
| Standard Chartered Bank Zambia | Standard Chartered, StanChart, SCB |
| United Bank for Africa Zambia | UBA |
| Zambia Industrial Commercial Bank | ZICB |
| Zambia National Commercial Bank | Zanaco |

**Other deposit-taking institutions** — Keep the nine institutions from the same notice in a separate group. Offer Bayport Financial Services Zambia, FINCA Zambia, LOLC Finance Zambia, Madison Finance, Micro Finance Zambia, National Savings and Credit Bank (NATSAVE), Pulse Financial Services (EFC Zambia), VisionFund Zambia, and Zambia National Building Society (ZNBS). Include this group in global provider search so typing NATSAVE works from Add account.

**Mobile money** — Use the following network wallet labels. [GSMA's Zambia review](https://www.gsma.com/solutions-and-impact/connectivity-for-good/mobile-for-development/wp-content/uploads/2026/03/Affordability-Research.pdf#page=33) and [NATSAVE's mobile banking list](https://www.natsave.co.zm/mobile-banking/) identify the three main networks.

| Provider | Search terms and handling |
|---|---|
| [Airtel Money](https://www.airtel.co.zm/zm/personal/my-airtel-app) | Airtel, Airtel Mobile Commerce |
| [MTN MoMo](https://www.mtn.zm/momo/) | MTN, MTN Mobile Money, MoMo |
| [Zamtel Money](https://www.mots.gov.zm/?p=7890) | Zamtel, Zamtel Kwacha, Zamtel Mobile Money |

**Digital and bank wallets** — Offer the following additional searchable choices for users who hold a separate balance. A mobile banking app accessing an existing bank balance should open that existing account.

- [Bevura (Yafika)](https://yafika.net/products/), [Chipper Cash](https://support.chippercash.com/en/articles/11894893-zambia-add-cash-overview), [ChitChat](https://onchitchat.com/wallet-terms-and-conditions), [eTumba (AB Bank)](https://www.abbank.co.zm/wp-content/uploads/2025/07/2024-AB-Bank-Zambia-Annual-Report-comp.pdf#page=15), and [FNB eWallet](https://www.fnbzambia.co.zm/services/eWallet.html).
- [Lupiya Wallet](https://www.lupiya.com/payments), [Mukuru Wallet](https://www.mukuru.com/zm/services/mukuru-wallet/), [MyPay](https://mypay.solutions/about), [Mytalu](https://www.mytalu.io/), and [Sampay](https://www.payments.samafricaonline.com/).
- [SPENN](https://www.spenn.com/faq/), [VitPay](https://www.vitpayzambia.com/wallet-faq), and [Zampost Money](https://zampost.com.zm/zampost_wallet.html).

The wallet list covers identifiable consumer products and may change. Cross-check the [Bank of Zambia payment systems directory](https://www.boz.zm/payment-systems/designated-payment-system-institutions) and each provider before promoting new options. Payment processors and agent networks qualify only if the user can keep a distinct balance. Always allow a custom wallet.

### Zambia biller presets

Changing the category filters the biller dropdown. Remember previously used billers, show **Add custom biller** in each group, and allow manual amounts for prepaid services. These presets follow [local bill payment examples](https://bevura.app/features/bill-payments) and the [Ministry of Water Development and Sanitation utility list](https://www.mwds.gov.zm/?page_id=3243).

| Category | Suggested billers |
|---|---|
| Electricity | ZESCO |
| Water | Chambeshi, Eastern, Kafubu, Luapula, Lukanga, Lusaka (LWSC), Mulonga, Nkana, North-Western, Southern, Western |
| Airtime and data | Airtel, MTN, Zamtel |
| Internet | [Liquid Home](https://zm.liquidhome.tech/terms-and-conditions-gpon), [Paratus](https://paratus.africa/zambia/personal/), [Zamtel Fibre](https://www.zamtel.zm/fibre) |
| TV and streaming | DStv, GOtv, TopStar, Netflix, Spotify |
| Government | ZRA, NAPSA |
| Rent, school fees, insurance, and other | Choose a saved landlord, school, insurer, or other payee, or add one inline. |

## Tasks and projects

**A task project is a named list of tasks.** Require only a title. Allow an optional description and deadline. Show active, completed, and archived projects. Project cards show task counts and checklist progress.

1. Create a project, open it, and add several tasks in place. Offer **Add existing tasks** to move selected tasks from Inbox or another project with a preview. A task has an optional `project_id` and belongs to at most one project owned by the same user.
2. Use one task record across the project, Inbox, Today, Upcoming, Calendar, and search. Completing, renaming, rescheduling, or moving it updates every view. Removing a task from a project returns it to Inbox with its date and completion history intact.
3. Support priorities, subtasks, optional due dates, reminders, and repeating tasks. Keep subtasks with their parent when moving it. Count top-level tasks once for progress. Show **No tasks yet** on an empty list. Track recurring completions by occurrence and avoid duplicate tasks on retries.
4. Archive a project to hide it from active lists and new assignments. Preserve its tasks and remind the user about unfinished dated work. Restoring brings the list back. Deleting a project after confirmation unassigns its tasks without deleting them.
5. Keep task projects and standalone tasks independent of Money. Completing a task titled “Pay rent” checks off that task. Record the payment in Money to settle the bill.
6. A savings project has a shopping list with an estimated price for each item. Mark a purchase by recording an expense or linking an existing expense. A posted purchase draws down existing reserves for that project in the paying account. Undo reverses a checklist-created expense or unlinks an existing expense. Deleting a savings project releases its reserves and preserves posted transactions.

### Reviews and events

Set up to three daily priorities. In Weekly Review, compare spending with budgets and separately review unfinished work, explicitly reschedule tasks, and select up to three priorities for next week. In Monthly Review, summarize category trends, savings progress, completed tasks, and unfinished work. Keep calendar appointments separate from tasks and allow start and end times without a completion checkbox.

## Reports

DRF validates the date range and timezone, scopes the query to the signed-in user, and returns labeled series and totals. Reports shows current-month cash flow alongside budget, upcoming payment, and savings summaries. Settings contains the date-range views for Cash flow, Budgets, Upcoming, Savings, Tasks, and Review, plus all export and download actions.

| Report | Measure |
|---|---|
| Budget vs. actual | Limits, rollover, net posted spending, and remaining funds by category. |
| Cash flow | Earned income, expenses, refunds, loan cash movements, and net change. Reconcile adjustments separately. Exclude internal transfers across all owned accounts. |
| Upcoming and forecast | Unpaid bills, renewals, loan payments, and expected receipts grouped by date. |
| Savings | Actual funding, target, and progress by goal. |
| Task review | Completed, open, overdue, and carried-forward work, optionally filtered by project. |

## Quality of life

- **Fast entry** — One Add menu for Expense, Income, Transfer, Bill, Loan, Task, Project, and Event. Prefill the current account or project in the appropriate form, allow **Save and add another**, and keep drafts after validation errors. Provide undo where safe through the same reversal or restore actions used elsewhere.
- **Find anything** — Search across transactions, payees, tasks, and projects. Group results by type. Keep individual filters and recent choices private to the user.
- **Personal preferences** — Use a black-and-white palette with light, dark, and system settings. Use distinct colors to identify cash flow categories. Keep configurable week start, financial cycle, timezone, reminder defaults, and a single tap to hide financial amounts.
- **Accessible mobile layout** — Support small screens, large touch targets, keyboard focus, screen readers, and clear status text independent of color. Include loading, empty, retry, and offline states.
- **Installable PWA** — Offer installation and cache public assets only. When offline, explain that live balances are unavailable and disable writes. Revalidate the session and reload calculations on reconnect.
- **Receipts** — Attach private receipts to transactions with file type, size, and ownership checks. Download receipts in Settings.
- **Portability and privacy** — Export transactions to CSV and all personal data to a structured archive. For CSV import, preview field mapping, dates, account, signs, duplicate candidates, and invalid rows before confirmation. Offer reversal of an import batch. Require reauthentication and a clear confirmation for permanent user deletion. Explain backup retention.

## Authentication and authorization

### One Django session per device

1. Define `accounts.User` with a random UUID and set `AUTH_USER_MODEL` before the first migration. Require unique, consistently normalized usernames and email addresses. Use `ACCOUNT_LOGIN_METHODS = {"username", "email"}` and mandatory email verification. Collect username, email, and password on signup. Configure verified email links and password reset links to open the correct Next.js screens.
2. Pin Django, DRF, and Allauth. Enable Allauth Headless in browser mode with `HEADLESS_ONLY = True` and `HEADLESS_CLIENTS = ("browser",)`. The browser calls the same-origin `/_allauth/browser/v1/` endpoints. Implement the enabled flows against the installed OpenAPI schema. Keep verification, MFA, and reauthentication state in Django.
3. Store sessions in PostgreSQL using Django's database session backend. Set a host-only `HttpOnly`, `Secure`, `SameSite=Lax` session cookie in production. Rotate the session key at login. Use DRF `SessionAuthentication` and require an authenticated, verified user with completed MFA when enrolled. Next.js stores no authentication tokens and needs no database role.
4. Provide a same-origin CSRF bootstrap endpoint that calls Django's `get_token(request)`. Send the returned masked token as `X-CSRFToken` on unsafe requests, including login and logout. Refresh it after login rotates the CSRF secret. Keep CSRF middleware enabled and test authentication endpoints separately from authenticated DRF mutations.
5. Support signup, sign-in, email verification and resend, password reset and change, email management, current session, sign-out, and recent reauthentication. Enable authenticator-app MFA, recovery codes, and Allauth user sessions for listing and revoking devices. Require fresh authentication for sensitive changes.
6. Sign-out invalidates the current Django session. Device revocation invalidates that session. On password reset or change explicitly end every session, including the current one. Clear private query data on logout, expiry, revocation, and user change. A stale tab must recheck its session before showing private data on resume.

Defer social sign-in, phone verification, login codes, trusted browsers, passkeys, and additional client authentication strategies until needed.

References include [Allauth configuration](https://docs.allauth.org/en/latest/headless/configuration.html), [account settings](https://docs.allauth.org/en/latest/account/configuration.html), [MFA](https://docs.allauth.org/en/latest/mfa/configuration.html), [user sessions](https://docs.allauth.org/en/latest/usersessions/installation.html), [Django CSRF](https://docs.djangoproject.com/en/5.2/howto/csrf/), and [DRF session authentication](https://www.django-rest-framework.org/api-guide/authentication/#sessionauthentication).

### Ownership and production controls

- Derive ownership from `request.user` on the server. Authenticate private endpoints by default. Scope lists, detail views, mutations, dropdowns, search, exports, attachments, reports, and all related IDs to the owner. Return `404` for inaccessible private records. Allow read-only access to shared provider presets. Never accept a user-supplied owner.
- Use Argon2id, Django password validators, generic authentication errors, account enumeration protections, and shared rate limits for sign-in, signup, verification, MFA, and password reset. Configure a shared cache and trust forwarded client addresses only from the deployment proxy.
- Enforce HTTPS, HSTS, allowed hosts, same-origin requests, and allowlisted redirects. Mark private HTML and API responses `Cache-Control: private, no-store`. Never cache private responses in a service worker. Protect uploaded files with the same user checks as the parent record.
- Use deployment secret storage and a least-privilege database role. Exclude financial details, credentials, session cookies, and recovery codes from logs. Log minimal security events, patch dependencies, run `manage.py check --deploy`, back up PostgreSQL and private files, and rehearse a restore before release.

See [DRF permissions](https://www.django-rest-framework.org/api-guide/permissions/), [Allauth rate limits](https://docs.allauth.org/en/latest/account/rate_limits.html), and the [Django deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/).

## Data relationships

Every private record belongs to one user. The diagram shows the core relationships. Shared provider presets are read-only. A settlement applies to either one loan or one scheduled occurrence. Preserve history when reversing an entry.

```mermaid
erDiagram
    Provider o|--o{ Account : identifies
    Account ||--o{ Entry : records
    Account o|--o{ Schedule : funds
    Schedule ||--o{ Occurrence : generates
    Account ||--o{ Loan : designates
    Entry ||--o{ Settlement : applies
    Occurrence o|--o{ Settlement : receives
    Loan o|--o{ Settlement : receives
    Account ||--o{ Allocation : holds
    SavingsGoal ||--o{ Allocation : tracks
    Category o|--o{ Entry : classifies
    Category ||--o{ Budget : limits
    Project o|--o{ Task : groups
    Task ||--o{ TaskOccurrence : schedules
```

Use positive amounts with explicit directions. Pair transfer entries with a shared transfer ID. Store the original due date separately from a rescheduled date. Use database constraints for unique occurrences, one active settlement per entry, exactly one settlement target, and unique request keys per user. Keep financial references out of the project and task schemas.

## API contract

Use `/api/v1/` as the base for the examples below. Expose a generated OpenAPI schema and test the UI against it. Use UUIDs, local ISO dates for due dates, timezone-aware timestamps for events, and decimal strings for amounts. Paginate lists and return field-level validation errors. Use the pinned [Allauth OpenAPI specification](https://docs.allauth.org/en/latest/headless/openapi-specification/) for authentication.

| Method and path | Contract |
|---|---|
| `GET csrf/` | Issue a CSRF token for the browser before sign-in. No private data. |
| `GET, PATCH me/` | Read or update the signed-in user's profile and preferences. |
| `GET money/providers/?type=bank&q=fnb` | Return matching provider presets and the user's custom names, with status and aliases. |
| `GET, POST money/accounts/` | List accounts or create one with type, optional provider, nickname, and opening balance. |
| `GET, POST money/transactions/` | Filter posted history or record a transaction. Use dedicated transfer and reversal actions for linked entries. |
| `GET money/safe-to-spend/?account_id=…` | Return local date, cycle bounds, days left, balance, commitments, reserves, available funds, daily amount, shortfall, warnings, and itemized deductions. |
| `GET, POST money/schedules/` and `GET money/occurrences/` | Manage scheduled items and list due occurrences for a date range, including unpaid arrears when requested. |
| `GET, POST money/loans/` and `GET money/loans/{id}/` | List or create loans and inspect principal, opening debt, remainder, status, and repayment history. |
| `POST money/settlements/` | Require an `Idempotency-Key`, a single loan or occurrence ID, and either an existing transaction ID or new payment details. Return the settlement, updated remainder, and affected account summaries. |
| `GET, POST projects/` and `GET projects/{id}/` | Create and view task lists with title, description, deadline, status, and progress. |
| `GET, POST tasks/` and `PATCH tasks/{id}/` | Filter by project, create a task, or update fields. Set `project_id` to a project UUID to assign or `null` to return to Inbox. |
| `GET reports/{report}/?from=…&to=…` | Return a validated date range, totals, and chart series. |

Invalidate affected account, Safe to Spend, schedule, loan, calendar, and report views after financial changes. Task and project edits refresh only planning views and their sections of Today and Calendar.

## Build order

| Release | Deliverable |
|---|---|
| 1. Daily essentials | Same-origin sign-in, verification, MFA, session management, Zambia presets, manual entries and transfers, bills, subscriptions, loans, Safe to Spend, simple budgets, Today, Inbox, project task lists, quick add, privacy mode, and CSV export. |
| 2. Planning ahead | Recurring income, forecasts, calendar, recurring tasks, savings allocations, irregular expenses, reconciliation, budget alerts, rollover, and custom payday cycles. |
| 3. Reviews and productivity | Subtasks, priorities, events, weekly and monthly reviews, global search, Budget vs. Actual, and Cash Flow. |
| 4. Additional tools | Further reports, CSV import, private receipt attachments, installable PWA, and optional outbound reminders. |

Apply accessibility, account isolation, error handling, tested backups, and automated tests in every release. Include each financial feature in the shared calculation as it ships. Use calendar months and zero protected savings until custom cycles and reserves are available.

## Acceptance checks

| Scenario | Expected result |
|---|---|
| Safe to Spend | Reproduce every row of the K2,500 example. Reverse the K300 settlement and verify the loan reopens without a second deduction. |
| Shortfall and rounding | K200 with K350 due shows K0/day and a K150 shortfall. K100 available over three days shows K33.33/day. On the last day the full available amount is shown. |
| Account scope | Pay a K100 commitment assigned to A from B. A releases K100, B decreases by K100 plus any fee, and only one payment appears. A future salary or incoming loan repayment adds nothing until received. |
| Time boundaries | Verify local midnight, month end, leap day, a payday on the 31st, and a tab left open overnight. Arrears persist, next-cycle obligations wait, and rescheduling a recurring item generates no duplicate. |
| Loans | Test both directions, an existing opening debt, full and partial payments, overdue status, a linked existing transaction, rejected overpayment, and reversal. Verify principal never inflates earnings or category spending. |
| Duplicate submissions | Retry a payment and submit two simultaneous final payments against PostgreSQL. Only one posts. Reusing an entry for another settlement fails. Distinct valid partial settlements still work. |
| Accounts and dropdowns | Confirm 15 commercial banks, the separate nine-institution group, mobile money aliases, and custom options. Search FNB, Zanaco, NATSAVE, MoMo, and Zamtel Kwacha. Add two wallets at the same provider. Cash skips the provider field. |
| Transfers and savings | Transfer K500 with a K5 fee. Combined balances fall by K5. Reserve K200 and then transfer the same K200 into savings. The source's available funds drop only once. |
| Project isolation | Create a project, assign and move tasks, complete “Pay rent”, archive and restore, then delete the project. Tasks survive deletion. Financial records, money reports, and Safe to Spend remain identical throughout. Reject financial fields on planning endpoints and project IDs on financial endpoints. |
| Authentication | Test both sign-in identifiers, verification, recovery, MFA, CSRF failures, sign-out, device revocation, and invalidation of all sessions after password changes or resets. |
| Two-user privacy | Use two accounts to test guessed IDs, linked entries, task assignment, custom options, search, reports, files, exports, cached views, and browser back after logout. No cross-user data is visible or mutable. |
| Daily use and recovery | Test small-screen and keyboard entry, privacy mode, a failed save, import preview and undo, offline behavior, reconciliation, report totals against underlying entries, and restoring a backup in isolation. |
