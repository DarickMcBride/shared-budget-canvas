import { describe, expect, it } from 'vitest';
import { computeBudget } from './calculator';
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
});
