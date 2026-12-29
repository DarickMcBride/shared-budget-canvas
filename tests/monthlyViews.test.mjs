import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { createDemoBudget } from '../src/engine/demoData';
import { computeBudget } from '../src/engine/calculator';
import { HouseholdView } from '../src/views/HouseholdView';
import { PersonBudgetView } from '../src/views/PersonBudgetView';
import { EditBottomSheet } from '../src/components/editors/EditBottomSheet';
import { SearchFilterModal } from '../src/components/search/SearchFilterModal';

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
  expect(render(PersonBudgetView, { personIndex: 1 })).toContain('After Allowance');
  expect(render(PersonBudgetView, { personIndex: 2 })).toContain('Home Insurance (Pay Alex)');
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
