import { categorizeSubItem } from './categorizer';
import type {
  AccountType,
  BudgetDocument,
  CategoryBreakdown,
  ComputedBudget,
  ComputedExpense,
  ComputedPersonBudget,
  MonthlyExpenseEntry,
  NetTransfer,
  PersonSharedShare,
} from './types';

function sum(nums: number[]): number {
  return nums.reduce((acc, n) => acc + (Number.isFinite(n) ? n : 0), 0);
}

export function detectPayeeName(itemName: string, otherNames: string[]): string | null {
  const suffix = itemName.trim().match(/ \(Pay ([^()]+)\)$/i);
  return suffix ? otherNames.find((name) => name.toLowerCase() === suffix[1].toLowerCase()) ?? null : null;
}

function cents(value: number): number {
  return Math.sign(value) * Math.round((Math.abs(value) + 1e-10) * 100);
}

// Sheets ROUNDUP rounds away from zero. Ignore floating-point noise at exact integers.
function roundUp(value: number): number {
  return Math.sign(value) * Math.ceil(Math.abs(value) - 1e-9);
}

export function computeBudget(doc: BudgetDocument): ComputedBudget {
  const b = doc.sharedBills;
  const p0 = doc.people[0];
  const p1 = doc.people[1];
  const p2 = doc.people[2];

  // Monthly-first formulas retain fractional shares through the final CEILING.
  // Earlier prepared workbooks assign each remainder in whole cents.
  const monthlyFirst = doc.monthlyFirst;
  const totalMortgage = Math.ceil((cents(b.firstLoan) + cents(b.secondLoan) + cents(b.extraMortgage)) / 100);
  const p3MortgageCents = cents(b.p3MortgageBase) + Math.round(cents(b.extraMortgage) / 3);
  const remainingMortgage = totalMortgage * 100 - p3MortgageCents;
  const p1MortgageCents = Math.floor(remainingMortgage / 2);
  const p3Mortgage = monthlyFirst ? b.p3MortgageBase + b.extraMortgage / 3 : p3MortgageCents / 100;
  const p1Mortgage = monthlyFirst ? (totalMortgage - p3Mortgage) / 2 : p1MortgageCents / 100;
  const p2Mortgage = monthlyFirst ? p1Mortgage : (remainingMortgage - p1MortgageCents) / 100;

  const propertyTaxesMonthly = b.propertyTaxesMonthly;
  const propertyTaxesAnnual = propertyTaxesMonthly * 12;
  const homeInsuranceAnnual = b.homeInsuranceAnnual;
  const homeInsuranceMonthly = homeInsuranceAnnual / 12;
  const totalTaxesInsuranceAnnual = propertyTaxesAnnual + homeInsuranceAnnual;
  const totalTaxesInsuranceMonthly = propertyTaxesMonthly + homeInsuranceMonthly;

  const taxCents = cents(propertyTaxesMonthly);
  const eachTaxShare = monthlyFirst ? propertyTaxesMonthly / 3 : Math.floor(taxCents / 3) / 100;
  const p3TaxShare = monthlyFirst ? eachTaxShare : (taxCents - Math.floor(taxCents / 3) * 2) / 100;
  const p3TrashWater = Math.round(b.trashWater / 3);
  const sharedUtilitiesCents = cents(b.trashWater) + cents(b.smud) + cents(b.pge);
  const sharedUtilitiesTotal = sharedUtilitiesCents / 100;
  const p3UtilitiesTotal = (p3TrashWater * 100 + cents(b.p3Smud) + cents(b.p3Pge)) / 100;
  const p1Utilities = Math.round(sharedUtilitiesCents / 300);
  const p2Utilities = Math.round(sharedUtilitiesCents / 300);
  const p3Utilities = p3UtilitiesTotal;

  const totalMonthlySharedBills = totalMortgage + totalTaxesInsuranceMonthly + sharedUtilitiesTotal;

  const personSharedLookup = [
    { mortgage: p1Mortgage, taxes: eachTaxShare, utilities: p1Utilities },
    { mortgage: p2Mortgage, taxes: eachTaxShare, utilities: p2Utilities },
    { mortgage: p3Mortgage, taxes: p3TaxShare, utilities: p3Utilities },
  ];

  // Compute each person's budget
  const computedPeople: ComputedPersonBudget[] = doc.people.map((person, idx) => {
    const otherNames = doc.people.filter((_, i) => i !== idx).map((x) => x.name);
    const totalIncome = sum(person.incomeItems.map((i) => i.amount));
    const totalInsurance = sum(person.insuranceItems.map((i) => i.amount));
    const monthlySubsTotal = sum(person.monthlySubscriptions.map((i) => i.amount));
    const yearlySubsTotal = sum(person.yearlySubscriptions.map((i) => i.amount));
    const yearlySubsMonthly = yearlySubsTotal / 12;
    const yearlyBillsTotal = sum(person.yearlyBills.map((i) => i.amount));
    const yearlyBillsMonthly = yearlyBillsTotal / 12;

    const myShared = personSharedLookup[idx] || { mortgage: 0, taxes: 0, utilities: 0 };

    const computedExpenses: ComputedExpense[] = person.expenses.map((exp) => {
      let computedAmount = exp.weeklyAmount !== null ? (exp.weeklyAmount * 52) / 12 : exp.amount;
      if (exp.linked) {
        if (exp.linkedTarget === 'mortgage') computedAmount = myShared.mortgage;
        else if (exp.linkedTarget === 'taxes') computedAmount = myShared.taxes;
        else if (exp.linkedTarget === 'utilities') computedAmount = myShared.utilities;
        else if (exp.linkedTarget === 'insurance') computedAmount = totalInsurance;
        else if (exp.linkedTarget === 'monthlySubscriptions') computedAmount = monthlySubsTotal;
        else if (exp.linkedTarget === 'yearlySubscriptions') computedAmount = yearlySubsMonthly;
        else if (exp.linkedTarget === 'yearlyBills') computedAmount = yearlyBillsMonthly;
        else if (exp.linkedTarget === 'homeInsuranceHalf') computedAmount = homeInsuranceMonthly / 2;
      }
      return {
        ...exp,
        computedAmount,
        percentOfIncome: totalIncome > 0 ? computedAmount / totalIncome : 0,
        payeeName: monthlyFirst
          ? otherNames.find((name) => exp.name.toLowerCase().includes(name.toLowerCase())) ?? null
          : detectPayeeName(exp.name, otherNames),
      };
    });

    let addToMortgageAccount: number | null = null;
    let addToTaxAccount: number | null = null;
    let addToSavingsAccount: number | null = null;
    let totalTransfers: number | null = null;
    const totalExpenses = sum(computedExpenses.map((e) => e.computedAmount));

    if (person.layout === 'detailed') {
      function transfer(account: AccountType, offset = 0) {
        const expenses = sum(computedExpenses.filter((e) => e.account === account).map((e) => e.computedAmount));
        const subscriptions = sum(person.monthlySubscriptions
          .filter((s) => s.account === account && !s.excludedFromTransfers).map((s) => s.amount));
        const amount = expenses + subscriptions + offset;
        return monthlyFirst ? roundUp(cents(amount) / 100) : amount;
      }
      addToMortgageAccount = transfer('Mortgage', -b.pge);
      addToTaxAccount = transfer('Tax', b.pge);
      if (monthlyFirst) addToSavingsAccount = transfer('Savings');
      totalTransfers = addToMortgageAccount + addToTaxAccount + (addToSavingsAccount ?? 0);
    }

    const leftOver = person.layout === 'compact' ? 0 : totalIncome - totalExpenses;
    const weeklyMoney = (leftOver * 12) / 52;
    const biweeklyMoney = weeklyMoney * 2;

    let leftOverAfterAllowance: number | null = null;
    let weeklyAfterAllowance: number | null = null;
    let biweeklyAfterAllowance: number | null = null;
    if (person.layout !== 'compact' && person.monthlySpendingAllowance !== null) {
      leftOverAfterAllowance = leftOver - person.monthlySpendingAllowance;
      if (monthlyFirst && person.layout === 'allowance') leftOverAfterAllowance = roundUp(leftOverAfterAllowance);
      weeklyAfterAllowance = (leftOverAfterAllowance * 12) / 52;
      biweeklyAfterAllowance = weeklyAfterAllowance * 2;
    }

    // Monthly-first SUMIFs match a name anywhere. Older templates use a single suffix.
    const owedByTarget: Record<string, number> = Object.create(null);
    for (const target of doc.people) {
      if (target.index === idx) continue;
      let total = sum(
        computedExpenses
          .filter((e) => monthlyFirst
            ? e.name.toLowerCase().includes(target.name.toLowerCase())
            : e.linkedTarget !== 'insurance' && e.payeeName === target.name)
          .map((e) => e.computedAmount)
      );
      // The detailed budget also reimburses the compact person for insurance.
      if (person.layout === 'detailed' && target.index === 2) {
        total += totalInsurance;
      }
      owedByTarget[target.name] = total;
    }

    // Break out linked breakdown rollups into individual monthly-cost entries.
    const monthlyExpenses: MonthlyExpenseEntry[] = [];
    computedExpenses.forEach((exp, expIndex) => {
      if (exp.linked && exp.linkedTarget === 'insurance') {
        for (const item of person.insuranceItems) {
          monthlyExpenses.push({
            id: item.id,
            name: item.name,
            computedAmount: item.amount,
            percentOfIncome: totalIncome > 0 ? item.amount / totalIncome : 0,
            category: person.layout === 'compact' ? null : categorizeSubItem(item.name, 'insurance', person.categories),
            account: exp.account,
            chargeDate: item.chargeDate,
            payeeName: person.layout === 'detailed' ? (doc.people[2]?.name ?? null) : null,
            weeklyAmount: null,
            annualAmount: null,
            linked: false,
            linkedTarget: 'insurance',
            source: 'insurance',
            rawSubItem: item,
          });
        }
      } else if (exp.linked && exp.linkedTarget === 'monthlySubscriptions') {
        for (const item of person.monthlySubscriptions) {
          monthlyExpenses.push({
            id: item.id,
            name: item.name,
            computedAmount: item.amount,
            percentOfIncome: totalIncome > 0 ? item.amount / totalIncome : 0,
            category:
              person.layout === 'compact'
                ? null
                : categorizeSubItem(item.name, 'monthlySubscriptions', person.categories),
            account: item.account ?? null,
            chargeDate: item.chargeDate,
            payeeName: null,
            weeklyAmount: null,
            annualAmount: null,
            linked: false,
            linkedTarget: 'monthlySubscriptions',
            source: 'monthlySubscriptions',
            excludedFromTransfers: !!item.excludedFromTransfers,
            rawSubItem: item,
          });
        }
      } else if (exp.linked && exp.linkedTarget === 'yearlySubscriptions') {
        for (const item of person.yearlySubscriptions) {
          const monthlyAmt = item.amount / 12;
          monthlyExpenses.push({
            id: item.id,
            name: item.name,
            computedAmount: monthlyAmt,
            percentOfIncome: totalIncome > 0 ? monthlyAmt / totalIncome : 0,
            category:
              person.layout === 'compact'
                ? null
                : categorizeSubItem(item.name, 'yearlySubscriptions', person.categories),
            account: exp.account,
            chargeDate: item.chargeDate,
            payeeName: null,
            weeklyAmount: null,
            annualAmount: item.amount,
            linked: false,
            linkedTarget: 'yearlySubscriptions',
            source: 'yearlySubscriptions',
            rawSubItem: item,
          });
        }
      } else if (exp.linked && exp.linkedTarget === 'yearlyBills') {
        for (const item of person.yearlyBills) {
          const monthlyAmt = item.amount / 12;
          monthlyExpenses.push({
            id: item.id,
            name: item.name,
            computedAmount: monthlyAmt,
            percentOfIncome: totalIncome > 0 ? monthlyAmt / totalIncome : 0,
            category:
              person.layout === 'compact'
                ? null
                : categorizeSubItem(item.name, 'yearlyBills', person.categories),
            account: exp.account,
            chargeDate: item.chargeDate,
            payeeName: null,
            weeklyAmount: null,
            annualAmount: item.amount,
            linked: false,
            linkedTarget: 'yearlyBills',
            source: 'yearlyBills',
            rawSubItem: item,
          });
        }
      } else {
        monthlyExpenses.push({
          id: exp.id,
          name: exp.name,
          computedAmount: exp.computedAmount,
          percentOfIncome: exp.percentOfIncome,
          category: exp.category,
          account: exp.account,
          chargeDate: exp.chargeDate,
          payeeName: exp.payeeName,
          weeklyAmount: exp.weeklyAmount,
          annualAmount: null,
          linked: exp.linked,
          linkedTarget: exp.linkedTarget,
          source: 'monthly',
          rawExpense: person.expenses[expIndex],
        });
      }
    });

    // Category breakdown computed from broken-out monthly expenses
    const catMap = new Map<string, number>();
    const catCount = new Map<string, number>();
    for (const cat of person.categories) {
      catMap.set(cat, 0);
      catCount.set(cat, 0);
    }
    for (const exp of monthlyExpenses) {
      if (!exp.category) continue;
      catMap.set(exp.category, (catMap.get(exp.category) || 0) + exp.computedAmount);
      catCount.set(exp.category, (catCount.get(exp.category) || 0) + 1);
    }
    const catSumTotal = sum(Array.from(catMap.values()));
    const categoryBreakdown: CategoryBreakdown[] = Array.from(catMap.entries())
      .filter(([category, amount]) => (catCount.get(category) ?? 0) > 0 || Math.abs(amount) > 0.0001)
      .map(([category, amount]) => ({
        category,
        amount,
        percentOfExpenses: catSumTotal > 0 ? amount / catSumTotal : 0,
      }))
      .sort((a, c) => c.amount - a.amount);

    return {
      index: idx,
      name: person.name,
      layout: person.layout,
      totalIncome,
      totalExpenses,
      expenseRatio: totalIncome > 0 ? totalExpenses / totalIncome : 0,
      leftOver,
      weeklyMoney,
      biweeklyMoney,
      monthlySpendingAllowance: person.monthlySpendingAllowance,
      leftOverAfterAllowance,
      weeklyAfterAllowance,
      biweeklyAfterAllowance,
      addToMortgageAccount,
      addToTaxAccount,
      addToSavingsAccount,
      totalTransfers,
      monthlySubsTotal,
      totalInsurance,
      yearlySubsTotal,
      yearlySubsMonthly,
      yearlyBillsTotal,
      yearlyBillsMonthly,
      owedByTarget,
      expenses: computedExpenses,
      monthlyExpenses,
      categoryBreakdown,
    };
  });

  // Net each pair before rounding its payable transfer to cents.
  const cp0 = computedPeople[0];
  const cp1 = computedPeople[1];
  const cp2 = computedPeople[2];

  const p2OwedToP1 = cp1?.owedByTarget[p0.name] || 0;
  const p1OwedToP2 = cp0?.owedByTarget[p1.name] || 0;
  const p2OwedToP3 = cp1?.owedByTarget[p2.name] || 0;
  const p3OwedToP2 = cp2?.owedByTarget[p1.name] || 0;
  const p3OwedToP1 = cp2?.owedByTarget[p0.name] || 0;
  const p1OwedToP3 = cp0?.owedByTarget[p2.name] || 0;

  const raw21 = p2OwedToP1 - p1OwedToP2;
  const raw23 = p2OwedToP3 - p3OwedToP2;
  const raw31 = p3OwedToP1 - p1OwedToP3;
  const net21 = cents(raw21);
  const net23 = cents(raw23);
  const net31 = cents(raw31);
  const netP2ToP1 = monthlyFirst ? raw21 : net21 / 100;
  const netP2ToP3 = monthlyFirst ? raw23 : net23 / 100;
  const netP3ToP1 = monthlyFirst ? raw31 : net31 / 100;

  const p1Position = net21 + net31;
  const p2Position = -net21 - net23;
  const p3Position = net23 - net31;
  const totalNetCheck = (p1Position + p2Position + p3Position) / 100;

  const transfers: NetTransfer[] = [];
  if (net21 !== 0) {
    transfers.push(
      netP2ToP1 > 0
        ? { fromIndex: 1, fromName: p1.name, toIndex: 0, toName: p0.name, amount: net21 / 100 }
        : { fromIndex: 0, fromName: p0.name, toIndex: 1, toName: p1.name, amount: -net21 / 100 }
    );
  }
  if (net23 !== 0) {
    transfers.push(
      netP2ToP3 > 0
        ? { fromIndex: 1, fromName: p1.name, toIndex: 2, toName: p2.name, amount: net23 / 100 }
        : { fromIndex: 2, fromName: p2.name, toIndex: 1, toName: p1.name, amount: -net23 / 100 }
    );
  }
  if (net31 !== 0) {
    transfers.push(
      netP3ToP1 > 0
        ? { fromIndex: 2, fromName: p2.name, toIndex: 0, toName: p0.name, amount: net31 / 100 }
        : { fromIndex: 0, fromName: p0.name, toIndex: 2, toName: p2.name, amount: -net31 / 100 }
    );
  }

  // The two adjusted shares use the net reimbursement to the first person.
  const share0Total = p1Mortgage + eachTaxShare + p1Utilities;
  const share1Total = monthlyFirst
    ? Math.ceil(p2Mortgage + eachTaxShare + p2Utilities + raw21 - 1e-9)
    : Math.ceil((cents(p2Mortgage) + cents(eachTaxShare) + cents(p2Utilities) + net21) / 100);
  // Home insurance is already in the compact person's reimbursement.
  const share2Total = monthlyFirst ? Math.ceil(p3Mortgage + p3TaxShare + p3Utilities + raw31 - 1e-9) : Math.ceil(
    ((cents(p3Mortgage) + cents(p3TaxShare) + cents(p3Utilities) + net31) * 24 + cents(homeInsuranceAnnual)) / 2400
  );

  const shares: PersonSharedShare[] = [
    {
      personIndex: 0,
      name: p0.name,
      mortgage: p1Mortgage,
      taxes: eachTaxShare,
      utilities: p1Utilities,
      owesP1: 0,
      baseBillsTotal: p1Mortgage + eachTaxShare + p1Utilities,
      total: share0Total,
    },
    {
      personIndex: 1,
      name: p1.name,
      mortgage: p2Mortgage,
      taxes: eachTaxShare,
      utilities: p2Utilities,
      owesP1: netP2ToP1,
      baseBillsTotal: p2Mortgage + eachTaxShare + p2Utilities,
      total: share1Total,
    },
    {
      personIndex: 2,
      name: p2.name,
      mortgage: p3Mortgage,
      taxes: p3TaxShare,
      utilities: p3Utilities,
      owesP1: netP3ToP1,
      baseBillsTotal: p3Mortgage + p3TaxShare + p3Utilities,
      total: share2Total,
    },
  ];

  // Combined Couple (Person 1 + Person 2)
  const beforeAllowance = cp0.leftOver + cp1.leftOver;
  const combinedAfterAllowance = (cp0.leftOverAfterAllowance ?? cp0.leftOver) +
    (cp1.leftOverAfterAllowance ?? cp1.leftOver);
  const combinedLeftOver = monthlyFirst ? combinedAfterAllowance : beforeAllowance;
  const annualMonthlyReserve = cp0.yearlySubsMonthly + cp0.yearlyBillsMonthly +
    cp1.yearlySubsMonthly + cp1.yearlyBillsMonthly;
  const baseShareTotal = sum(shares.map((share) => share.baseBillsTotal));
  const combinedWeekly = (combinedLeftOver * 12) / 52;
  const combinedBiweekly = combinedWeekly * 2;

  return {
    shared: {
      totalMortgage,
      propertyTaxesAnnual,
      propertyTaxesMonthly,
      homeInsuranceAnnual,
      homeInsuranceMonthly,
      totalTaxesInsuranceAnnual,
      totalTaxesInsuranceMonthly,
      sharedUtilitiesTotal,
      p3TrashWater,
      p3UtilitiesTotal,
      totalMonthlySharedBills,
      shares,
      totalSharesMortgage: sum(shares.map((s) => s.mortgage)),
      totalSharesTaxes: sum(shares.map((s) => s.taxes)),
      totalSharesUtilities: sum(shares.map((s) => s.utilities)),
      totalSharesAll: sum(shares.map((s) => s.total)),
      unallocatedBills: totalMonthlySharedBills - baseShareTotal,
      shareAdjustments: sum(shares.map((s) => s.total)) - baseShareTotal,
    },
    settlements: {
      netP2ToP1,
      netP2ToP3,
      netP3ToP1,
      positions: [
        { personIndex: 0, name: p0.name, netPosition: monthlyFirst ? raw21 + raw31 : p1Position / 100 },
        { personIndex: 1, name: p1.name, netPosition: monthlyFirst ? -raw21 - raw23 : p2Position / 100 },
        { personIndex: 2, name: p2.name, netPosition: monthlyFirst ? raw23 - raw31 : p3Position / 100 },
      ],
      totalNetCheck,
      transfers,
    },
    combined: {
      beforeAllowance,
      leftOver: combinedLeftOver,
      weekly: combinedWeekly,
      biweekly: combinedBiweekly,
      afterAllowance: combinedAfterAllowance,
      annualMonthlyReserve,
    },
    people: computedPeople,
  };
}
