import type { BudgetDocument } from './types';

// Monthly-first SUMIFs search the entire label, including the pay tag.
// null means no reimbursement. undefined means multiple recipients would be paid.
export function monthlyPayee(label: string, otherNames: string[]): string | null | undefined {
  const lower = label.toLowerCase();
  const matches = otherNames.filter(name => lower.includes(name.toLowerCase()));
  return matches.length > 1 ? undefined : matches[0] ?? null;
}

// Check snapshots too, since an older bridge can still return the same API version.
export function reimbursementProblem(doc: BudgetDocument) {
  if (!doc.monthlyFirst) return null;
  let insuranceLinks = 0;
  for (const person of doc.people) {
    const others = doc.people.filter(p => p.index !== person.index).map(p => p.name);
    for (const expense of person.expenses) {
      const payee = monthlyPayee(expense.name, others);
      if (payee === undefined) return 'AMBIGUOUS_PAYEE';
      if (expense.linkedTarget === 'homeInsuranceHalf') {
        if (person.index !== 2 || !expense.linked || payee !== doc.people[0].name) return 'LAYOUT';
        insuranceLinks++;
      }
    }
  }
  return insuranceLinks === 1 ? null : 'LAYOUT';
}
