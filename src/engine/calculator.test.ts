import { describe, expect, it } from 'vitest';
import { computeBudget } from './calculator';
import { categorizeSubItem, resolveCategoryName } from './categorizer';
import { createDemoBudget, createPreparedDemoBudget } from './demoData';
import { buildSandboxDiff } from './sandboxDiff';

describe('computeBudget formula engine', () => {
  it('computes shared bills, CEILING mortgage, ROUND utilities, and zero-sum settlements accurately', () => {
    const doc = createPreparedDemoBudget();
    const res = computeBudget(doc);

    // Mortgage: ceil(2150.5 + 520.25 + 240) = ceil(2910.75) = 2911
    expect(res.shared.totalMortgage).toBe(2911);
    // Person 3 mortgage: 1500 + 240/3 = 1580; Person 1 & 2: (2911 - 1580)/2 = 665.5
    expect(res.shared.shares[2].mortgage).toBe(1580);
    expect(res.shared.shares[0].mortgage).toBe(665.5);
    expect(res.shared.shares[1].mortgage).toBe(665.5);

    // Taxes & Insurance
    expect(res.shared.propertyTaxesAnnual).toBe(14400);
    expect(res.shared.homeInsuranceMonthly).toBe(160);
    expect(res.shared.shares[0].taxes).toBe(400);

    // Utilities: shared = 165+60+48 = 273 -> round(273/3)=91; P3 = round(165/3)+85+52 = 55+85+52 = 192
    expect(res.shared.sharedUtilitiesTotal).toBe(273);
    expect(res.shared.shares[0].utilities).toBe(91);
    expect(res.shared.shares[2].utilities).toBe(192);

    // Zero-sum household settlement check must always equal 0
    expect(Math.abs(res.settlements.totalNetCheck)).toBeLessThan(0.0001);
  });

  it('handles Mortgage vs Tax account split with PGE offset and Total Insurance linkage', () => {
    const doc = createPreparedDemoBudget();
    const res = computeBudget(doc);
    const p1 = res.people[0];

    // Insurance items: 175 + 135 - 70 = 240
    expect(p1.totalInsurance).toBe(240);
    // Tax items: 35 + 110 + 120 = 265; plus PGE (48) = 313
    expect(p1.addToTaxAccount).toBe(313);
    // Total expenses = addToMortgageAccount + addToTaxAccount
    expect(p1.totalExpenses).toBeCloseTo((p1.addToMortgageAccount || 0) + (p1.addToTaxAccount || 0), 6);
    // Person 1 owed to Person 3 includes Fiber(25) + Cleaner(140) + Total Insurance(240) = 405
    expect(p1.owedByTarget['Taylor']).toBe(405);
  });

  it('recalculates weekly groceries formula and spending allowance cashflow', () => {
    const doc = createPreparedDemoBudget();
    const base = computeBudget(doc);
    const p2 = base.people[1];
    const groceries = p2.expenses.find((e) => e.name === 'Groceries')!;
    expect(groceries.computedAmount).toBeCloseTo((300 * 52) / 12, 4);
    expect(p2.leftOverAfterAllowance).toBeCloseTo(p2.leftOver - 450, 4);

    // Bump weekly groceries by $50/wk -> monthly increases by 50*52/12 = 216.6667
    const modified = structuredClone(doc);
    modified.people[1].expenses.find((e) => e.name === 'Groceries')!.weeklyAmount = 350;
    const after = computeBudget(modified);
    expect(base.combined.leftOver - after.combined.leftOver).toBeCloseTo((50 * 52) / 12, 4);
  });

  it('keeps zero-sum net settlement invariant when adding or removing payee expenses', () => {
    const doc = createPreparedDemoBudget();
    doc.people[0].expenses.push({
      id: 'exp-new',
      row: 99,
      name: 'Streaming Split (Pay Morgan)',
      amount: 25,
      formula: null,
      weeklyAmount: null,
      category: 'Subscriptions',
      account: 'Mortgage',
      linked: false,
      linkedTarget: null,
    });
    const res = computeBudget(doc);
    expect(res.people[0].owedByTarget['Morgan']).toBe(25);
    expect(Math.abs(res.settlements.totalNetCheck)).toBeLessThan(0.0001);
  });
});

describe('buildSandboxDiff', () => {
  it('orders deletes in descending row order and emits minimal ops', () => {
    const live = createPreparedDemoBudget();
    const draft = structuredClone(live);

    draft.sharedBills.extraMortgage = 360;
    draft.people[1].monthlySpendingAllowance = 600;
    // Delete rows 29 and 31 on Person 0 (must emit row 31 BEFORE row 29!)
    draft.people[0].expenses = draft.people[0].expenses.filter((e) => e.row !== 29 && e.row !== 31);
    // Add one expense on Person 1
    draft.people[1].expenses.push({
      id: 'new-1',
      row: -1,
      name: 'Cloud Backup',
      amount: 9.99,
      formula: null,
      weeklyAmount: null,
      category: 'Subscriptions',
      account: null,
      linked: false,
      linkedTarget: null,
    });

    const diff = buildSandboxDiff(live, draft);
    const deleteOps = diff.ops.filter((o) => o.type === 'deleteExpense');
    expect(deleteOps).toHaveLength(2);
    expect(deleteOps[0].type === 'deleteExpense' && deleteOps[0].row).toBe(31);
    expect(deleteOps[1].type === 'deleteExpense' && deleteOps[1].row).toBe(29);
    expect(diff.ops.some((o) => o.type === 'updateSharedBill' && o.field === 'extraMortgage')).toBe(true);
    expect(diff.ops.some((o) => o.type === 'updateAllowance' && o.amount === 600)).toBe(true);
    expect(diff.ops.some((o) => o.type === 'addExpense' && o.name === 'Cloud Backup')).toBe(true);
    expect(diff.summaries.length).toBe(5);
  });
  it('emits updateAllowance for person 0 when the detailed budget has an allowance', () => {
    const live = createDemoBudget();
    const draft = structuredClone(live);
    draft.people[0].monthlySpendingAllowance = 850;
    const diff = buildSandboxDiff(live, draft);
    expect(diff.ops).toEqual([{ type: 'updateAllowance', personIndex: 0, amount: 850 }]);
    expect(diff.summaries).toEqual(['Alex: Spending Allowance $1,000.00 → $850.00']);
  });

  it('includes amount, unit, account, cleared charge date, and row in deletion summaries', () => {
    const live = createDemoBudget();
    live.people[0].expenses.find((e) => e.name === 'Phone')!.chargeDate = '3rd';
    live.people[0].yearlySubscriptions[0].chargeDate = 'May 3';
    const draft = structuredClone(live);
    draft.people[0].expenses = draft.people[0].expenses.filter((e) => e.name !== 'Phone');
    draft.people[1].expenses = draft.people[1].expenses.filter((e) => e.name !== 'Groceries');
    draft.people[0].yearlySubscriptions = draft.people[0].yearlySubscriptions.filter((s) => s.row !== 3);

    const diff = buildSandboxDiff(live, draft);
    expect(diff.summaries).toContain('Alex: Delete "Phone" ($45.00/mo, Mortgage, clears date 3rd, row 29)');
    expect(diff.summaries).toContain('Morgan: Delete "Groceries" ($300.00/wk, row 6)');
    expect(diff.summaries).toContain('Alex (Yearly Sub): Delete "Warehouse Club" ($65.00/yr, clears date May 3, row 3)');
  });
});

describe('household finance regressions', () => {
  it('keeps a zero-income deficit in person and combined cash flow', () => {
    const doc = createPreparedDemoBudget();
    doc.people[1].incomeItems[0].amount = 0;
    const result = computeBudget(doc);
    expect(result.people[1].leftOver).toBeCloseTo(-3005.49);
    expect(result.people[1].leftOverAfterAllowance).toBeCloseTo(-3455.49);
    expect(result.combined.leftOver).toBeCloseTo(-964.99);
    expect(result.combined.afterAllowance).toBeCloseTo(-1414.99);
  });

  it('assigns one payee only and sums the amounts from displayed payable cents', () => {
    const doc = createPreparedDemoBudget();
    const example = { ...doc.people[0].expenses[0], linked: false, linkedTarget: null };
    doc.people.forEach((person) => { person.expenses = []; person.insuranceItems = []; });
    doc.people[1].name = 'Ann';
    doc.people[0].expenses = [
      { ...example, name: 'Annual fee', amount: 50, weeklyAmount: null },
      { ...example, name: 'Ann supplies (Pay Taylor)', amount: 25, weeklyAmount: 10 },
      { ...example, name: 'Food (Pay Ann)', amount: 25, weeklyAmount: 10 },
    ];
    const { settlements, people } = computeBudget(doc);
    expect(people[0].owedByTarget.Ann).toBeCloseTo(43.333333);
    expect(people[0].owedByTarget.Taylor).toBeCloseTo(43.333333);
    expect(settlements.transfers.map(({ fromIndex, toIndex, amount }) => [fromIndex, toIndex, amount]))
      .toEqual([[0, 1, 43.33], [0, 2, 43.33]]);
    expect(settlements.positions.map(({ netPosition }) => netPosition)).toEqual([-86.66, 43.33, 43.33]);
    expect(settlements.totalNetCheck).toBe(0);
  });

  it('ceilings the exact mortgage sum and assigns each shared cent once', () => {
    const doc = createPreparedDemoBudget();
    Object.assign(doc.sharedBills, {
      firstLoan: 2150, secondLoan: 520.22, extraMortgage: 240.78, propertyTaxesMonthly: 1200.01,
    });
    const { shared } = computeBudget(doc);
    expect(shared.totalMortgage).toBe(2911);
    expect(shared.totalSharesMortgage).toBeCloseTo(2911, 9);
    expect(shared.shares.map(({ taxes }) => taxes)).toEqual([400, 400, 400.01]);
  });

  it('lists the actual account change and omits unchanged fields from an update', () => {
    const base = createPreparedDemoBudget();
    const draft = structuredClone(base);
    draft.people[0].expenses[5].account = 'Tax';
    const diff = buildSandboxDiff(base, draft);
    expect(diff.ops).toEqual([{ type: 'updateExpense', personIndex: 0, row: 29, account: 'Tax' }]);
    expect(diff.summaries[0]).toContain('Account Mortgage → Tax');
  });
});

describe('monthly-first workbook calculations', () => {
  it('keeps fractional shares, deducts both allowances, and rounds only the allowance-tab transfer before combining cash flow', () => {
    const doc = createDemoBudget();
    doc.sharedBills.extraMortgage = 240.01;
    doc.sharedBills.propertyTaxesMonthly = 1200.01;
    const { shared, people, combined } = computeBudget(doc);
    expect(shared.shares[0].mortgage).toBeCloseTo((2911 - 1500 - 240.01 / 3) / 2, 9);
    expect(shared.shares[0].mortgage).toBe(shared.shares[1].mortgage);
    shared.shares.forEach((s) => expect(s.taxes).toBeCloseTo(1200.01 / 3, 9));
    // Detailed person's after-allowance leftover retains exact cents (no ROUNDUP).
    expect(people[0].monthlySpendingAllowance).toBe(1000);
    expect(people[0].leftOverAfterAllowance).toBeCloseTo(people[0].leftOver - 1000, 9);
    expect(people[0].weeklyAfterAllowance).toBeCloseTo((people[0].leftOverAfterAllowance! * 12) / 52, 9);
    expect(people[0].biweeklyAfterAllowance).toBeCloseTo(people[0].weeklyAfterAllowance! * 2, 9);
    expect(people[1].leftOverAfterAllowance).toBe(645);
    expect(combined.beforeAllowance).toBeCloseTo(people[0].leftOver + people[1].leftOver, 9);
    expect(combined.leftOver).toBeCloseTo(people[0].leftOverAfterAllowance! + 645, 9);
    expect(combined.weekly).toBeCloseTo(combined.leftOver * 12 / 52);

    // Without a detailed allowance, combined cash flow falls back to person 0's raw leftover.
    const noDetailedAllowance = structuredClone(doc);
    noDetailedAllowance.people[0].monthlySpendingAllowance = null;
    const withoutP0 = computeBudget(noDetailedAllowance);
    expect(withoutP0.people[0].leftOverAfterAllowance).toBeNull();
    expect(withoutP0.combined.leftOver).toBeCloseTo(withoutP0.people[0].leftOver + 645, 9);

    doc.people[1].incomeItems[0].amount = 0;
    expect(computeBudget(doc).people[1].leftOverAfterAllowance).toBe(-3456);
  });

  it('counts annual and monthly items once and rounds each transfer independently', () => {
    const doc = createDemoBudget();
    const base = computeBudget(doc).people[0];
    expect(base.totalExpenses).toBeCloseTo(3579.5 + (368 + 2150) / 12);
    expect(base.addToTaxAccount).toBe(331);
    expect(base.addToSavingsAccount).toBe(230);
    expect(base.addToMortgageAccount).toBe(3229);
    expect(base.totalTransfers).toBe(3229 + 331 + 230);
    const d = doc.people[0];
    d.monthlySubscriptions[0].excludedFromTransfers = true;
    d.yearlyBills[0].amount += 120;
    d.monthlySubscriptions[1].account = 'Savings';
    const next = computeBudget(doc).people[0];
    expect(next.totalExpenses - base.totalExpenses).toBeCloseTo(10);
    expect(next.addToSavingsAccount).toBe(238);
    expect(next.addToTaxAccount).toBe(313);
    expect(next.categoryBreakdown.reduce((n, c) => n + c.amount, 0)).toBeCloseTo(next.totalExpenses);
  });

  it('recomputes the compact home insurance payment without adding it again to the shared total', () => {
    const doc = createDemoBudget();
    const base = computeBudget(doc);
    doc.sharedBills.homeInsuranceAnnual += 240;
    const next = computeBudget(doc);
    expect(next.people[2].totalExpenses - base.people[2].totalExpenses).toBeCloseTo(10);
    expect(next.settlements.netP3ToP1 - base.settlements.netP3ToP1).toBeCloseTo(10);
    expect(next.shared.shares[2].total - base.shared.shares[2].total).toBe(10);
    expect(next.people[0].totalExpenses).toBe(base.people[0].totalExpenses);
  });

  it('derives monthly-first net positions from payable transfers while keeping unrounded share formulas', () => {
    const doc = createDemoBudget();
    doc.people[0].expenses.push(
      {
        id: 'exp-wk-morgan', row: 90, name: 'Coffee (Pay Morgan)', amount: (10 * 52) / 12,
        formula: '=10*52/12', weeklyAmount: 10, category: 'Food', account: 'Mortgage', linked: false, linkedTarget: null,
      },
      {
        id: 'exp-wk-taylor', row: 91, name: 'Snacks (Pay Taylor)', amount: (10 * 52) / 12,
        formula: '=10*52/12', weeklyAmount: 10, category: 'Food', account: 'Mortgage', linked: false, linkedTarget: null,
      }
    );
    const { settlements } = computeBudget(doc);
    expect(settlements.transfers).toEqual([
      { fromIndex: 0, fromName: 'Alex', toIndex: 1, toName: 'Morgan', amount: 9.34 },
      { fromIndex: 1, fromName: 'Morgan', toIndex: 2, toName: 'Taylor', amount: 215 },
      { fromIndex: 0, fromName: 'Alex', toIndex: 2, toName: 'Taylor', amount: 130.33 },
    ]);
    expect(settlements.positions.map(({ netPosition }) => netPosition)).toEqual([-139.67, -205.66, 345.33]);
    expect(settlements.positions.reduce((sum, p) => sum + Math.round(p.netPosition * 100), 0)).toBe(0);
    for (const pos of settlements.positions) {
      const incoming = settlements.transfers
        .filter((t) => t.toIndex === pos.personIndex)
        .reduce((s, t) => s + Math.round(t.amount * 100), 0);
      const outgoing = settlements.transfers
        .filter((t) => t.fromIndex === pos.personIndex)
        .reduce((s, t) => s + Math.round(t.amount * 100), 0);
      expect(Math.round(pos.netPosition * 100)).toBe(incoming - outgoing);
    }

    // Preserve unrounded pairwise differences for monthly-first CEILING share formulas.
    const fractional = createDemoBudget();
    Object.assign(fractional.sharedBills, {
      firstLoan: 2150, secondLoan: 520, extraMortgage: 240, propertyTaxesMonthly: 1200,
    });
    fractional.people.forEach((p) => {
      p.expenses = p.expenses.filter((e) => e.linked && e.linkedTarget !== 'homeInsuranceHalf');
      p.insuranceItems = [];
    });
    // Base share for Morgan: mortgage 665.5 + taxes 400 + utilities 91 = 1156.50.
    // Weekly $0.116 -> let's use exact weekly $0.12 -> 0.52 (exact); use $1.50/wk = 6.50; use $0.10/wk = 0.4333...
    // Add $0.35/wk (= 1.51666...) owed to Alex: 1156.50 + 1.51666... = 1158.01666...;
    // Better: base share integer: set firstLoan=2150, secondLoan=520, extraMortgage=240 -> totalMortgage=2910, p3=1580, p1=p2=665!
    // Base share for Morgan = 665 + 400 + 91 = 1156.00 (exact integer).
    // Add $0.004-like unrounded difference: $1/wk = 4.3333... minus $4.33 = +0.00333... -> rounded net21 is 0, raw21 is +0.00333... -> Math.ceil(1156.00333...) = 1157!
    fractional.people[1].expenses.push({
      id: 'exp-frac-1', row: 50, name: 'Split (Pay Alex)', amount: 52 / 12,
      formula: '=1*52/12', weeklyAmount: 1, category: 'Bills & Services', account: null, linked: false, linkedTarget: null,
    });
    fractional.people[0].expenses.push({
      id: 'exp-frac-2', row: 51, name: 'Offset (Pay Morgan)', amount: 4.33,
      formula: null, weeklyAmount: null, category: 'Bills & Services', account: 'Mortgage', linked: false, linkedTarget: null,
    });
    const fracResult = computeBudget(fractional);
    expect(fracResult.settlements.transfers).toEqual([]);
    expect(fracResult.settlements.positions.map((p) => p.netPosition)).toEqual([0, 0, 0]);
    expect(fracResult.shared.shares[1].total).toBe(1157);
  });
});

describe('breakdown categorization and monthly expense breakout', () => {
  const stdCategories = [
    'Housing',
    'Transportation',
    'Personal & Leisure',
    'Insurance',
    'Bills & Services',
    'Subscriptions',
    'Food',
    'Debt',
  ];

  it('categorizes auto insurance, registrations, FSD, and other breakdown items accurately without false positives', () => {
    expect(categorizeSubItem('EV Insurance (Pay Taylor)', 'insurance', stdCategories)).toBe('Transportation');
    expect(categorizeSubItem('Sedan Insurance (Pay Taylor)', 'insurance', stdCategories)).toBe('Transportation');
    expect(categorizeSubItem('Multi-Car Discount', 'insurance', stdCategories)).toBe('Transportation');
    expect(categorizeSubItem('Policy', 'insurance', stdCategories)).toBe('Transportation');

    expect(categorizeSubItem('Sedan Registration', 'yearlyBills', stdCategories)).toBe('Transportation');
    expect(categorizeSubItem('SUV Registration', 'yearlyBills', stdCategories)).toBe('Transportation');
    expect(categorizeSubItem('DMV Registration', 'yearlyBills', stdCategories)).toBe('Transportation');

    expect(categorizeSubItem('Full-Self Driving', 'monthlySubscriptions', stdCategories)).toBe('Transportation');
    expect(categorizeSubItem('Tesla FSD', 'monthlySubscriptions', stdCategories)).toBe('Transportation');
    expect(categorizeSubItem('Full Self-Driving Sub', 'monthlySubscriptions', stdCategories)).toBe('Transportation');

    expect(categorizeSubItem('Home Policy Extra', 'yearlyBills', stdCategories)).toBe('Housing');
    expect(categorizeSubItem('Home Insurance', 'insurance', stdCategories)).toBe('Housing');
    expect(categorizeSubItem('Smart Home Cloud', 'yearlySubscriptions', stdCategories)).toBe('Housing');
    expect(categorizeSubItem('Ring Protect', 'yearlySubscriptions', stdCategories)).toBe('Housing');

    expect(categorizeSubItem('Umbrella Insurance', 'yearlyBills', stdCategories)).toBe('Insurance');
    expect(categorizeSubItem('Life Insurance', 'insurance', stdCategories)).toBe('Insurance');
    expect(categorizeSubItem('Pet Insurance', 'monthlySubscriptions', stdCategories)).toBe('Insurance');

    expect(categorizeSubItem('AI Assistant', 'monthlySubscriptions', stdCategories)).toBe('Subscriptions');
    expect(categorizeSubItem('Streaming Bundle', 'monthlySubscriptions', stdCategories)).toBe('Subscriptions');
    expect(categorizeSubItem('Warehouse Club', 'yearlySubscriptions', stdCategories)).toBe('Subscriptions');
    expect(categorizeSubItem('Cloud Storage', 'yearlySubscriptions', stdCategories)).toBe('Subscriptions');
    expect(categorizeSubItem('Prime Video', 'yearlySubscriptions', stdCategories)).toBe('Subscriptions');

    expect(categorizeSubItem('Coffee', 'monthlySubscriptions', stdCategories)).toBe('Food');
    expect(categorizeSubItem('Instacart', 'yearlySubscriptions', stdCategories)).toBe('Food');
    expect(categorizeSubItem('Home Chef', 'monthlySubscriptions', stdCategories)).toBe('Food');

    expect(categorizeSubItem('Gym', 'monthlySubscriptions', stdCategories)).toBe('Personal & Leisure');
    expect(categorizeSubItem('Oura Ring', 'monthlySubscriptions', stdCategories)).toBe('Personal & Leisure');
    expect(categorizeSubItem('Xbox Game Pass', 'monthlySubscriptions', stdCategories)).toBe('Personal & Leisure');

    expect(categorizeSubItem('CPA Tax Prep', 'yearlyBills', stdCategories)).toBe('Bills & Services');
    expect(categorizeSubItem('Trash (Auto Pay)', 'yearlyBills', stdCategories)).toBe('Bills & Services');
    expect(categorizeSubItem('Misc Annual Bill', 'yearlyBills', stdCategories)).toBe('Bills & Services');

    expect(resolveCategoryName('Transportation', ['Housing', 'Auto & Transport'])).toBe('Auto & Transport');
    expect(categorizeSubItem('Full-Self Driving', 'monthlySubscriptions', ['Housing', 'Auto & Transport'])).toBe(
      'Auto & Transport'
    );
  });

  it('breaks out all four rollups in monthly-first mode and rolls accurate categories into Spending by Category', () => {
    const doc = createDemoBudget();
    doc.people[0].expenses.forEach((e) => {
      if (e.linkedTarget === 'yearlyBills' || e.linkedTarget === 'yearlySubscriptions' || e.linkedTarget === 'insurance') {
        e.chargeDate = 'See Below';
      }
    });
    doc.people[0].monthlySubscriptions.push({
      id: 'sub-fsd',
      row: 42,
      name: 'Full-Self Driving',
      amount: 99,
      account: 'Savings',
    });
    const p0 = computeBudget(doc).people[0];

    const names = p0.monthlyExpenses.map((e) => e.name);
    expect(names).not.toContain('Total Insurance');
    expect(names).not.toContain('Total Monthly Subscriptions');
    expect(names).not.toContain('Yearly Subscriptions (Monthly Eq.)');
    expect(names).not.toContain('Yearly Bills (Monthly Eq.)');

    expect(names).toContain('EV Insurance (Pay Taylor)');
    expect(names).toContain('Multi-Car Discount');
    expect(names).toContain('AI Assistant');
    expect(names).toContain('Full-Self Driving');
    expect(names).toContain('Warehouse Club');
    expect(names).toContain('Smart Home Cloud');
    expect(names).toContain('Home Policy Extra');
    expect(names).toContain('Sedan Registration');
    expect(names).toContain('SUV Registration');

    const sedanReg = p0.monthlyExpenses.find((e) => e.name === 'Sedan Registration')!;
    expect(sedanReg.source).toBe('yearlyBills');
    expect(sedanReg.category).toBe('Transportation');
    expect(sedanReg.annualAmount).toBe(420);
    expect(sedanReg.computedAmount).toBeCloseTo(420 / 12, 6);
    expect(sedanReg.chargeDate).toBeUndefined();

    const homePolicy = p0.monthlyExpenses.find((e) => e.name === 'Home Policy Extra')!;
    expect(homePolicy.source).toBe('yearlyBills');
    expect(homePolicy.category).toBe('Housing');
    expect(homePolicy.annualAmount).toBe(1150);
    expect(homePolicy.computedAmount).toBeCloseTo(1150 / 12, 6);

    const fsd = p0.monthlyExpenses.find((e) => e.name === 'Full-Self Driving')!;
    expect(fsd.source).toBe('monthlySubscriptions');
    expect(fsd.category).toBe('Transportation');
    expect(fsd.computedAmount).toBe(99);

    const insuranceEntries = p0.monthlyExpenses.filter((e) => e.source === 'insurance');
    expect(insuranceEntries).toHaveLength(3);
    expect(insuranceEntries.every((e) => e.payeeName === 'Taylor' && e.category === 'Transportation')).toBe(true);

    const sumMonthly = p0.monthlyExpenses.reduce((acc, e) => acc + e.computedAmount, 0);
    const sumCategories = p0.categoryBreakdown.reduce((acc, c) => acc + c.amount, 0);
    expect(sumMonthly).toBeCloseTo(p0.totalExpenses, 6);
    expect(sumCategories).toBeCloseTo(p0.totalExpenses, 6);

    // Transportation includes EV(640) + Sedan(480) + Auto Ins(240) + Regs(1000/12) + FSD(99)
    const transport = p0.categoryBreakdown.find((c) => c.category === 'Transportation')!;
    expect(transport.amount).toBeCloseTo(640 + 480 + 240 + (420 + 580) / 12 + 99, 6);

    // Housing includes Mortgage(665.5) + Taxes(400) + Utilities(91) + Extra(550) + Home Policy(1150/12) + Smart Home(65/12)
    const housing = p0.categoryBreakdown.find((c) => c.category === 'Housing')!;
    expect(housing.amount).toBeCloseTo(665.5 + 400 + 91 + 550 + (1150 + 65) / 12, 6);

    // Empty $0 Insurance category is excluded from categoryBreakdown
    expect(p0.categoryBreakdown.find((c) => c.category === 'Insurance')).toBeUndefined();
  });

  it('breaks out only insurance in the legacy prepared layout without double-counting yearly reserves', () => {
    const doc = createPreparedDemoBudget();
    const p0 = computeBudget(doc).people[0];
    expect(p0.monthlyExpenses.some((e) => e.name === 'Total Insurance')).toBe(false);
    expect(p0.monthlyExpenses.filter((e) => e.source === 'insurance')).toHaveLength(3);
    expect(p0.monthlyExpenses.filter((e) => e.source === 'yearlyBills')).toHaveLength(0);
    expect(p0.monthlyExpenses.filter((e) => e.source === 'yearlySubscriptions')).toHaveLength(0);
    const sumMonthly = p0.monthlyExpenses.reduce((acc, e) => acc + e.computedAmount, 0);
    expect(sumMonthly).toBeCloseTo(p0.totalExpenses, 6);
  });
});
