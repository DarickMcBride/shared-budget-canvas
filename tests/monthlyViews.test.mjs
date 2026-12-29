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
    canWrite: true,
    config: { mode: 'demo' },
    syncStatus: 'idle',
    syncNotice: null,
    sandboxBaseComputed: state.activeComputed,
    sandboxDiff: { ops: [], summaries: [] },
    updateSandboxDoc: vi.fn(),
    resetSandbox: vi.fn(),
    toggleSandbox: vi.fn(),
    commitSandbox: vi.fn(),
    refreshNow: vi.fn(),
  });
  const whatIf = render(WhatIfBar);
  expect(whatIf).toContain('What-If');
  expect(whatIf).toContain('after allowance');
});

it('searches individual subscriptions without the total and offers all funding accounts', () => {
  const search = render(SearchFilterModal, { open: true });
  expect(search).toContain('AI Assistant');
  expect(search).not.toContain('Total Monthly Subscriptions');
  expect(search).toContain('Savings Acct');
  const item = state.activeDoc.people[0].monthlySubscriptions[0];
  const editor = render(EditBottomSheet, {
    target: { kind: 'subItem', section: 'monthlySubscriptions', sectionLabel: 'Monthly Subscription', personIndex: 0, item },
    openedFrom: state.activeDoc,
  });
  expect(editor).toContain('Monthly Amount');
  expect(editor).toContain('Savings Account');
  expect(editor).toContain('outside the sheet');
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
