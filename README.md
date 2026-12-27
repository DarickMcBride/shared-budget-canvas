# Shared Budget Canvas

A dynamic, **iPhone-first Adaptive Financial Canvas** PWA synced 2-way with Google Sheets via a lightweight bound Google Apps Script JSON bridge.

## Features
- **iPhone PWA & Desktop Canvas**: Translucent mobile bottom tab bar, safe-area insets, `>=16px` inputs (no iOS zoom), slide-up bottom-sheet editors, and a wide multi-column canvas on iPad/desktop.
- **Dark-First Modern Fintech UI**: Crisp dark charcoal/slate surfaces with Light & System theme toggles and tabular numerals.
- **Interactive Money-Flow & Net Settlements Canvas**: Interactive SVG Shared Bills Flow ribbons and Net Settlements triangle web with `$0.00` balance check.
- **Full 2-Way Editing + Safe Row Add/Delete**: Edit shared bills, paychecks, spending allowances, weekly-formula expenses (`=W*52/12`), yearly reserves, and insurance breakdowns; safely add or delete rows with column-scoped Apps Script formula normalization.
- **What-If Sandbox Mode**: Experiment with Quick Levers sliders and arbitrary edits locally, see real-time combined cashflow deltas, and review before committing atomically to Google Sheets.
- **Instant Cached Boot + Cross-Household Search**: Opens immediately from `localStorage` cache while syncing live in the background, plus filter across all budgets by person, category, bank account, or payee.
- **Privacy by Design**: Zero budget numbers, personal names, Sheet IDs, or PINs are stored in this repository.

## Setup
See [`apps-script/APPS_SCRIPT_SETUP.md`](./apps-script/APPS_SCRIPT_SETUP.md) for the 2-minute Google Apps Script bridge setup.

## Local Development
```bash
npm install
npm test
npm run dev
```
