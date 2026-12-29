# Shared Budget Canvas

An iPhone-first React PWA for a three-person household budget backed by Google Sheets. The built-in demo uses synthetic data and can run from the GitHub Pages application without a spreadsheet.

- View shared bill allocations, monthly cash flow, reserves and payable reimbursements.
- Edit shared inputs, monthly subscriptions, insurance, annual costs and account assignments through a Google Apps Script bridge. The app reads charge dates and protects linked formulas.
- Test changes in What-If, review the exact changes and save them together. Concurrent edits require a review against the latest revision.
- View a last confirmed budget offline while the session is open. Live saves require an active connection.

## Connect a workbook

Follow the [bridge setup and workbook layouts](apps-script/APPS_SCRIPT_SETUP.md). Deploy the app and Apps Script together at API version 2.2.0. The current monthly-first layout uses the existing sheet directly. The earlier named-range template remains supported. Test saves on a disposable copy with synthetic data and use separate device keys.

## Local development

```sh
npm ci
npm test
npm run build
npm run dev
```

The test suite uses synthetic documents and a local bridge fixture. GitHub Pages builds the project with Node 22.
