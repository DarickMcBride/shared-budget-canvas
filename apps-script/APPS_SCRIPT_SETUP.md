# Google Apps Script bridge v2.2

Use the web app and Apps Script from the same revision (API `2.2.0`). Test on a disposable copy with synthetic values first. Keep the spreadsheet ID and device keys in Apps Script properties. The browser never needs the spreadsheet ID.

## Current workbook

The bridge recognizes **Monthly Expenses** in A1 on the first person's tab. For this layout, keep the existing formulas and go directly to [Configure and deploy the bridge](#configure-and-deploy-the-bridge). No named ranges or separate mortgage-base cell are needed.

**Shared Expenses** lists the three names in A3:A5. Each has one corresponding **Name’s Budget** tab. Straight and curly apostrophes are supported. The bridge reads just these four tabs.

| Tab | Inputs | How the app uses them |
| --- | --- | --- |
| Shared Expenses | I3:I5 loans and extra payment, J11 property taxes, I12 annual insurance, I17:I19 shared utilities, J18:J19 third-person utilities | B5 supplies the fixed base in `=base+(I5/3)`. The first two people split the remainder of the rounded mortgage. Tax shares retain fractional cents. Leave I6 and I20:J20 empty. |
| Detailed | Monthly expense names and amounts in A/B, categories in C, accounts in E, charge dates in F, income and optional allowance in H/I | Insurance, monthly subscriptions and annual monthly equivalents feed linked expense rows. The expense total sums the monthly rows once. Optional **Monthly Spending Allowance** and **Left Over After Allowance** (or **Left Over After Spending Money**) rows use `=I<leftOver>-I<allowance>`, and **Combined Left Over** uses that post-allowance row when present. |
| Detailed breakdowns | Insurance and subscriptions in A/B. Monthly subscription accounts in C. Annual amounts in B, monthly equivalents in C. Charge dates in D where present. | The split subscription row directs each component to its own account. Transfers include the PG&E offset between Mortgage and Tax. Each of Mortgage, Tax and Savings rounds to cents, then away from zero to whole dollars. |
| Allowance | **Money Out** in A1, expenses in A/B, categories in C, income and allowance in F/G | The amount sent to the first person rounds away from zero after deducting the allowance. Combined cash flow uses that amount plus the detailed person's leftover (after allowance when present). |
| Compact | **Money Out** in A1, expenses in A/B | The linked half of monthly home insurance feeds the reimbursement to the first person. It is counted once in adjusted shares. |

The current workbook calculates reimbursements by finding each recipient's name anywhere in a monthly expense label, ignoring case. Each label may match at most one other person. For example, if the recipients are Chris and Christine, `Internet (Pay Christine)` matches both. The editor blocks that save. If the sheet already contains a double match, correct the label in Sheets before refreshing. When one name contains another, use non-overlapping names consistently across the workbook, including tab names, labels and formulas.

The compact tab must contain exactly one expense with the formula `='Shared Expenses'!J12/2` inside the monthly expense range. Its label must match only the first person among the two recipients, for example `Home Insurance (Pay Alex)` when Alex is first. A fixed dollar amount cannot replace this link. The detailed person also owes the third person the insurance breakdown total. Pairwise reimbursements keep full precision for share calculations, while payable transfers display cents.

**Check subscription coverage.** The three transfer formulas must use the same subscription range. When they stop before the final subscription, the app flags the excluded rows and mirrors both the expense total and the narrower transfer totals. To include those rows, extend both the C criteria range and the B amount range in all three transfer formulas through the last subscription before its total. Refresh the app after changes.

**Editing and capacity.** Charge dates are displayed from the sheet. Editing amounts, names or accounts preserves those dates. Deleting an entry also clears its literal date. A weekly expense such as `=100*52/12` is editable. Other custom formulas, including four-week subscription conversions, use the sheet's evaluated amount and remain protected. To expand a full section, insert a blank input row inside its formula ranges in Sheets, copy any percentage or monthly-equivalent formulas, verify all affected ranges and refresh. Use blank subscription slots covered by all three account formulas. The bridge never inserts or shifts rows.

For either layout, format blank amount cells as numbers or currency. The bridge skips slots with date, time, date-time or percentage formats in the amount column. If no eligible slot remains, the entire save is rejected. Correct the format in Sheets and refresh to reuse the slot.

## Earlier named-range template only

The following preparation steps apply only to the older layout that starts with yearly subscriptions. Skip this section for the current workbook.

1. Name the shared tab **Shared Expenses**. In A3:A5, list three distinct names in this order: detailed, allowance, compact. Each name must have exactly one matching tab, **Name's Budget**.
2. Create the named ranges below. Each must refer to one numeric input cell on **Shared Expenses**. The earlier addresses are convenient starting points. Put **SBC_p3MortgageBase** in its own input cell. Keep A3:D5 for names and calculated allocations.

| Inputs | Named ranges | Earlier addresses |
| --- | --- | --- |
| Mortgage | SBC_firstLoan, SBC_secondLoan, SBC_extraMortgage | I3, I4, I5 |
| Person 3 fixed mortgage contribution | SBC_p3MortgageBase | New separate input |
| Tax and insurance | SBC_propertyTaxesMonthly, SBC_homeInsuranceAnnual | J11, I12 |
| Shared utilities | SBC_trashWater, SBC_smud, SBC_pge | I17, I18, I19 |
| Person 3 utilities | SBC_p3Smud, SBC_p3Pge | J18, J19 |

3. Enter these allocation formulas. The app and sheet use cents for the mortgage and tax remainder. Utility shares retain the documented separate inputs for the third person.

| Cell | Formula |
| --- | --- |
| B3 | `=INT((ROUNDUP(ROUND(SUM(SBC_firstLoan,SBC_secondLoan,SBC_extraMortgage),2),0)*100-ROUND(B5*100,0))/2)/100` |
| B4 | `=ROUNDUP(ROUND(SUM(SBC_firstLoan,SBC_secondLoan,SBC_extraMortgage),2),0)-B3-B5` |
| B5 | `=ROUND(SBC_p3MortgageBase+SBC_extraMortgage/3,2)` |
| C3 | `=INT(ROUND(SBC_propertyTaxesMonthly*100,0)/3)/100` |
| C4 | `=C3` |
| C5 | `=SBC_propertyTaxesMonthly-C3-C4` |
| D3 | `=ROUND(SUM(SBC_trashWater,SBC_smud,SBC_pge)/3,0)` |
| D4 | `=D3` |
| D5 | `=ROUND(SBC_trashWater/3,0)+SBC_p3Smud+SBC_p3Pge` |

4. Prepare each budget tab. Reserve empty input slots inside each writable section. Include those slots in summary formulas. The bridge fills or clears individual input cells while keeping row positions, side columns, formats and formulas in place. If a section fills up, extend it and adjust its formulas in Sheets during maintenance, then reconnect.

| Layout | Labels, inputs and required summaries |
| --- | --- |
| Detailed | Column A uses **Yearly Subscriptions**, **Yearly Bills**, **Insurance**, **Monthly Expenses**, then **Spending by Category**. Annual sections contain item names in B and amounts in C, ending at **Total** in B. C on each Total row is the section sum and C on the next row is the total ÷ 12. Insurance uses B/C slots between the Insurance and Monthly Expenses headings. Monthly rows use B for name, C amount, D category and F account (**Tax** or **Mortgage**). Include a **Total Insurance** monthly row with a direct C sum of all insurance slots. End the section with **Add to Mortgage Account**, **Add to Tax Account**, and **Total Expenses** in B. In C use two SUMIF totals across the full monthly section, subtracting **SBC_pge** from Mortgage and adding it to Tax. Total Expenses adds those two cells. Use **Money In**, income names, **Total Income**, **Left Over**, and optional **Monthly Spending Allowance** and **Left Over After Spending Money** (or **Left Over After Allowance**) in G with amounts and formulas in H. Left Over subtracts Total Expenses; the optional post-allowance row subtracts the allowance from Left Over. |
| Allowance | Monthly rows start at 2 with names in A, amounts in B, categories in C and **Total Expenses** in A with a B column sum. **Money In**, income names, **Total Income**, **Income minus expenses**, **Monthly Spending Allowance**, **Left Over After Spending Money** go in F. Use G for income, leftover and allowance. The first leftover formula is income minus expenses. The second subtracts the allowance from the first. |
| Compact | A1 is **Expenses**. Rows start at 2 with names in A and amounts in B. **Total Expenses** in A ends the section and B sums the full monthly amount range. |

For detailed and allowance tabs, under **Spending by Category** put category labels in A and leave any spare category label slots empty. End the section with **Total** in A. Fill each category amount slot in B with a formula like `=IF(A25="","",SUMIF(D15:D19,A25,C15:C19))`. On allowance tabs the criteria column is C and amounts are in B. Adapt row numbers to your tab. Keep unrelated content outside the described input slots.

The bridge checks these formula shapes and their results. Use English function names, comma separators and cell references covering the full section. The following example includes empty slots. Change row references to match your tab.

| Layout and example cell | Formula |
| --- | --- |
| Detailed C4, C5 | `=SUM(C2:C3)` and `=C4/12` |
| Detailed C9, C10 | `=SUM(C7:C8)` and `=C9/12` |
| Detailed C16, Total Insurance | `=SUM(C12:C13)` |
| Detailed C20, Mortgage | `=SUMIF(F15:F19,"Mortgage",C15:C19)-SBC_pge` |
| Detailed C21, Tax | `=SUMIF(F15:F19,"Tax",C15:C19)+SBC_pge` |
| Detailed C22, Total Expenses | `=C20+C21` |
| Detailed H3, H4 | `=SUM(H2:H2)` and `=H3-C22` |
| Allowance B7, Total Expenses | `=SUM(B2:B6)` |
| Allowance G3, G4, G6 | `=SUM(G2:G2)`, `=G3-B7`, and `=G4-G5` |
| Compact B5, Total Expenses | `=SUM(B2:B4)` |

Leave both the label and amount empty for an available slot. Assign each populated detailed or allowance expense a category with a matching category row. Category names must be unique and omit the wildcard characters `*`, `?` and `~`.

Use direct links like `='Shared Expenses'!B3` in monthly expense amounts to reflect the matching mortgage, tax or utility allocation. The app accepts the signed weekly formula form `=-12.5*52/12`. Other expense formulas keep their evaluated amount and are protected from amount edits or deletion. During What-If those custom formulas retain their last confirmed values. Open Sheets to change their source inputs.

### Earlier template reimbursements

Use one explicit suffix per expense, such as `Internet (Pay Taylor)`. Review earlier labels that only mentioned a name. A plain name within a bill label has no reimbursement meaning.

On each detailed and allowance tab, add **Sub Totals Owed** in the right-side label column, G or F. On the next two rows put the other two exact person names in person order. Totals go beside the labels in H or G. For compact, put the allowance person in D2 and detailed person in D3 with amounts in E2:E3. Use the following pattern, with the correct name, amount and payee label ranges.

```text
=SUMIF(B15:B19,"* (Pay "&SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(G8,"~","~~"),"*","~*"),"?","~?")&")",C15:C19)
```

For the amount owed by the detailed person to the compact person, add the C cell on the **Total Insurance** row to that expression. Keep the Total Insurance label untagged. On Shared Expenses, use these gross subtotals for any separately maintained settlement formulas. Round each pair's difference to cents once, then derive the three net positions from those payable transfers. Compare them to the app with synthetic data before release.

Combined cash flow shows the first two budgets before and after the allowance. Annual reserves are shown separately since a household may already fund them through monthly lines. The app also discloses the difference between bill totals and base shares, and the effect of reimbursements, insurance and rounding on the adjusted share totals.

## Configure and deploy the bridge

1. Open **Extensions → Apps Script**, paste [Code.gs](./Code.gs) and add the **Google Sheets API** advanced service using the **Services** menu. For a standard Google Cloud project, also enable that API in the project.
2. In **Project Settings → Script Properties**, set **SPREADSHEET_ID** to this workbook's ID. Set **DEVICE_KEYS** to a JSON array containing a distinct password-manager-generated random key for each device. Each key must contain 32–128 characters drawn from letters, digits, hyphen and underscore. Send each key privately to its intended recipient. Removing one key revokes that device on its next request. Remove the earlier HOUSEHOLD_PIN property and disable superseded v1 public deployments as part of migration.
3. Deploy a web app with **Execute as Me** and **Anyone** when public access is required for direct Safari access. The random device key controls access to all data and writes exposed by this owner-executed bridge. Limit edit access to the spreadsheet and script project. Ten failed key checks trigger a cooldown of up to ten minutes for the deployment. Share the canonical `https://script.google.com/macros/s/DEPLOYMENT_ID/exec` URL through a trusted channel. Share the deployment ID separately for setup-link recipients to verify.
4. After a synthetic readiness check, open the app from GitHub Pages. Verify the pasted deployment or independently confirm the ID for a setup link before entering the key. On iPhone, install from Safari's **Share → Add to Home Screen**, then connect in the installed app. Once connected, that browser or installed app remembers the verified deployment URL in local storage (use **Change → Forget** on the sign-in screen to clear it). The device key and budget stay in memory per session, and password-manager autofill (such as iCloud Keychain) is supported for the device key. Disconnect clears the in-memory session while keeping the remembered URL. A pending write's deployment URL and receipt ID can remain in that tab's session storage so the outcome can be checked after reconnection.

## Saving, refresh and release checks

- Use one bridge deployment for the workbook. Pause direct spreadsheet edits while household app saves are in progress. The script lock coordinates app requests, and revision checks detect changes before the batch. Sheets does not provide a conditional write that also locks out spreadsheet collaborators.
- A batch applies the input changes and records its receipt in one Sheets API update. If a reply is lost, use **Check previous save** before saving again. The bridge checks the existing receipt or prevents the old request from subsequently applying. Requests expire after 24 hours and old receipts are pruned. After an expired or irrecoverable outcome, compare the intended change to the current workbook.
- With the app already loaded, offline users can view the last confirmed in-memory snapshot and explore temporary What-If scenarios (What-If changes are temporary and cannot be saved to Sheets). Live edits require connectivity and a current revision. The app has no offline write queue. Cold offline launch and temporary scenarios across app restarts are outside this feature.
- Validate before household use with a disposable workbook. Cover exact formulas, every section's last item, empty slots, simultaneous app edits, rejected transactions, a lost response and a successful readback. Then verify the installed app's keyboard, VoiceOver, storage and safe areas on the target iPhone.
