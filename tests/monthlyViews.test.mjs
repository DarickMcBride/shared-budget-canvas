import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { createDemoBudget } from '../src/engine/demoData';
import { computeBudget } from '../src/engine/calculator';
import { HouseholdView } from '../src/views/HouseholdView';
import { PersonBudgetView } from '../src/views/PersonBudgetView';
import { EditBottomSheet } from '../src/components/editors/EditBottomSheet';
import { SearchFilterModal } from '../src/components/search/SearchFilterModal';
import { WhatIfBar } from '../src/components/sandbox/WhatIfBar';

const state = vi.hoisted(() => ({}));
vi.mock('../src/store/budgetStore', () => ({ useBudget: () => state }));

beforeEach(() => {
  state.activeDoc = createDemoBudget();
  const detailed = state.activeDoc.people[0];
  detailed.openSlots = { expenses: 0 };
  detailed.monthlySubscriptions[0].excludedFromTransfers = true;
  state.activeComputed = computeBudget(state.activeDoc);
  state.sandboxActive = false;
  state.sandboxConflict = false;
  state.sandboxHasChanges = false;
  state.canWrite = true;
  state.config = { mode: 'live' };
  state.syncStatus = 'idle';
  state.syncNotice = null;
});

const render = (component, props = {}) => renderToStaticMarkup(createElement(component, props));

it('renders the household and all three budgets with monthly-first amounts and warnings', () => {
  const home = render(HouseholdView);
  expect(home).toContain('Combined After Allowance');
  expect(home).toContain('annual reserves included in expenses');
  const detailed = render(PersonBudgetView, { personIndex: 0 });
  expect(detailed).toContain('Add to Savings Account');
  expect(detailed).toContain('AI Assistant ($20.00) is in expenses');
  expect(detailed).toContain('Add a blank row');
  expect(detailed).toContain('After Allowance');
  expect(detailed).toContain('Allowance: $1,000/mo');
  expect(detailed).toContain('Combined Left Over After Allowance');
  expect(render(PersonBudgetView, { personIndex: 1 })).toContain('After Allowance');
  expect(render(PersonBudgetView, { personIndex: 2 })).toContain('Home Insurance (Pay Alex)');
});

it('hides the detailed allowance card when null and supports editing and What-If levers for person 0', () => {
  const withoutAllowance = structuredClone(state.activeDoc);
  withoutAllowance.people[0].monthlySpendingAllowance = null;
  state.activeDoc = withoutAllowance;
  state.activeComputed = computeBudget(withoutAllowance);
  const detailedWithout = render(PersonBudgetView, { personIndex: 0 });
  expect(detailedWithout).not.toContain('Allowance: $');

  const withAllowance = createDemoBudget();
  state.activeDoc = withAllowance;
  state.activeComputed = computeBudget(withAllowance);
  const allowanceEditor = render(EditBottomSheet, {
    target: { kind: 'allowance', personIndex: 0, amount: 1000 },
    openedFrom: withAllowance,
  });
  expect(allowanceEditor).toContain('Alex&#x27;s Spending Allowance');

  Object.assign(state, {
    sandboxActive: true,
    sandboxConflict: false,
    sandboxHasChanges: false,
    sandboxBaseComputed: state.activeComputed,
    updateSandboxDoc: vi.fn(),
    resetSandbox: vi.fn(),
    toggleSandbox: vi.fn(),
  });
  const whatIf = render(WhatIfBar);
  expect(whatIf).toContain('What-If');
  expect(whatIf).toContain('after allowance');
});

it('keeps What-If strictly temporary with no save action and unlocks temporary scenario additions', () => {
  Object.assign(state, {
    sandboxActive: true,
    sandboxConflict: false,
    sandboxHasChanges: false,
    sandboxBaseComputed: state.activeComputed,
    updateSandboxDoc: vi.fn(),
    resetSandbox: vi.fn(),
    toggleSandbox: vi.fn(),
  });

  const cleanBar = render(WhatIfBar);
  expect(cleanBar).toContain('What-If');
  expect(cleanBar).toContain('Temporary scenario');
  expect(cleanBar).toContain('Levers');
  expect(cleanBar).toContain('Exit What-If mode');
  expect(cleanBar).not.toContain('Reset What-If scenario');
  expect(cleanBar).not.toContain('Save');
  expect(cleanBar).not.toContain('Review What-If changes');

  state.sandboxHasChanges = true;
  const dirtyBar = render(WhatIfBar);
  expect(dirtyBar).toContain('Reset What-If scenario');
  expect(dirtyBar).toContain('Reset');
  expect(dirtyBar).not.toContain('Save');
  expect(dirtyBar).not.toContain('Review What-If changes');
  expect(dirtyBar).not.toContain('Save to Sheet');

  state.sandboxHasChanges = false;
  state.sandboxConflict = true;
  const updatedBar = render(WhatIfBar);
  expect(updatedBar).toContain('Sheet updated. Reset to use the latest budget.');
  expect(updatedBar).toContain('Reset What-If scenario');
  expect(updatedBar).not.toContain('Save');

  // Full sections and category capacity limits do not block temporary What-If scenarios.
  state.activeDoc.people[0].openSlots = { expenses: 0, categories: 0 };
  const detailedSandbox = render(PersonBudgetView, { personIndex: 0 });
  expect(detailedSandbox).not.toContain('Add a blank row');
  expect(detailedSandbox).toContain('</svg> Add</button>');

  const addEditor = render(EditBottomSheet, {
    target: { kind: 'addExpense', personIndex: 0 },
    openedFrom: state.activeDoc,
  });
  expect(addEditor).toContain('Temporary What-If scenario');
  expect(addEditor).toContain('Apply to Scenario');
  expect(addEditor).toContain('Debt');
  expect(addEditor).not.toContain('until saved');
  expect(addEditor).not.toContain('Save to Sheet');
});

it('searches individual broken-out items without any rollup totals and offers source and funding account filters', () => {
  const search = render(SearchFilterModal, { open: true });
  expect(search).toContain('EV Insurance (Pay Taylor)');
  expect(search).toContain('AI Assistant');
  expect(search).toContain('Warehouse Club');
  expect(search).toContain('Sedan Registration');
  expect(search).toContain('Home Policy Extra');
  expect(search).not.toContain('Total Insurance');
  expect(search).not.toContain('Total Monthly Subscriptions');
  expect(search).not.toContain('Yearly Subscriptions (Monthly Eq.)');
  expect(search).not.toContain('Yearly Bills (Monthly Eq.)');
  expect(search).toContain('Savings Acct');
  expect(search).toContain('Auto Insurance');
  expect(search).toContain('Monthly Subs');
  expect(search).toContain('Yearly Subs');
  expect(search).toContain('Yearly Bills');
  expect(search).toContain('$420/yr');
  const item = state.activeDoc.people[0].monthlySubscriptions[0];
  const editor = render(EditBottomSheet, {
    target: { kind: 'subItem', section: 'monthlySubscriptions', sectionLabel: 'Monthly Subscription', personIndex: 0, item },
    openedFrom: state.activeDoc,
  });
  expect(editor).toContain('Monthly Amount');
  expect(editor).toContain('Savings Account');
  expect(editor).toContain('outside the sheet');
});

it('breaks out all four rollups under categorized Monthly Expenses with filters while keeping sidebar rollup cards', () => {
  const detailed = render(PersonBudgetView, { personIndex: 0 });
  const monthlyStart = detailed.indexOf('Monthly Expenses');
  const asideStart = detailed.indexOf('<aside');
  expect(monthlyStart).toBeGreaterThan(-1);
  expect(asideStart).toBeGreaterThan(monthlyStart);

  const monthlySection = detailed.slice(monthlyStart, asideStart);
  const sidebarSection = detailed.slice(asideStart);

  // Source filter pills in Monthly Expenses
  expect(monthlySection).toContain('Filter monthly expenses by source');
  expect(monthlySection).toContain('Core Monthly');
  expect(monthlySection).toContain('Auto Insurance');
  expect(monthlySection).toContain('Monthly Subs');
  expect(monthlySection).toContain('Yearly Subs');
  expect(monthlySection).toContain('Yearly Bills');

  // Broken-out individual items with annual badges, and no rollup rows in Monthly Expenses
  expect(monthlySection).toContain('EV Insurance (Pay Taylor)');
  expect(monthlySection).toContain('Multi-Car Discount');
  expect(monthlySection).toContain('AI Assistant');
  expect(monthlySection).toContain('Streaming Bundle');
  expect(monthlySection).toContain('Warehouse Club');
  expect(monthlySection).toContain('Smart Home Cloud');
  expect(monthlySection).toContain('Home Policy Extra');
  expect(monthlySection).toContain('Sedan Registration');
  expect(monthlySection).toContain('SUV Registration');
  expect(monthlySection).toContain('$420/yr');
  expect(monthlySection).toContain('$1,150/yr');
  expect(monthlySection).not.toContain('Total Insurance');
  expect(monthlySection).not.toContain('Total Monthly Subscriptions');
  expect(monthlySection).not.toContain('Yearly Subscriptions (Monthly Eq.)');
  expect(monthlySection).not.toContain('Yearly Bills (Monthly Eq.)');

  // Sidebar rollup cards are preserved alongside Monthly Expenses
  expect(sidebarSection).toContain('Auto Insurance Breakdown');
  expect(sidebarSection).toContain('Monthly Subscriptions');
  expect(sidebarSection).toContain('Yearly Subscriptions');
  expect(sidebarSection).toContain('Yearly Bills');
});

it('separates third-person electric and gas from the shared utilities card and formats cents accurately', () => {
  const home = render(HouseholdView);
  const sharedStart = home.indexOf('Shared Utilities');
  const p3Marker = 'Taylor&#x27;s Electric &amp; Gas';
  const p3Start = home.indexOf(p3Marker);
  expect(sharedStart).toBeGreaterThan(-1);
  expect(p3Start).toBeGreaterThan(sharedStart);

  const sharedSection = home.slice(sharedStart, p3Start);
  const p3Section = home.slice(p3Start);

  expect(sharedSection).toContain('$273/mo');
  expect(sharedSection).toContain('Trash, Water, Sewer');
  expect(sharedSection).toContain('Electric (Shared)');
  expect(sharedSection).toContain('Gas / PGE (Shared)');
  expect(sharedSection).not.toContain('Electric (Taylor)');
  expect(sharedSection).not.toContain('Gas / PGE (Taylor)');

  expect(p3Section).toContain('Not included in shared utilities total');
  expect(p3Section).toContain('$137/mo');
  expect(p3Section).toContain('Electric (Taylor)');
  expect(p3Section).toContain('Gas / PGE (Taylor)');
  expect(p3Section).toContain('Plus $55 trash, water, sewer (1/3)');
  expect(p3Section).toContain('$192/mo');

  const withCents = structuredClone(state.activeDoc);
  withCents.sharedBills.p3Smud = 85.25;
  withCents.sharedBills.p3Pge = 52.5;
  state.activeDoc = withCents;
  state.activeComputed = computeBudget(withCents);

  const centsHome = render(HouseholdView);
  const centsP3Section = centsHome.slice(centsHome.indexOf(p3Marker));
  expect(centsP3Section).toContain('$137.75/mo');
  expect(centsP3Section).toContain('$85.25');
  expect(centsP3Section).toContain('$52.50');
  expect(centsP3Section).toContain('$192.75/mo');
});
