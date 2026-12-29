import type { BudgetDocument } from './types';

/**
 * 100% synthetic placeholder household ("Alex", "Morgan", "Taylor") for
 * Demo Mode and automated tests. Contains ZERO real personal data.
 */
export function createPreparedDemoBudget(): BudgetDocument {
  return {
    monthlyFirst: false,
    title: 'Shared Budget (Demo)',
    updatedAt: new Date().toISOString(),
    sharedBills: {
      firstLoan: 2150.5,
      secondLoan: 520.25,
      extraMortgage: 240,
      p3MortgageBase: 1500,
      propertyTaxesMonthly: 1200,
      homeInsuranceAnnual: 1920,
      trashWater: 165,
      smud: 60,
      pge: 48,
      p3Smud: 85,
      p3Pge: 52,
    },
    people: [
      {
        index: 0,
        name: 'Alex',
        layout: 'detailed',
        incomeItems: [
          { id: 'inc-0-2', row: 2, name: 'Paycheck', amount: 5400 },
          { id: 'inc-0-3', row: 3, name: 'Patio Loan Reimb.', amount: 220 },
        ],
        monthlySpendingAllowance: null,
        monthlySubscriptions: [],
        yearlySubscriptions: [
          { id: 'ys-0-3', row: 3, name: 'Warehouse Club', amount: 65 },
          { id: 'ys-0-4', row: 4, name: 'Cloud Storage', amount: 99 },
          { id: 'ys-0-5', row: 5, name: 'Prime Video', amount: 139 },
          { id: 'ys-0-6', row: 6, name: 'Smart Home Cloud', amount: 65 },
        ],
        yearlyBills: [
          { id: 'yb-0-12', row: 12, name: 'Home Policy Extra', amount: 1150 },
          { id: 'yb-0-13', row: 13, name: 'Sedan Registration', amount: 420 },
          { id: 'yb-0-14', row: 14, name: 'SUV Registration', amount: 580 },
        ],
        insuranceItems: [
          { id: 'ins-0-19', row: 19, name: 'EV Insurance (Pay Taylor)', amount: 175 },
          { id: 'ins-0-20', row: 20, name: 'Sedan Insurance (Pay Taylor)', amount: 135 },
          { id: 'ins-0-21', row: 21, name: 'Multi-Car Discount', amount: -70 },
        ],
        expenses: [
          {
            id: 'exp-0-24', row: 24, name: 'Mortgage (Auto Pay)', amount: 665.5,
            formula: "='Shared Expenses'!B3", weeklyAmount: null, category: 'Housing',
            account: 'Mortgage', linked: true, linkedTarget: 'mortgage',
          },
          {
            id: 'exp-0-25', row: 25, name: 'Housing Taxes', amount: 400,
            formula: "='Shared Expenses'!C3", weeklyAmount: null, category: 'Housing',
            account: 'Mortgage', linked: true, linkedTarget: 'taxes',
          },
          {
            id: 'exp-0-26', row: 26, name: 'Utilities', amount: 91,
            formula: "='Shared Expenses'!D3", weeklyAmount: null, category: 'Housing',
            account: 'Mortgage', linked: true, linkedTarget: 'utilities',
          },
          {
            id: 'exp-0-27', row: 27, name: 'EV Car Payment', amount: 640,
            formula: null, weeklyAmount: null, category: 'Transportation',
            account: 'Mortgage', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-28', row: 28, name: 'Sedan Car Payment', amount: 480,
            formula: null, weeklyAmount: null, category: 'Transportation',
            account: 'Mortgage', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-29', row: 29, name: 'Phone', amount: 45,
            formula: null, weeklyAmount: null, category: 'Bills & Services',
            account: 'Mortgage', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-30', row: 30, name: 'Fitness Club', amount: 35,
            formula: null, weeklyAmount: null, category: 'Personal & Leisure',
            account: 'Tax', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-31', row: 31, name: 'Music Gear', amount: 110,
            formula: null, weeklyAmount: null, category: 'Personal & Leisure',
            account: 'Tax', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-32', row: 32, name: 'Home Theater', amount: 120,
            formula: null, weeklyAmount: null, category: 'Personal & Leisure',
            account: 'Tax', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-33', row: 33, name: 'AI Assistant', amount: 20,
            formula: null, weeklyAmount: null, category: 'Subscriptions',
            account: 'Mortgage', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-34', row: 34, name: 'Streaming Bundle', amount: 18,
            formula: null, weeklyAmount: null, category: 'Subscriptions',
            account: 'Mortgage', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-35', row: 35, name: 'Total Insurance', amount: 240,
            formula: '=SUM(C19:C21)', weeklyAmount: null, category: 'Insurance',
            account: 'Mortgage', linked: true, linkedTarget: 'insurance',
          },
          {
            id: 'exp-0-36', row: 36, name: 'Fiber Internet (Pay Taylor)', amount: 25,
            formula: null, weeklyAmount: null, category: 'Bills & Services',
            account: 'Mortgage', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-37', row: 37, name: 'House Cleaner (Pay Taylor)', amount: 140,
            formula: null, weeklyAmount: null, category: 'Bills & Services',
            account: 'Mortgage', linked: false, linkedTarget: null,
          },
          {
            id: 'exp-0-38', row: 38, name: 'Extra Mortgage Payment', amount: 550,
            formula: null, weeklyAmount: null, category: 'Housing',
            account: 'Mortgage', linked: false, linkedTarget: null,
          },
        ],
        categories: [
          'Housing',
          'Transportation',
          'Personal & Leisure',
          'Insurance',
          'Bills & Services',
          'Subscriptions',
        ],
      },
      {
        index: 1,
        name: 'Morgan',
        layout: 'allowance',
        incomeItems: [{ id: 'inc-1-2', row: 2, name: 'Paycheck', amount: 4100 }],
        monthlySpendingAllowance: 450,
        monthlySubscriptions: [],
        yearlySubscriptions: [],
        yearlyBills: [],
        insuranceItems: [],
        expenses: [
          {
            id: 'exp-1-2', row: 2, name: 'Mortgage', amount: 665.5,
            formula: "='Shared Expenses'!B4", weeklyAmount: null, category: 'Housing',
            account: null, linked: true, linkedTarget: 'mortgage',
          },
          {
            id: 'exp-1-3', row: 3, name: 'Housing Taxes', amount: 400,
            formula: "='Shared Expenses'!C4", weeklyAmount: null, category: 'Housing',
            account: null, linked: true, linkedTarget: 'taxes',
          },
          {
            id: 'exp-1-4', row: 4, name: 'Utilities', amount: 91,
            formula: "='Shared Expenses'!D4", weeklyAmount: null, category: 'Housing',
            account: null, linked: true, linkedTarget: 'utilities',
          },
          {
            id: 'exp-1-5', row: 5, name: 'Student Loans', amount: 175,
            formula: null, weeklyAmount: null, category: 'Debt',
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-1-6', row: 6, name: 'Groceries', amount: 1300,
            formula: '=300*52/12', weeklyAmount: 300, category: 'Food',
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-1-7', row: 7, name: 'Phone (Pay Taylor)', amount: 35,
            formula: null, weeklyAmount: null, category: 'Bills & Services',
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-1-8', row: 8, name: 'Car Insurance (Pay Taylor)', amount: 70,
            formula: null, weeklyAmount: null, category: 'Insurance',
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-1-9', row: 9, name: 'House Cleaner (Pay Taylor)', amount: 140,
            formula: null, weeklyAmount: null, category: 'Bills & Services',
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-1-10', row: 10, name: 'Streaming Bundle (Pay Alex)', amount: 18,
            formula: null, weeklyAmount: null, category: 'Subscriptions',
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-1-11', row: 11, name: 'Audiobooks (Pay Alex)', amount: 15.99,
            formula: null, weeklyAmount: null, category: 'Subscriptions',
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-1-12', row: 12, name: 'Hobby Class', amount: 95,
            formula: null, weeklyAmount: null, category: 'Personal & Leisure',
            account: null, linked: false, linkedTarget: null,
          },
        ],
        categories: [
          'Food',
          'Housing',
          'Bills & Services',
          'Debt',
          'Personal & Leisure',
          'Insurance',
          'Subscriptions',
        ],
      },
      {
        index: 2,
        name: 'Taylor',
        layout: 'compact',
        incomeItems: [],
        monthlySpendingAllowance: null,
        monthlySubscriptions: [],
        yearlySubscriptions: [],
        yearlyBills: [],
        insuranceItems: [],
        expenses: [
          {
            id: 'exp-2-2', row: 2, name: 'Mortgage', amount: 1580,
            formula: "='Shared Expenses'!B5", weeklyAmount: null, category: null,
            account: null, linked: true, linkedTarget: 'mortgage',
          },
          {
            id: 'exp-2-3', row: 3, name: 'Housing Taxes', amount: 400,
            formula: "='Shared Expenses'!C5", weeklyAmount: null, category: null,
            account: null, linked: true, linkedTarget: 'taxes',
          },
          {
            id: 'exp-2-4', row: 4, name: 'Utilities', amount: 192,
            formula: "='Shared Expenses'!D5", weeklyAmount: null, category: null,
            account: null, linked: true, linkedTarget: 'utilities',
          },
          {
            id: 'exp-2-5', row: 5, name: 'Streaming Bundle (Pay Alex)', amount: 18,
            formula: null, weeklyAmount: null, category: null,
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-2-6', row: 6, name: 'House Cleaner', amount: 120,
            formula: null, weeklyAmount: null, category: null,
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-2-7', row: 7, name: 'Patio Loan (Pay Alex)', amount: 220,
            formula: null, weeklyAmount: null, category: null,
            account: null, linked: false, linkedTarget: null,
          },
          {
            id: 'exp-2-8', row: 8, name: 'Gym Membership (Pay Morgan)', amount: 30,
            formula: null, weeklyAmount: null, category: null,
            account: null, linked: false, linkedTarget: null,
          },
        ],
        categories: [],
      },
    ],
  };
}

// The interactive demo follows the current monthly-first workbook.
export function createDemoBudget(): BudgetDocument {
  const doc = createPreparedDemoBudget();
  doc.monthlyFirst = true;
  const [detailed, , compact] = doc.people;
  detailed.monthlySpendingAllowance = 1000;
  detailed.monthlySubscriptions = [
    { id: 'sub-1', row: 40, name: 'AI Assistant', amount: 20, account: 'Savings', chargeDate: '17th' },
    { id: 'sub-2', row: 41, name: 'Streaming Bundle', amount: 18, account: 'Tax', chargeDate: '26th' },
  ];
  detailed.expenses = detailed.expenses.filter((item) => item.category !== 'Subscriptions');
  const summary = { weeklyAmount: null, linked: true, category: 'Subscriptions', account: null };
  detailed.expenses.push(
    { ...summary, id: 'exp-sub', row: 33, name: 'Total Monthly Subscriptions',
      amount: 38, formula: '=B42', linkedTarget: 'monthlySubscriptions' },
    { ...summary, id: 'exp-ys', row: 43, name: 'Yearly Subscriptions (Monthly Eq.)',
      amount: 368 / 12, formula: '=C7', linkedTarget: 'yearlySubscriptions', account: 'Savings' },
    { ...summary, id: 'exp-yb', row: 44, name: 'Yearly Bills (Monthly Eq.)', category: 'Bills & Services',
      amount: 2150 / 12, formula: '=C15', linkedTarget: 'yearlyBills', account: 'Savings' },
  );
  compact.expenses.push({
    id: 'exp-half', row: 9, name: 'Home Insurance (Pay Alex)', amount: 80, category: null,
    formula: "='Shared Expenses'!J12/2", weeklyAmount: null, account: null, linked: true, linkedTarget: 'homeInsuranceHalf',
  });
  return doc;
}
