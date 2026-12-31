# Daybook mobile design

Use the phone as the primary frame. Give larger screens the same centered, single-column experience. The reference is the current Home layout with a white background, white surfaces, rounded corners, light Google Sans type and dark floating dock.

## Navigation

Keep three stable dock destinations in this order.

| Destination | Purpose |
| --- | --- |
| Analytics | Current month, interactive expense and income breakdown, transaction history, budget performance and detailed reviews. Open an entry for its history, receipt and correction tools. |
| Home | Keep the balance and daily allowance, Income, Expense, Transfer, More, savings, unpaid bills, upcoming payments, credit and tasks. Add a small calendar button opening a chronological agenda. |
| Settings | Grouped management menu for accounts, bills and subscriptions, loans, savings, tasks and projects, profile, security and data. Include closed accounts, account-specific history, forecasts, funding and payments. Keep imports, receipts and downloads here. |

Quick actions open bottom sheets. Keep Income, Expense and Transfer directly on Home. More is a plain list with Bill or subscription, Loan, Savings goal, Budget, Account and Project. The calendar button sits in the top right of the balance card, leaving the account name centered.

## Screen map

| Route | Behavior |
| --- | --- |
| `/reports` | Show the current month’s interactive expense, income and cash flow chart, plan totals and latest entries. |
| `/reports/transactions` | Group by date and filter by account, type, category, status and month. Open individual records with `?focus=`. |
| `/reports/budgets` | Compare actual spending with the selected month’s budgets and link to editing. |
| `/reports/details` | Choose a report and time range or a weekly or monthly review. |
| `/calendar` | Show the month’s agenda in date order. Selecting a day narrows the list. Include tasks, events, projects, scheduled payments and loans. |
| `/settings/accounts` | Separate active and closed accounts. Show the forecast for active accounts. Open filtered Analytics history with `?account=` for either group. |
| `/settings/bills` | Include arrears and the next 35 days by default. Offer a specific month and a separate schedule editor. |
| `/settings/loans` | Separate totals for money owed in each direction. Link payment history to individual ledger entries. |
| `/settings/goals` | Create, edit and fund goals. Keep savings projects with priced checklists separate from ordinary work projects. |
| `/settings/budgets` | Open from Analytics → Budgets to change limits, periods, rollover, alerts and categories. |
| `/tasks` | Open a dedicated screen from Settings or Home. Use its own navigation for tasks, projects and savings projects. Back returns to the screen that opened it. Keep the three dock destinations available with none selected. |

Center page titles between equal spaces for navigation and actions. Keep the white page background. In Settings, center the heading above each rounded card. Use one card per section, with a monochrome symbol directly beside each label, inset dividers and disclosure chevrons. Keep profile details in Preferences and sign out in a separate row. Retain service logos and category artwork in the individual record lists.

At default text scale, use 17 px page titles, 15 px card titles, 12 px menu labels and 11 px section headings and segmented tabs. Keep Settings rows at least 48 px high and tab targets at least 44 px high. See Apple's guidance on [icons](https://developer.apple.com/design/human-interface-guidelines/icons), [lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables) and [typography](https://developer.apple.com/design/human-interface-guidelines/typography).

Keep budget management, transaction history, detailed reports and API tools out of the Settings menu. Only the Profile & display and Password cards omit the top-right symbols. Preserve the icons on the Settings menu rows and other screens.

Use transparent buttons with visible labels, existing icons, generous tap areas and keyboard focus. Mark active choices with an underline. Spread the bill views and calendar filters across the full row in equal columns. The savings goal uses 40 bars, each 3 px wide and 30 px high. Use pulsing skeletons for loading, with static placeholders when reduced motion is enabled.

Resolve older Money links to the new sections. A second tap on the selected dock destination returns to its root.

## Forms and bottom sheets

- Size every sheet to its visible contents, including More and confirmation dialogs. Let the sheet grow or shrink when a selection changes the fields. Scroll long forms vertically within the available screen height and keep the header and × visible.
- Income includes amount, account, date and source. Expenses include a category and an optional “Paid to” field. Keep From and To the same width for transfers, and show the fee, date or optional destination account when applicable.
- Show the numeric keypad, entry fields and Save together. Use unboxed digits, a decimal point and backspace. Use compact numeric inputs for secondary amounts.
- While saving, show a skeleton. Only confirm after the API succeeds. Draw a checkmark over green with light confetti for income, red for expenses and charcoal for transfers. Respect reduced motion. On error, restore the populated form.
- Use equal-width text options for short sets of choices. Arrange four providers in two balanced rows of two. Use small switches for on/off settings. Keep account pickers compact. Limit dropdowns to five visible options with vertical scrolling, a Close button, outside-tap dismissal and Escape support.
- Keep optional fields accessible. Group reminders and end dates together, and keep the choice of provider and custom account names available.

## Interaction and appearance

- Blur the background behind each open bottom sheet or modal by 8 px. Keep the active sheet sharp and the backdrop free of dark tint.
- Give each detail page a clear title and a path back to its parent. Use grouped rows, concise labels, aligned amounts, subtle separators and disclosure chevrons for navigation. Keep destructive actions inside the relevant detail view with confirmation.
- Keep touch targets at least 44 CSS pixels high. Support keyboard focus, safe areas, reduced motion, readable contrast, long names, large amounts, privacy masking and white page backgrounds regardless of device theme.
- Keep every overdue and partially paid bill visible until cleared. Group due dates and show paid status where the balance has been cleared. Use the same payment flow wherever a scheduled item appears.
- Use recognisable service logos for known merchants, including ChatGPT, Netflix, cloud storage and ZESCO. Use related custom 3D product illustrations for other categories and savings. Keep transparent artwork free of decorative frames except for the selected goal in the picker. Preserve existing saved choices.
- Keep amount calculations and records backed by the API. Use the user's currency and local date. Give empty, loading and error states distinct treatments.

## Artwork

Use the shared `frontend/components/icons.tsx` for monochrome interface symbols, including the dock, quick actions, forms, calendar and Settings. This web app uses a local subset of [Framework7 Icons](https://github.com/framework7io/framework7-icons) with its [MIT license](frontend/public/framework7-LICENSE.txt). Keep icon backgrounds transparent and use the surrounding text color.

Use the shared `MoneyIcon` component for merchant and category matching. Match known service names first, then use the most specific local illustration available and fall back to a receipt. See the [service sources](frontend/public/services/SOURCES.md). The 25 transparent 3D illustrations live under `frontend/public/art` and `frontend/public/goal-icons`. Keep the original goal identifiers so saved selections work without a database migration.

## Apple design references

Use the [Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines), especially [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables), [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets), [Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls), [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons), [Charts](https://developer.apple.com/design/human-interface-guidelines/charts) and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility).
