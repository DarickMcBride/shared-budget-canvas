import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { createDemoBudget } from '../src/engine/demoData';
import { computeBudget } from '../src/engine/calculator';
import { HouseholdView } from '../src/views/HouseholdView';
import { PersonBudgetView } from '../src/views/PersonBudgetView';
import { MoneyFlowCanvas } from '../src/components/canvas/MoneyFlowCanvas';
import {
  applyExpenseAmountUpdate,
  createExpenseAmountState,
  EditBottomSheet,
  editExpenseAmountState,
  getCategoryOptions,
  initExpenseLabelState,
  resolveExpenseLabel,
  switchExpenseUnitState,
} from '../src/components/editors/EditBottomSheet';
import { CategoryCharts, formatSpentLabel } from '../src/components/charts/CategoryCharts';
import { buildSearchRows, filterSearchRows, SearchFilterModal } from '../src/components/search/SearchFilterModal';
import { hasReadOnlyFormulas, WhatIfBar } from '../src/components/sandbox/WhatIfBar';
import { buildSandboxDiff } from '../src/engine/sandboxDiff';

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

it('preserves original expense amount across Weekly/Monthly toggles until edited', () => {
  const base = createDemoBudget();
  const phone = base.people[0].expenses.find((e) => e.name === 'Phone');
  phone.amount = 20;

  let amountState = createExpenseAmountState(String(Number(phone.amount.toFixed(2))), false, true);
  amountState = switchExpenseUnitState(amountState, true);
  expect(amountState.amountStr).toBe('4.62');
  expect(amountState.isWeekly).toBe(true);
  amountState = switchExpenseUnitState(amountState, false);
  expect(amountState.amountStr).toBe('20');
  expect(amountState.isWeekly).toBe(false);

  const renamed = structuredClone(base);
  const renamedPhone = renamed.people[0].expenses.find((e) => e.id === phone.id);
  renamedPhone.name = 'Phone plan';
  applyExpenseAmountUpdate(renamedPhone, amountState, false);
  expect(buildSandboxDiff(base, renamed).ops).toEqual([
    { type: 'updateExpense', personIndex: 0, row: phone.row, name: 'Phone plan' },
  ]);

  // Weekly -> Monthly -> Weekly round-trip preserves exact weekly amount
  let weeklyState = createExpenseAmountState('10', true, true);
  weeklyState = switchExpenseUnitState(weeklyState, false);
  expect(weeklyState.amountStr).toBe('43.33');
  weeklyState = switchExpenseUnitState(weeklyState, true);
  expect(weeklyState.amountStr).toBe('10');

  // Editing amount updates the anchor to the edited unit/value
  let edited = createExpenseAmountState('20', false, true);
  edited = switchExpenseUnitState(edited, true);
  edited = editExpenseAmountState(edited, '5');
  edited = switchExpenseUnitState(edited, false);
  expect(edited.amountStr).toBe('21.67');
  edited = switchExpenseUnitState(edited, true);
  expect(edited.amountStr).toBe('5');
});

it('renders matching payable net positions and transfers in MoneyFlowCanvas', () => {
  const doc = createDemoBudget();
  doc.people[0].expenses.push(
    {
      id: 'exp-wk-m', row: 90, name: 'Coffee (Pay Morgan)', amount: (10 * 52) / 12,
      formula: '=10*52/12', weeklyAmount: 10, category: 'Food', account: 'Mortgage', linked: false, linkedTarget: null,
    },
    {
      id: 'exp-wk-t', row: 91, name: 'Snacks (Pay Taylor)', amount: (10 * 52) / 12,
      formula: '=10*52/12', weeklyAmount: 10, category: 'Food', account: 'Mortgage', linked: false, linkedTarget: null,
    }
  );
  const computed = computeBudget(doc);
  const html = render(MoneyFlowCanvas, { computed, onSelectPerson: vi.fn(), onEditBillGroup: vi.fn() });
  expect(html).toContain('Alex pays $139.67 net');
  expect(html).not.toContain('$139.68');
  expect(html).toContain('Morgan pays $205.66 net');
  expect(html).toContain('Taylor receives $345.33 net');
});

it('includes expense.payeeName in text search so discounts are not dropped', () => {
  const rows = buildSearchRows(computeBudget(createDemoBudget()));
  const baseFilters = {
    query: '',
    personFilter: 0,
    categoryFilter: null,
    accountFilter: null,
    payeeFilter: null,
    sourceFilter: 'insurance',
  };

  const byPayeeChip = filterSearchRows(rows, { ...baseFilters, payeeFilter: 'Taylor' });
  expect(byPayeeChip.map((r) => r.expense.name)).toContain('Multi-Car Discount');
  expect(byPayeeChip).toHaveLength(3);
  expect(byPayeeChip.reduce((s, r) => s + r.expense.computedAmount, 0)).toBe(240);

  const byPayeeChipAndText = filterSearchRows(rows, { ...baseFilters, payeeFilter: 'Taylor', query: 'Taylor' });
  expect(byPayeeChipAndText.map((r) => r.expense.name)).toContain('Multi-Car Discount');
  expect(byPayeeChipAndText).toHaveLength(3);
  expect(byPayeeChipAndText.reduce((s, r) => s + r.expense.computedAmount, 0)).toBe(240);

  const byTextOnly = filterSearchRows(rows, { ...baseFilters, query: 'Taylor' });
  expect(byTextOnly.map((r) => r.expense.name)).toContain('Multi-Car Discount');
  expect(byTextOnly).toHaveLength(3);
  expect(byTextOnly.reduce((s, r) => s + r.expense.computedAmount, 0)).toBe(240);
});

it('shows the What-If frozen formula warning for read-only amounts in any budget section', () => {
  const base = createDemoBudget();
  Object.assign(state, {
    sandboxActive: true,
    sandboxConflict: false,
    sandboxHasChanges: false,
    sandboxBaseComputed: computeBudget(base),
    updateSandboxDoc: vi.fn(),
    resetSandbox: vi.fn(),
    toggleSandbox: vi.fn(),
  });

  state.activeDoc = structuredClone(base);
  state.activeComputed = computeBudget(state.activeDoc);
  expect(hasReadOnlyFormulas(state.activeDoc)).toBe(false);
  expect(render(WhatIfBar)).not.toContain('Custom formulas use their last confirmed amounts.');

  const sections = [
    (d) => { d.people[0].incomeItems[0].amountReadOnly = true; },
    (d) => { d.people[0].insuranceItems[0].amountReadOnly = true; },
    (d) => { d.people[0].monthlySubscriptions[0].amountReadOnly = true; },
    (d) => { d.people[0].yearlySubscriptions[0].amountReadOnly = true; },
    (d) => { d.people[0].yearlyBills[0].amountReadOnly = true; },
    (d) => { d.people[0].expenses[3].amountReadOnly = true; },
  ];
  for (const markReadOnly of sections) {
    const doc = structuredClone(base);
    markReadOnly(doc);
    state.activeDoc = doc;
    state.activeComputed = computeBudget(doc);
    expect(hasReadOnlyFormulas(doc)).toBe(true);
    expect(render(WhatIfBar)).toContain('Custom formulas use their last confirmed amounts.');
  }
});

it('shows Income Sources on the allowance budget only when multiple income rows exist', () => {
  const singleIncome = render(PersonBudgetView, { personIndex: 1, onOpenEditor: vi.fn() });
  expect(singleIncome).not.toContain('Income Sources');
  expect(singleIncome).not.toContain('<aside');

  const multi = structuredClone(state.activeDoc);
  multi.people[1].incomeItems = [
    { id: 'inc-1-2', row: 2, name: 'Salary', amount: 1100 },
    { id: 'inc-1-3', row: 3, name: 'Side job', amount: 125 },
  ];
  state.activeDoc = multi;
  state.activeComputed = computeBudget(multi);

  const allowanceView = render(PersonBudgetView, { personIndex: 1, onOpenEditor: vi.fn() });
  expect(allowanceView).toContain('$1,225');
  expect(allowanceView).toContain('Income Sources');
  expect(allowanceView).toContain('Salary');
  expect(allowanceView).toContain('$1,100.00');
  expect(allowanceView).toContain('Side job');
  expect(allowanceView).toContain('$125.00');
  expect(allowanceView).not.toContain('Auto Insurance Breakdown');
  expect(allowanceView).not.toContain('Yearly Bills');
});

it('limits live category choices when no category slots remain and deduplicates case-insensitively', () => {
  const withSlot = { categories: ['Housing', 'bills & services'], openSlots: { categories: 1 } };
  const liveWithSlot = getCategoryOptions(withSlot, false);
  expect(liveWithSlot).toContain('Housing');
  expect(liveWithSlot).toContain('bills & services');
  expect(liveWithSlot).not.toContain('Bills & Services');
  expect(liveWithSlot).toContain('Food');
  expect(liveWithSlot).toContain('Debt');

  const fullSlots = { categories: ['Housing', 'Food'], openSlots: { categories: 0 } };
  expect(getCategoryOptions(fullSlots, false)).toEqual(['Housing', 'Food']);
  expect(getCategoryOptions(fullSlots, true)).toContain('Debt');

  const doc = createDemoBudget();
  doc.people[1].categories = ['Housing', 'Food'];
  doc.people[1].openSlots = { categories: 0 };
  state.activeDoc = doc;
  state.activeComputed = computeBudget(doc);
  state.sandboxActive = false;

  const liveEditor = render(EditBottomSheet, {
    target: { kind: 'addExpense', personIndex: 1 },
    openedFrom: doc,
  });
  expect(liveEditor).toContain('>Food<');
  expect(liveEditor).not.toContain('>Debt<');

  state.sandboxActive = true;
  const whatIfEditor = render(EditBottomSheet, {
    target: { kind: 'addExpense', personIndex: 1 },
    openedFrom: doc,
  });
  expect(whatIfEditor).toContain('>Food<');
  expect(whatIfEditor).toContain('>Debt<');
});

it('recognizes unambiguous existing payee labels in the editor while keeping H1 ambiguity checks', () => {
  const doc = createDemoBudget();
  const phone = doc.people[1].expenses.find((e) => e.row === 7);
  phone.name = 'Phone for Taylor';

  const computed = computeBudget(doc);
  expect(computed.people[1].expenses.find((e) => e.row === 7).payeeName).toBe('Taylor');
  expect(initExpenseLabelState('Phone for Taylor', ['Alex', 'Taylor'], true)).toEqual({
    name: 'Phone for Taylor',
    payee: 'Taylor',
  });

  state.activeDoc = doc;
  state.activeComputed = computed;
  const editorHtml = render(EditBottomSheet, {
    target: { kind: 'expense', personIndex: 1, item: phone },
    openedFrom: doc,
  });
  expect(editorHtml).toContain('value="Phone for Taylor"');
  expect(editorHtml).toMatch(/aria-pressed="true"[^>]*>Pay Taylor</);
  expect(editorHtml).toMatch(/aria-pressed="false"[^>]*>None</);

  // Unchanged label with one unambiguous match allows an amount-only update without rewriting the name.
  expect(resolveExpenseLabel({
    name: 'Phone for Taylor',
    payee: 'Taylor',
    otherPeople: ['Alex', 'Taylor'],
    monthlyFirst: true,
    existingName: 'Phone for Taylor',
  })).toEqual({ ok: true, cleanName: 'Phone for Taylor' });

  const updated = structuredClone(doc);
  const updatedPhone = updated.people[1].expenses.find((e) => e.row === 7);
  updatedPhone.amount = 42;
  expect(buildSandboxDiff(doc, updated).ops).toEqual([
    { type: 'updateExpense', personIndex: 1, row: 7, amount: 42, weeklyAmount: null },
  ]);

  // Original "(pay ...)" casing is preserved on unchanged labels.
  expect(resolveExpenseLabel({
    name: 'Phone',
    payee: 'Taylor',
    otherPeople: ['Alex', 'Taylor'],
    monthlyFirst: true,
    existingName: 'Phone (pay Taylor)',
  })).toEqual({ ok: true, cleanName: 'Phone (pay Taylor)' });

  // Changing payee or editing an embedded-name label still requires removing the name and using the payee buttons.
  expect(resolveExpenseLabel({
    name: 'Phone for Taylor',
    payee: null,
    otherPeople: ['Alex', 'Taylor'],
    monthlyFirst: true,
    existingName: 'Phone for Taylor',
  }).ok).toBe(false);
  expect(resolveExpenseLabel({
    name: 'Phone for Taylor',
    payee: 'Alex',
    otherPeople: ['Alex', 'Taylor'],
    monthlyFirst: true,
    existingName: 'Phone for Taylor',
  }).ok).toBe(false);
  expect(resolveExpenseLabel({
    name: 'Cell for Taylor',
    payee: 'Taylor',
    otherPeople: ['Alex', 'Taylor'],
    monthlyFirst: true,
    existingName: 'Phone for Taylor',
  }).ok).toBe(false);
  expect(resolveExpenseLabel({
    name: 'Phone for Taylor',
    payee: 'Taylor',
    otherPeople: ['Alex', 'Taylor'],
    monthlyFirst: true,
  }).ok).toBe(false);

  // Removing the embedded name and keeping the payee button rewrites cleanly with the standard suffix.
  expect(resolveExpenseLabel({
    name: 'Phone',
    payee: 'Taylor',
    otherPeople: ['Alex', 'Taylor'],
    monthlyFirst: true,
    existingName: 'Phone for Taylor',
  })).toEqual({ ok: true, cleanName: 'Phone (Pay Taylor)' });

  // H1 ambiguity checks remain active for overlapping names in both orders.
  for (const others of [['Chris', 'Christine'], ['Christine', 'Chris']]) {
    expect(resolveExpenseLabel({
      name: 'Phone for Chris',
      payee: 'Chris',
      otherPeople: others,
      monthlyFirst: true,
      existingName: 'Phone for Chris',
    })).toEqual({ ok: true, cleanName: 'Phone for Chris' });
    expect(resolveExpenseLabel({
      name: 'Phone for Christine',
      payee: null,
      otherPeople: others,
      monthlyFirst: true,
      existingName: 'Phone for Christine',
    }).ok).toBe(false);
    expect(resolveExpenseLabel({
      name: 'Internet',
      payee: 'Christine',
      otherPeople: others,
      monthlyFirst: true,
      existingName: 'Internet (Pay Christine)',
    }).ok).toBe(false);
    expect(resolveExpenseLabel({
      name: 'Internet',
      payee: 'Christine',
      otherPeople: others,
      monthlyFirst: true,
    }).ok).toBe(false);
  }

  // Non-monthly-first workbooks continue to use suffix-only payee detection.
  expect(initExpenseLabelState('Phone for Taylor', ['Alex', 'Taylor'], false)).toEqual({
    name: 'Phone for Taylor',
    payee: null,
  });
  expect(resolveExpenseLabel({
    name: 'Phone for Taylor',
    payee: null,
    otherPeople: ['Alex', 'Taylor'],
    monthlyFirst: false,
    existingName: 'Phone for Taylor',
  })).toEqual({ ok: true, cleanName: 'Phone for Taylor' });
});

it('shows actual overspending ratio in the income chart while clamping only ring geometry', () => {
  expect(formatSpentLabel(0.733)).toBe('73%');
  expect(formatSpentLabel(1)).toBe('100%');
  expect(formatSpentLabel(1.502745)).toBe('150%');
  expect(formatSpentLabel(1.003)).toBe('100.3%');
  expect(formatSpentLabel(1.0001)).toBe('&gt;100%'.replace('&gt;', '>'));
  expect(formatSpentLabel(-0.05)).toBe('-5%');

  const circumference = 2 * Math.PI * 44;

  // Normal within-budget rendering
  const normalComputed = computeBudget(createDemoBudget());
  const normalChart = render(CategoryCharts, {
    person: normalComputed.people[1],
    selectedCategory: null,
    onSelectCategory: vi.fn(),
  });
  expect(normalChart).toContain('73%');
  expect(normalChart).toContain('stroke="#38BDF8"');
  const normalDash = normalChart.match(/stroke-dasharray="([^ ]+) ([^"]+)"/);
  expect(normalDash).not.toBeNull();
  expect(Number(normalDash[1])).toBeLessThan(circumference);

  // Overspending: Morgan's income set to $2,000 vs $3,005.49 expenses
  const overspentDoc = createDemoBudget();
  overspentDoc.people[1].incomeItems[0].amount = 2000;
  const overspentComputed = computeBudget(overspentDoc);
  state.activeDoc = overspentDoc;
  state.activeComputed = overspentComputed;

  const viewHtml = render(PersonBudgetView, { personIndex: 1, onOpenEditor: vi.fn() });
  expect(viewHtml).toContain('150.3% of income');

  const overspentChart = render(CategoryCharts, {
    person: overspentComputed.people[1],
    selectedCategory: null,
    onSelectCategory: vi.fn(),
  });
  expect(overspentChart).toContain('150%');
  expect(overspentChart).not.toContain('>100%<');
  expect(overspentChart).toContain('stroke="#FB7185"');
  expect(overspentChart).toContain('-$1,005.49');
  const overspentDash = overspentChart.match(/stroke-dasharray="([^ ]+) ([^"]+)"/);
  expect(overspentDash).not.toBeNull();
  expect(Number(overspentDash[1])).toBeCloseTo(circumference, 6);
  expect(Number(overspentDash[2])).toBeCloseTo(circumference, 6);
});
