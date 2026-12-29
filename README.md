# Shared Budget Canvas

An iPhone-first React PWA for a three-person household budget backed by Google Sheets. The built-in demo uses synthetic data and can run from the GitHub Pages application without a spreadsheet.

- View shared bill allocations, monthly cash flow, reserves and payable reimbursements.
- Edit supported inputs through a Google Apps Script bridge. A prepared workbook contains stable input slots and validated formulas.
- Test changes in What-If, review the exact changes and save them together. Concurrent edits require a review against the latest revision.
- View a last confirmed budget offline while the session is open. Live saves require an active connection.

## Connect a workbook

Follow the [v2 bridge setup and workbook layout](apps-script/APPS_SCRIPT_SETUP.md). Existing deployments need the v2 Apps Script, workbook preparation and new per-device keys. Start with a disposable spreadsheet and synthetic data.

## Local development

```sh
npm ci
npm test
npm run build
npm run dev
```

The test suite uses synthetic documents and a local bridge fixture. GitHub Pages builds the project with Node 22.
