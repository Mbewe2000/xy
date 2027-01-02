# Daybook mobile design

Use the phone as the primary frame. Give larger screens the same centered, single-column experience. The reference is the current Home layout with a soft wash of color behind white surfaces, rounded corners, light Google Sans type and a floating glass dock.

## Appearance

Settings → Preferences offers Normal and Glass. The choice saves immediately to the signed-in profile. Both themes use a transparent glass dock with dark icons and a sliding selection marker. Normal retains the white surfaces and is the default for existing profiles. Glass uses a pale fixed background, refraction and soft shadows without decorative rings. In Glass mode keep dialogs, dropdowns, cards and controls clear, including sheet headers and actions. Blur the page behind an open sheet. Share the surface across form fields and list rows, preserve chart and status colors, and reuse lens maps as sheets reopen. Use translucent CSS surfaces without SVG refraction outside Chromium and keep solid surfaces for users who request reduced transparency or increased contrast.

Load each tab on first visit and preserve its state when leaving. Animate sheets and panels as a unit. Keep the balance card on its current frame under a sheet and only shuffle amounts that are loading or have changed. Use live glass refraction for the dock and dropdowns, soft transparent lighting on lists, and one blur behind each open sheet. The wave rises in 245 ms, then reveals the receipt with a synchronized 305 ms sweep as soon as the save succeeds. If the request takes longer, wait at the crest. Keep presses immediate and tab motion short so the next action can start without waiting for a transition.

The Home balance is the posted balance of the active account. Default to the account in Today unless the user has picked Show on Home in Settings → Accounts or recorded an entry from a different account. Remember only the account ID per user on this device. Income, expenses and transfers start from that account. Display a daily allowance only when its account and balance agree with the ledger. Preserve the theme on reload without a Daybook splash. Shuffle the digits while fetching and settling the new balance, respecting privacy and reduced motion.

Tap the balance card or open Settings → Preferences → Card background. Preview the real account and masked amounts when privacy is on. Keep the name centered, the calendar at top right and the daily allowance independently tappable. In the [card style reference](https://www.pinterest.com/pin/625155992074359758/), a live preview sits above six circular swatches. Follow that order with Jade, Liquid chrome, Ember, Blue tide, Rose silk and Violet plasma. Save the selected design to the profile independently of Normal or Glass. Closing the picker discards the preview.

Carry the chosen colors through every signed-in screen. Keep the reflection soft against white in Normal and use stronger layered gradients behind the clear surfaces in Glass. Use stills for the swatches, reduced motion and devices without WebGL. Pause motion when the card leaves the screen.

## Navigation

Keep three stable dock destinations in this order.

| Destination | Purpose |
| --- | --- |
| Analytics | Current and previous months, interactive expense and income breakdown, transaction history, budget performance and detailed reviews. Open an entry for its history, receipt and correction tools. |
| Home | Keep the balance and daily allowance, Income, Expense, Transfer, More, savings, unpaid bills, upcoming payments, credit and tasks. Add a small calendar button opening a chronological agenda. |
| Settings | Grouped management menu for accounts, bills and subscriptions, loans, savings, tasks and projects, profile, security and data. Include closed accounts, account-specific history, forecasts, funding and payments. Keep imports, receipts and downloads here. |

Render Income, Expense, Transfer and More from `frontend/components/quick-actions.tsx` in one evenly spaced row. Center each monochrome icon in a 48 px soft gray circle with its label underneath. The whole button opens a bottom sheet. More is a plain list with Bill or subscription, Loan, Savings goal, Budget, Account and Project. The calendar button sits in the top right of the balance card, leaving the account name centered.

Tapping the daily amount opens the same Safe to spend breakdown used in account details. Lead with today's allowance and a short explanation. Use Django's amounts and cycle dates. Separate overdue payments, payments due from today through cycle end and savings into expandable rows. Show any shortfall in red, and keep spending already included in the balance outside the calculation.

## Screen map

| Route | Behavior |
| --- | --- |
| `/reports` | Use chevrons beside the month to browse past months. The current month shows activity through today and live plan totals. Earlier months show the full month’s chart, income, expenses, net cash flow and latest entries. Carry the selected month into transactions, budgets and detailed reports with `?month=YYYY-MM`. |
| `/reports/transactions` | Group by date and filter by account, type, category, status and month. Open individual records with `?focus=`. |
| `/reports/budgets` | Compare monthly spending with budgets. Create budgets, edit limits, periods, rollover and alerts, and manage categories on this page. |
| `/reports/details` | Offer 1D, 30D, 3M, 6M, 1Y and Custom. Start at 30D or preserve a selected past month as Custom. Count forward for Upcoming and backward for other date ranges. Keep Review weekly or monthly. |
| `/calendar` | Show the month’s agenda in date order. Selecting a day narrows the list. Include tasks, events, projects, scheduled payments and loans. |
| `/settings/accounts` | Separate active and closed accounts. Show the forecast for active accounts. Open filtered Analytics history with `?account=` for either group. |
| `/settings/bills` | Include arrears and the next 35 days by default. Offer a specific month and a separate schedule editor. |
| `/settings/loans` | Separate totals for money owed in each direction. Place Loan balances and History above the list. |
| `/settings/loans/history` | Show only loan transactions. Open individual entries in place and return to Loans. |
| `/settings/goals` | Create, edit and fund goals. Keep savings projects with priced checklists separate from ordinary work projects. |
| `/tasks` | Open a dedicated screen from Settings or Home. Use its own navigation for tasks, projects and savings projects. Back returns to the screen that opened it. Keep the three dock destinations available with none selected. |

Center page titles between equal spaces for navigation and actions. Keep the white page background. In Settings, center the heading above each rounded card. Use one card per section, with a monochrome symbol directly beside each label, inset dividers and disclosure chevrons. Keep profile details in Preferences and sign out in a separate row. Retain service logos and category artwork in the individual record lists.

At default text scale, use 17 px page titles, 15 px card titles, 12 px menu labels and 11 px section headings and segmented tabs. Keep Settings rows at least 48 px high and tab targets at least 44 px high. See Apple's guidance on [icons](https://developer.apple.com/design/human-interface-guidelines/icons), [lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables) and [typography](https://developer.apple.com/design/human-interface-guidelines/typography).

Keep budget management, transaction history, detailed reports and API tools out of the Settings menu. Only the Profile & display and Password cards omit the top-right symbols. Preserve the icons on the Settings menu rows and other screens.

Use transparent buttons with visible labels, existing icons, generous tap areas and keyboard focus. Mark active choices with an underline. Spread the bill views and calendar filters across the full row in equal columns. The savings goal uses 40 bars, each 3 px wide and 30 px high. Use pulsing skeletons for loading, with static placeholders when reduced motion is enabled.

The Settings dock button always opens the Settings menu. Home opens the dashboard. Analytics resumes the last report and a second tap opens the overview. Older budget addresses under Settings lead to `/reports/budgets`. Resolve older Money links to their corresponding sections.

## Forms and bottom sheets

- Size every sheet to its visible contents, including More and confirmation dialogs. Let the sheet grow or shrink when a selection changes the fields. Scroll long forms vertically within the available screen height and keep the header and × visible.
- Income includes amount, account, date and source. Expenses include a category and an optional “Paid to” field. Keep From and To the same width for transfers, and show the fee, date or optional destination account when applicable.
- Show the numeric keypad, entry fields and Save together. Use unboxed digits, a decimal point and backspace. Use compact numeric inputs for secondary amounts.
- Only confirm after the API succeeds. In Normal, show a skeleton while saving and draw a checkmark over green with light confetti for income, red for expenses and charcoal for transfers. Respect reduced motion. On error, restore the populated form.
- In Glass, start the [distortion wave](https://www.pinterest.com/pin/1061723680930334877/) on submission while the request runs. Keep the open sheet, its contents and scroll position in place. Sweep up from Save and wait at the top until the server confirms the write. Reveal the receipt behind the descending wave, replacing the form entirely. Center a check and **Complete** above the amount and the submitted details, including the named account, source or destination when applicable. Keep amounts masked in privacy mode. Keep the same sheet height until the user dismisses the receipt with the X, backdrop or Escape. For inline tasks and payments, sweep across the row. In Bills and subscriptions, omit row dividers and give both ends of the wave breathing room. Holding to pay sweeps from left to right. Bounce back from the right edge only after the server accepts the payment. Releasing early cancels the hold. On failure remove the effect and preserve the populated form. Use the balance card palette for the glow, sheet tint, control accents and check, regardless of transaction type. In Glass, give hovered controls and active menu options a subtle edge glow in the card color without underlining their labels. Keep the card picker's compact confirmation. Respect reduced motion.
- Use equal-width text options for short sets of choices. Arrange four providers in two balanced rows of two. Use small switches for on/off settings. Keep account pickers compact. Give dropdown labels and chevrons 12 px of horizontal padding. Limit dropdowns to five visible options with vertical scrolling, an × with an accessible label, outside-tap dismissal and Escape support.
- Show keyboard focus with a subtle fill change. In bottom sheets, use spacing between rows and actions, with no horizontal separators. Highlight selected options with a tinted fill.
- Keep optional fields accessible. Group reminders and end dates together, and keep the choice of provider and custom account names available.

## Interaction and appearance

- Blur the background behind each open bottom sheet or modal by 8 px. Keep the active sheet sharp and the backdrop free of dark tint.
- Give each detail page a clear title and a path back to its parent. Use grouped rows, concise labels, aligned amounts, subtle separators and disclosure chevrons for navigation. Keep destructive actions inside the relevant detail view with confirmation.
- Keep touch targets at least 44 CSS pixels high. Support keyboard focus, safe areas, reduced motion, readable contrast, long names, large amounts, privacy masking and the chosen card palette regardless of the device theme. Keep the financial status colors for debits, credits and payment dots.
- Keep overdue bills visible until cleared. Fit the name, date, account and amount beside the logo in two compact lines. Use a small dot beside the amount with an accessible status label. Green means paid, red overdue, amber due today, blue upcoming and gray inactive. Paid bills show the original amount and the most recent payment account. Only schedule rows have a chevron.
- In Home, Bills and Loans, tap to enter a payment, link an existing transaction or select an account. Holding for 900 ms records the outstanding amount against the assigned active account. Moving or scrolling cancels the hold. A successful server response triggers the animation and vibration where supported. This records a transaction in Daybook and never instructs a bank to transfer funds.
- Use green for incoming transactions, red for outgoing transactions and neutral text for reversals. The Analytics chart shows five category rows initially, with a control to reveal all rows.
- Show progress on the project cards and savings goals. Keep project statuses visible as four evenly spaced choices. Swipe a task left to reveal completion and deletion. The ellipsis opens the full editor. Confirm deletion and treat repeating tasks as individual occurrences when completing them.
- Use brief transitions for navigation, filters, charts, lists, field changes and save feedback. Respect reduced motion.
- Use recognisable service logos for known merchants, including ChatGPT, Netflix, cloud storage and ZESCO. Use related custom 3D product illustrations for other categories and savings. Keep transparent artwork free of decorative frames except for the selected goal in the picker. Preserve existing saved choices.
- Keep amount calculations and records backed by the API. Use the user's currency and local date. Give empty, loading and error states distinct treatments.

## Artwork

Use the shared `frontend/components/icons.tsx` for monochrome interface symbols, including the dock, quick actions, forms, calendar and Settings. This web app uses a local subset of [Framework7 Icons](https://github.com/framework7io/framework7-icons) with its [MIT license](frontend/public/framework7-LICENSE.txt). Keep the symbols transparent and use the surrounding text color. Center standalone icons in circular containers of equal width and height in both themes. Keep provider and service logos unframed.

Use the shared `MoneyIcon` component for merchant and category matching. Match known service names first, then use the most specific local illustration available and fall back to a receipt. See the [service sources](frontend/public/services/SOURCES.md). The 25 transparent 3D illustrations live under `frontend/public/art` and `frontend/public/goal-icons`. Keep the original goal identifiers so saved selections work without a database migration.

## Apple design references

Use the [Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines), especially [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables), [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets), [Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls), [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons), [Charts](https://developer.apple.com/design/human-interface-guidelines/charts) and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility).
