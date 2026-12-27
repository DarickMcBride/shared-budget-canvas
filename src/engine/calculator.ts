import type {
  BudgetDocument,
  CategoryBreakdown,
  ComputedBudget,
  ComputedExpense,
  ComputedPersonBudget,
  NetTransfer,
  PersonSharedShare,
} from './types';

function sum(nums: number[]): number {
  return nums.reduce((acc, n) => acc + (Number.isFinite(n) ? n : 0), 0);
}

export function detectPayeeName(itemName: string, otherNames: string[]): string | null {
  const lower = itemName.toLowerCase();
  for (const name of otherNames) {
    if (name && lower.includes(name.toLowerCase())) {
      return name;
    }
  }
  return null;
}

export function computeBudget(doc: BudgetDocument): ComputedBudget {
  const b = doc.sharedBills;
  const p0 = doc.people[0];
  const p1 = doc.people[1];
  const p2 = doc.people[2];

  // Shared Bills calculations (exact mirror of Shared Expenses sheet)
  const totalMortgage = Math.ceil(b.firstLoan + b.secondLoan + b.extraMortgage);
  const p3Mortgage = b.p3MortgageBase + b.extraMortgage / 3;
  const p1Mortgage = (totalMortgage - p3Mortgage) / 2;
  const p2Mortgage = (totalMortgage - p3Mortgage) / 2;

  const propertyTaxesMonthly = b.propertyTaxesMonthly;
  const propertyTaxesAnnual = propertyTaxesMonthly * 12;
  const homeInsuranceAnnual = b.homeInsuranceAnnual;
  const homeInsuranceMonthly = homeInsuranceAnnual / 12;
  const totalTaxesInsuranceAnnual = propertyTaxesAnnual + homeInsuranceAnnual;
  const totalTaxesInsuranceMonthly = propertyTaxesMonthly + homeInsuranceMonthly;

  const eachTaxShare = propertyTaxesMonthly / 3;
  const p3TrashWater = Math.round(b.trashWater / 3);
  const sharedUtilitiesTotal = b.trashWater + b.smud + b.pge;
  const p3UtilitiesTotal = p3TrashWater + b.p3Smud + b.p3Pge;
  const p1Utilities = Math.round(sharedUtilitiesTotal / 3);
  const p2Utilities = Math.round(sharedUtilitiesTotal / 3);
  const p3Utilities = p3UtilitiesTotal;

  const totalMonthlySharedBills = totalMortgage + totalTaxesInsuranceMonthly + sharedUtilitiesTotal;

  const personSharedLookup = [
    { mortgage: p1Mortgage, taxes: eachTaxShare, utilities: p1Utilities },
    { mortgage: p2Mortgage, taxes: eachTaxShare, utilities: p2Utilities },
    { mortgage: p3Mortgage, taxes: eachTaxShare, utilities: p3Utilities },
  ];

  // Compute each person's budget
  const computedPeople: ComputedPersonBudget[] = doc.people.map((person, idx) => {
    const otherNames = doc.people.filter((_, i) => i !== idx).map((x) => x.name);
    const totalIncome = sum(person.incomeItems.map((i) => i.amount));
    const totalInsurance = sum(person.insuranceItems.map((i) => i.amount));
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
      }
      return {
        ...exp,
        computedAmount,
        percentOfIncome: totalIncome > 0 ? computedAmount / totalIncome : 0,
        payeeName: detectPayeeName(exp.name, otherNames),
      };
    });

    let addToMortgageAccount: number | null = null;
    let addToTaxAccount: number | null = null;
    let totalExpenses = 0;

    if (person.layout === 'detailed') {
      const mortSum = sum(
        computedExpenses.filter((e) => (e.account || 'Mortgage') !== 'Tax').map((e) => e.computedAmount)
      );
      const taxSum = sum(
        computedExpenses.filter((e) => e.account === 'Tax').map((e) => e.computedAmount)
      );
      addToMortgageAccount = mortSum - b.pge;
      addToTaxAccount = taxSum + b.pge;
      totalExpenses = addToMortgageAccount + addToTaxAccount;
    } else {
      totalExpenses = sum(computedExpenses.map((e) => e.computedAmount));
    }

    const leftOver = totalIncome > 0 ? totalIncome - totalExpenses : 0;
    const weeklyMoney = (leftOver * 12) / 52;
    const biweeklyMoney = weeklyMoney * 2;

    let leftOverAfterAllowance: number | null = null;
    let weeklyAfterAllowance: number | null = null;
    let biweeklyAfterAllowance: number | null = null;
    if (person.layout === 'allowance' && person.monthlySpendingAllowance !== null) {
      leftOverAfterAllowance = leftOver - person.monthlySpendingAllowance;
      weeklyAfterAllowance = (leftOverAfterAllowance * 12) / 52;
      biweeklyAfterAllowance = weeklyAfterAllowance * 2;
    }

    // Sub-totals owed to each other person (SUMIF("*<Name>*"))
    const owedByTarget: Record<string, number> = {};
    for (const target of doc.people) {
      if (target.index === idx) continue;
      let total = sum(
        computedExpenses
          .filter((e) => e.name.toLowerCase().includes(target.name.toLowerCase()))
          .map((e) => e.computedAmount)
      );
      // Person 1 (detailed) adds Total Insurance to Person 3 (sheet formula: SUMIF(..., "*P3*", ...) + C36)
      if (person.layout === 'detailed' && target.index === 2) {
        total += totalInsurance;
      }
      owedByTarget[target.name] = total;
    }

    // Category breakdown
    const catMap = new Map<string, number>();
    for (const cat of person.categories) {
      catMap.set(cat, 0);
    }
    for (const exp of computedExpenses) {
      if (!exp.category) continue;
      catMap.set(exp.category, (catMap.get(exp.category) || 0) + exp.computedAmount);
    }
    const catSumTotal = sum(Array.from(catMap.values()));
    const categoryBreakdown: CategoryBreakdown[] = Array.from(catMap.entries())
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
      totalInsurance,
      yearlySubsTotal,
      yearlySubsMonthly,
      yearlyBillsTotal,
      yearlyBillsMonthly,
      owedByTarget,
      expenses: computedExpenses,
      categoryBreakdown,
    };
  });

  // Net Settlements (exact mirror of Shared Expenses D10:E18)
  const cp0 = computedPeople[0];
  const cp1 = computedPeople[1];
  const cp2 = computedPeople[2];

  const p2OwedToP1 = cp1?.owedByTarget[p0.name] || 0;
  const p1OwedToP2 = cp0?.owedByTarget[p1.name] || 0;
  const p2OwedToP3 = cp1?.owedByTarget[p2.name] || 0;
  const p3OwedToP2 = cp2?.owedByTarget[p1.name] || 0;
  const p3OwedToP1 = cp2?.owedByTarget[p0.name] || 0;
  const p1OwedToP3 = cp0?.owedByTarget[p2.name] || 0;

  const netP2ToP1 = p2OwedToP1 - p1OwedToP2;
  const netP2ToP3 = p2OwedToP3 - p3OwedToP2;
  const netP3ToP1 = p3OwedToP1 - p1OwedToP3;

  const p1NetPosition = netP2ToP1 + netP3ToP1;
  const p2NetPosition = -netP2ToP1 - netP2ToP3;
  const p3NetPosition = netP2ToP3 - netP3ToP1;
  const totalNetCheck = p1NetPosition + p2NetPosition + p3NetPosition;

  const transfers: NetTransfer[] = [];
  if (Math.abs(netP2ToP1) >= 0.005) {
    transfers.push(
      netP2ToP1 > 0
        ? { fromIndex: 1, fromName: p1.name, toIndex: 0, toName: p0.name, amount: netP2ToP1 }
        : { fromIndex: 0, fromName: p0.name, toIndex: 1, toName: p1.name, amount: -netP2ToP1 }
    );
  }
  if (Math.abs(netP2ToP3) >= 0.005) {
    transfers.push(
      netP2ToP3 > 0
        ? { fromIndex: 1, fromName: p1.name, toIndex: 2, toName: p2.name, amount: netP2ToP3 }
        : { fromIndex: 2, fromName: p2.name, toIndex: 1, toName: p1.name, amount: -netP2ToP3 }
    );
  }
  if (Math.abs(netP3ToP1) >= 0.005) {
    transfers.push(
      netP3ToP1 > 0
        ? { fromIndex: 2, fromName: p2.name, toIndex: 0, toName: p0.name, amount: netP3ToP1 }
        : { fromIndex: 0, fromName: p0.name, toIndex: 2, toName: p2.name, amount: -netP3ToP1 }
    );
  }

  // People's Monthly Shared Share (exact mirror of Shared Expenses A3:F6)
  const share0Total = p1Mortgage + eachTaxShare + p1Utilities;
  const share1Total = Math.ceil(p2Mortgage + eachTaxShare + p2Utilities + netP2ToP1);
  const share2Total = Math.ceil(
    p3Mortgage + eachTaxShare + p3Utilities + netP3ToP1 + homeInsuranceMonthly * 0.5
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
      taxes: eachTaxShare,
      utilities: p3Utilities,
      owesP1: netP3ToP1,
      baseBillsTotal: p3Mortgage + eachTaxShare + p3Utilities,
      total: share2Total,
    },
  ];

  // Combined Couple (Person 1 + Person 2)
  const combinedLeftOver = (cp0?.leftOver || 0) + (cp1?.leftOver || 0);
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
    },
    settlements: {
      netP2ToP1,
      netP2ToP3,
      netP3ToP1,
      positions: [
        { personIndex: 0, name: p0.name, netPosition: p1NetPosition },
        { personIndex: 1, name: p1.name, netPosition: p2NetPosition },
        { personIndex: 2, name: p2.name, netPosition: p3NetPosition },
      ],
      totalNetCheck,
      transfers,
    },
    combined: {
      leftOver: combinedLeftOver,
      weekly: combinedWeekly,
      biweekly: combinedBiweekly,
    },
    people: computedPeople,
  };
}
