# Shared Budget Canvas bug review

Reviewed December 29, 2026 · `main` at `584286ae93e22716ee1bad3819b079c5079a69da` · Bridge API `2.2.0`

**15 findings across the app and Sheets bridge.** Three are high priority, nine are medium and three are low. The examples below use synthetic households. They do not establish that any live workbook has these problems.

**Status as of December 29, 2026:** All 15 findings — high priority (H1–H3), medium priority (M1–M9), and low priority (L1–L3) — are complete in the code. All 78 local tests pass, including regression coverage for all high-, medium-, and low-priority findings, and the production build (`tsc -b && vite build`) passes. The deployment status of the separate Apps Script bridge has not been verified.

| High-priority finding | Original reproduced impact | Change |
| --- | --- | --- |
| Complete · H1 · Payee matching | A single $60 expense produced $120 in reimbursements. | Checks the complete label against every recipient before saving. |
| Complete · H2 · Home insurance | Removing a name from one label changed a transfer by $50 with a green balance check. | Requires exactly one correctly routed insurance link. |
| Complete · H3 · Empty amount cells | A save succeeded, then every subsequent read failed until the cell format was repaired. | Skips empty destinations with incompatible formats. |

H1 and H2 were addressed together. The balance check sums opposite sides of the transfers the app already calculated. It can show zero even when a reimbursement is missing or counted twice. Regression tests assert each recipient and amount independently.

## High priority

### H1 · Selecting one payee can create two reimbursements — Complete

**Status.** The editor and bridge reject labels that match multiple recipients, and the app checks snapshots from older bridges before displaying totals. Regression tests cover overlapping names, both name orders and existing ambiguous labels.

**Reproduce.** In the monthly-first fixture, use Chris, Morgan and Christine in that order. Update the corresponding tab names, references and reimbursement labels. In Morgan’s budget, edit Food to Internet, enter $60 and tap **Pay Christine**. Save, then open **Net Settlements**.

**Observed.** The editor sent one update for `Internet (Pay Christine)`. The row displayed **→ Chris**. Morgan owed Chris $60 and Christine another $60. The app checks the base name before adding the suffix, shows the first matching recipient, then sums the expense for every matching recipient. The workbook also uses independent substring matches.

**Fix and verify.** Validate the final label in both the editor and bridge. Reject ambiguous new matches and flag existing ones before presenting payable totals. If switching to exact payee tags, update the sheet formulas at the same time. Test both name orders, a single match and no payee.

[Editor](src/components/editors/EditBottomSheet.tsx#L127-L141) · [Calculator](src/engine/calculator.ts#L104-L106) · [Reimbursement totals](src/engine/calculator.ts#L144-L159) · [Bridge](apps-script/Code.gs#L1026-L1034) · [Workbook formulas](apps-script/Code.gs#L525-L530)

### H2 · The bridge accepts missing, duplicated or misdirected home insurance — Complete

**Status.** The bridge requires exactly one linked compact-tab insurance payment routed to the first person. Regression tests cover missing, literal, duplicated and misdirected payments and a premium change.

**Reproduce.** Start with `monthlyFixture()` and $1,200 annual home insurance. On the compact tab, change A5 from `Home Insurance (pay Alex)` to `Home Insurance` while keeping B5 linked to half the monthly premium. Read the budget and compare it with the original.

| Compact tab | Taylor owes Alex for insurance | Alex pays Taylor after netting | Taylor’s adjusted share |
| --- | ---: | ---: | ---: |
| Original | $50 | $190 | $780 |
| Payee removed or row cleared | $0 | $240 | $730 |
| Linked payment duplicated inside the formula ranges | $100 | $140 | $830 |

**Observed.** Every case in the table loaded, showed a zero settlement balance and accepted further saves. Changing A5 to `Home Insurance (pay Morgan)` sent the $50 obligation to Morgan in the transfer list. Replacing B5 with a literal $50 also passed validation. In that case, raising the annual premium to $1,440 left the reimbursement at $50 instead of $60.

**Fix and verify.** Extend the monthly-first link checks to require exactly one `homeInsuranceHalf` on the compact tab, matching only the first person. Test missing, literal, duplicated and misdirected rows. A valid $240 annual increase should raise the reimbursement and adjusted share by $10.

[Workbook contract](apps-script/APPS_SCRIPT_SETUP.md#L17-L19) · [Link recognition](apps-script/Code.gs#L138-L148) · [Snapshot checks](apps-script/Code.gs#L868-L883) · [Adjusted shares](src/engine/calculator.ts#L376-L384)

### H3 · A blank amount cell with an incompatible format can break future reads — Complete

**Status.** Incompatible blank amount slots are excluded from both capacity counts and write planning. Regression tests cover date, time, date-time and percentage formats, including rejection when no eligible slot remains.

**Reproduce.** In the older `fixture()`, delete the allowance tab’s row 2 expense, then use `book.formatAllowanceAmount('DATE')` on the now-empty B2. Read again and add a $15 Coffee expense in the Bills category.

**Observed.** The bridge selected row 2, wrote 15 and returned `ok: true` with `refreshRequired: true`. The next `readAll` returned `LAYOUT`. This also happened with `TIME`, `DATE_TIME` and `PERCENT`. Restoring the currency format made the budget readable again. The snapshot drops formatting information for empty cells. The write preserves the format, and the next read rejects a numeric amount in that format.

**Fix and verify.** Retain the number format when testing empty amount slots. Use the same eligibility rule when counting open slots and planning writes. With date, time or percentage formats, skip the bad slot or reject the whole batch before it writes. Confirm a subsequent read succeeds either way.

[Cell decoding](apps-script/Code.gs#L718-L750) · [Slot selection and write mask](apps-script/Code.gs#L1047-L1067) · [Readback fallback](apps-script/Code.gs#L901-L909)

## Medium priority

### M1 · A device key stays filled when changing deployments — Complete

**Status.** `SetupScreen` now clears the device key and resets visibility whenever the deployment URL changes, is forgotten, or is cancelled back to a different saved URL, and remounts the key input per deployment destination. Regression tests cover Forget, direct URL edits, and Cancel with a synthetic key.

On a returning visit, fill the key for the saved URL, choose **Change → Forget**, enter a different valid deployment URL and check the trust box. The old key remained filled and enabled. Submitting at that point would pair it with the new URL. The test stopped before submitting to the second destination.

Clear the key and reset its visibility whenever the destination changes or is forgotten. Test with a synthetic key and require fresh input or autofill for the new deployment.

[URL and key state](src/components/auth/SetupScreen.tsx#L8-L39) · [Change and Forget](src/components/auth/SetupScreen.tsx#L69-L118) · [Key input](src/components/auth/SetupScreen.tsx#L151-L163)

### M2 · Switching between weekly and monthly can change a saved amount — Complete

**Status.** `EditBottomSheet` now tracks an amount/unit anchor and restores the exact original (or last edited) value when toggling back to that unit. Regression tests cover Monthly → Weekly → Monthly and Weekly → Monthly → Weekly round trips, confirming a rename-only save emits only the name and row identity.

Open the $20 Phone expense in `monthlyFixture()`. Tap **Weekly** and then **Monthly**, rename it to Phone plan and save. The editor converted $20 to $4.62 and back to $20.02. The request included the new amount and the fixture stored $20.02.

Keep the original value and unit until the user edits the amount. A round trip with only a rename should produce an update containing only the name and row identity.

[Unit conversion](src/components/editors/EditBottomSheet.tsx#L325-L348) · [Amount update](src/components/editors/EditBottomSheet.tsx#L164-L177)

### M3 · Displayed net positions can disagree with payable transfers — Complete

**Status.** `computeBudget` now derives `settlements.positions` from integer-cent payable transfers in both layouts while preserving unrounded pairwise differences for monthly-first share `CEILING` formulas. Regression tests verify each displayed net position equals incoming minus outgoing transfers and sums to zero.

In the demo, add two $10 weekly expenses to Alex’s budget, one payable to Morgan and one to Taylor. Alex’s transfer amounts are $9.34 and $130.33, totaling $139.67. The net position displays **pays $139.68**. The three displayed positions sum to −$0.01 while the check shows $0.00.

Use the already calculated integer-cent positions for payable amounts in both layouts. Preserve unrounded differences for monthly-first share formulas. Assert each displayed net equals incoming transfers minus outgoing transfers.

[Rounding](src/engine/calculator.ts#L338-L351) · [Returned positions](src/engine/calculator.ts#L451-L461) · [Settlement display](src/components/canvas/MoneyFlowCanvas.tsx#L370-L389)

### M4 · Searching by payee drops a discount and inflates the result — Complete

**Status.** `SearchFilterModal` now includes `expense.payeeName` in text search filtering. Regression tests verify that filtering Alex’s Auto Insurance by the **Pay Taylor** chip, the `Taylor` text query, or both returns all three rows including the −$70 Multi-Car Discount totaling $240/month.

Open demo search and choose **Alex**, **Auto Insurance** and **Pay Taylor**. The three rows total $240/month. Type `Taylor` in the search box. Only two rows remain, totaling $310/month. The missing −$70 Multi-Car Discount shows Taylor as its payee, but its name omits Taylor.

Include `expense.payeeName` in the text search. Verify that the payee filter and the same payee text both include the discount.

[Search predicate](src/components/search/SearchFilterModal.tsx#L60-L84) · [Insurance payee](src/engine/calculator.ts#L165-L181)

### M5 · What-If can omit the warning about frozen formulas — Complete

**Status.** `WhatIfBar` now checks `amountReadOnly` across income, expenses, insurance, monthly subscriptions, yearly subscriptions, and yearly bills when showing the frozen-formula warning in the What-If status bar (note: What-If saving was removed in `479a1a0`). Regression tests cover every section plus the `monthlyFixture()` `=I2/100` subscription case.

In `monthlyFixture()`, set the Coffee subscription in B28 to `=I2/100` with an evaluated value of $30. Change the $3,000 salary to $3,200 in What-If. Coffee stays at $30 and the preview shows a $200 gain with no formula warning. At the new salary the formula yields $32, so the gain would be $198 with other inputs fixed.

Keeping custom formula results frozen is intentional. The warning checks only the main expense rows. Include read-only amounts in income, insurance, subscriptions and annual bills when deciding whether to show it. Verify the warning is visible before confirming a save.

[What-If warning](src/components/sandbox/WhatIfBar.tsx#L295-L307) · [Protected amounts](apps-script/Code.gs#L591-L604) · [Subscription totals](src/engine/calculator.ts#L76-L98)

### M6 · Different deletions can look identical in What-If review — Complete

**Status.** `buildSandboxDiff` deletion summaries now include amount, unit (`/mo`, `/wk`, or `/yr`), account, cleared charge date, and row number, and `EditBottomSheet` shows the specific charge date being cleared during live deletion confirmation (note: the What-If review/save modal was removed in `479a1a0`). Regression tests verify duplicate-named subscription deletions are clearly distinguishable.

In the monthly-first fixture, give subscriptions on rows 27 and 29 the same name, Streaming. Row 27 costs $12 on Tax and row 29 costs $9.99 on Savings. Create separate drafts deleting one or the other. Both show `Alex (Monthly Subscription): Delete "Streaming"`. The operations target different rows and can also clear different charge dates.

Show the amount, unit, account, date to be cleared and a row identifier where needed. Verify the two summaries are distinguishable before approval.

[Deletion summaries](src/engine/sandboxDiff.ts#L151-L159) · [Review list](src/components/sandbox/WhatIfBar.tsx#L377-L386) · [Cleared cells](apps-script/Code.gs#L1191-L1198)

### M7 · Insurance slots can retain the previous item’s charge date — Complete

**Status.** When the monthly-first insurance section defines a `Charge Date` header in column D, the bridge reads its display value, includes column D in open-slot checks, protects formula dates on delete, and clears literal dates on delete while leaving unrelated column D cells untouched when the header is absent. Regression tests cover all four cases.

On the monthly-first detailed tab, put `Charge Date` in D23 and `15th` in D24 next to Policy. The bridge omitted the date from the item. Delete Policy and add New Plan. The bridge reused row 24 and D24 still contained `15th`. Only A and B participate in insurance reads, slot checks and deletion.

When the insurance section defines a charge-date column, read its display value, protect formulas and clear the literal date on deletion. Include that column in the availability check. Leave unrelated D cells untouched when the header is absent.

[Date contract](apps-script/APPS_SCRIPT_SETUP.md#L15-L23) · [Reading insurance](apps-script/Code.gs#L629-L640) · [Open slots](apps-script/Code.gs#L669-L675) · [Deletion](apps-script/Code.gs#L1191-L1198)

### M8 · The allowance budget cannot edit a second income source — Complete

**Status.** `PersonBudgetView` now displays the `Income Sources` card for any non-compact layout (`detailed` or `allowance`) whenever multiple income rows exist. Regression tests verify Morgan’s two-row income display and confirm editing the second income row updates only its own row while leaving Salary unchanged.

Give Morgan two income rows, Salary at $1,100 and Side job at $125, and extend the income sum through both. The tab displays $1,225 and lists both names. Tapping the only income control opens Salary. The separate income list is restricted to the detailed budget, and Quick Levers also targets the first row.

Offer the source list for either income-bearing layout when multiple rows exist. Verify editing Side job sends its own row number and leaves Salary unchanged.

[Income card](src/views/PersonBudgetView.tsx#L234-L254) · [Source list](src/views/PersonBudgetView.tsx#L698-L721) · [Quick Levers](src/components/sandbox/WhatIfBar.tsx#L61-L65)

### M9 · A one-row insurance section fails in the older template — Complete

**Status.** `detectLinkedTarget_` in `apps-script/Code.gs` now normalizes the expected insurance `SUM` range with `canonicalFormula_`. Regression tests verify both `=SUM(C13:C13)` and `=SUM(C13)` succeed for a one-row insurance section in the named-range template.

In the named-range fixture, put the Insurance header in A12, its only policy in B13/C13 and keep Monthly Expenses in A14. Both `=SUM(C13:C13)` and `=SUM(C13)` in C16 returned `LAYOUT`. Moving the header back to A11 and summing C12:C13 worked with the same policy.

The formula normalizer reduces the actual single-cell range to `SUM(C13)`, but the insurance check constructs the expected range without normalizing it. Normalize both sides. Add both one-cell spellings to the existing single-cell sum tests.

[Insurance detection](apps-script/Code.gs#L149-L160) · [Layout gate](apps-script/Code.gs#L218-L230) · [Existing normalization test](tests/bridge.test.mjs#L338-L345)

## Low priority

### L1 · What-If offers more new categories than the sheet can store — Complete

**Status.** What-If saving to Google Sheets was removed in `479a1a0` (temporary What-If scenarios intentionally bypass sheet capacity limits and cannot trigger bridge `NO_SPACE` batch rejections). Live edits commit one change at a time and refresh `openSlots.categories` from the bridge snapshot; `EditBottomSheet` now exports `getCategoryOptions` with case-insensitive deduplication, restricts live choices to existing categories when `openSlots.categories === 0`, and falls back to an existing category when editing an uncategorized row. Regression tests cover live slot exhaustion, category reuse, and bridge `NO_SPACE` protection.

With one empty category slot and neither Food nor Debt present, assign Food to one expense and Debt to another in the same draft. Both options remained available. The bridge rejected the batch with `NO_SPACE` and wrote nothing. Count distinct new categories still in use against the original capacity. Verify that reusing Food is allowed and removing its last assignment frees the slot.

[Category choices](src/components/editors/EditBottomSheet.tsx#L256-L268) · [Draft categories](src/components/editors/EditBottomSheet.tsx#L178-L183) · [Slot allocation](apps-script/Code.gs#L1098-L1118)

### L2 · The editor disagrees with existing payee labels — Complete

**Status.** `EditBottomSheet` now initializes expense labels with `initExpenseLabelState` (using `monthlyPayee` for monthly-first workbooks when no `(Pay ...)` suffix is present) and validates saves with `resolveExpenseLabel`, allowing amount-only updates on unchanged labels with one unambiguous recipient while preserving original `(pay ...)` casing and keeping H1’s ambiguity checks for new, changed, or ambiguous labels. Regression tests cover `Phone for Taylor`, overlapping `Chris`/`Christine` names in both orders, non-monthly-first workbooks, and amount-only bridge updates.

Set Morgan’s monthly-first expense label to `Phone for Taylor`. The list shows **→ Taylor**, the editor selects **None**, and an amount-only change is blocked until the name is rewritten. For an unchanged label with one unambiguous match, show the existing recipient and allow an amount-only update. Keep H1’s ambiguity check for new or changed labels.

[Editor initialization](src/components/editors/EditBottomSheet.tsx#L67-L73) · [Save validation](src/components/editors/EditBottomSheet.tsx#L127-L141) · [List payee](src/engine/calculator.ts#L104-L106)

### L3 · The income chart understates overspending — Complete

**Status.** `CategoryCharts` now clamps only the donut ring geometry (`ringRatio` in `[0, 1]`) while formatting the actual spending ratio with `formatSpentLabel` (showing `150%` for Morgan at $2,000 income vs. $3,005.49 expenses, and never rounding an overspend down to `100%`) and highlighting overspending in rose. Regression tests cover normal spending, Morgan’s overspending scenario, slight overspends, and clamped SVG stroke geometry.

In the demo, change Morgan’s income to $2,000. Expenses of $3,005.49 show **150.3% of income** in the total card and **100% spent** in the chart. Clamp the ring geometry only. Use the actual ratio for the label or explicitly show the excess.

[Chart calculation](src/components/charts/CategoryCharts.tsx#L16-L20) · [Chart label](src/components/charts/CategoryCharts.tsx#L57-L60) · [Total card](src/views/PersonBudgetView.tsx#L256-L265)

## Verification and limits

| Check | Result |
| --- | --- |
| Local Node 26.15.1, `npm test` and `npm run build` | All 44 tests passed across four files. TypeScript and Vite builds passed. |
| Clean Linux x64 container, Node 22.24.0, fresh archive of the reviewed commit | `npm ci`, all 44 tests and the production build passed. |
| Built app in headless Chrome 159, 390 × 844 mobile viewport | Exercised setup, editing, payees, search, category capacity, What-If, conflicts and recovery with intercepted requests. |
| Lost save response | One write committed. **Check previous save** recovered it without a duplicate. |
| Concurrent change during What-If | The bridge returned `CONFLICT`, performed zero writes and kept the newer $25 value. Refresh disabled the stale draft’s save action. |

The extra checks used temporary harnesses with the [older fixture](tests/bridge.test.mjs#L65-L121), [monthly-first fixture](tests/bridge.test.mjs#L391-L481) and [demo](src/engine/demoData.ts#L268-L293). At the time of the review, the suite did not include these additional reproductions. The fixture supplies evaluated cells and simulates writes. It does not run Google’s formula engine. The arithmetic above uses the application’s calculator and the stated example inputs.

The original review used no live workbook, real device key, deployed Apps Script or physical iPhone. Its findings and verification results above describe the reviewed commit; the current implementation status is noted at the top of this report.
