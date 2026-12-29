import type { BudgetDocument, MutationOp, SharedBillField, SubSectionType } from './types';

export interface SandboxDiffResult {
  ops: MutationOp[];
  summaries: string[];
}

const BILL_LABELS: Record<SharedBillField, string> = {
  firstLoan: 'First Loan',
  secondLoan: 'Second Loan',
  extraMortgage: 'Extra Mortgage',
  propertyTaxesMonthly: 'Property Taxes (Monthly)',
  homeInsuranceAnnual: 'Home Insurance (Annual)',
  trashWater: 'Trash, Water, Sewer',
  smud: 'Electric Utility (Shared)',
  pge: 'Gas Utility (Shared)',
  p3Smud: 'Electric Utility (Person 3)',
  p3Pge: 'Gas Utility (Person 3)',
};

function fmt(n: number): string {
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildSandboxDiff(live: BudgetDocument, draft: BudgetDocument): SandboxDiffResult {
  const updateOps: MutationOp[] = [];
  const deleteOps: { personIndex: number; row: number; op: MutationOp; summary: string }[] = [];
  const addOps: { op: MutationOp; summary: string }[] = [];
  const summaries: string[] = [];

  // 1. Shared bills
  (Object.keys(BILL_LABELS) as SharedBillField[]).forEach((field) => {
    const oldVal = live.sharedBills[field];
    const newVal = draft.sharedBills[field];
    if (Math.abs(oldVal - newVal) > 0.0001) {
      updateOps.push({ type: 'updateSharedBill', field, value: newVal });
      summaries.push(`Shared: ${BILL_LABELS[field]} ${fmt(oldVal)} → ${fmt(newVal)}`);
    }
  });

  // 2. People
  draft.people.forEach((dp, idx) => {
    const lp = live.people[idx];
    if (!lp) return;

    // Income updates
    dp.incomeItems.forEach((di) => {
      const li = lp.incomeItems.find((x) => x.id === di.id);
      if (!li) return;
      const changes: string[] = [];
      const op: Extract<MutationOp, { type: 'updateIncome' }> = { type: 'updateIncome', personIndex: idx, row: li.row };
      if (li.name !== di.name) {
        op.name = di.name;
        changes.push(`Name ${li.name} → ${di.name}`);
      }
      if (li.amount !== di.amount) {
        op.amount = di.amount;
        changes.push(`Amount ${fmt(li.amount)} → ${fmt(di.amount)}`);
      }
      if (changes.length) {
        updateOps.push(op);
        summaries.push(`${dp.name}: ${li.name} · ${changes.join(', ')}`);
      }
    });

    // Spending allowance
    if (
      lp.monthlySpendingAllowance !== null &&
      dp.monthlySpendingAllowance !== null &&
      Math.abs(lp.monthlySpendingAllowance - dp.monthlySpendingAllowance) > 0.0001
    ) {
      updateOps.push({ type: 'updateAllowance', personIndex: idx, amount: dp.monthlySpendingAllowance });
      summaries.push(
        `${dp.name}: Spending Allowance ${fmt(lp.monthlySpendingAllowance)} → ${fmt(dp.monthlySpendingAllowance)}`
      );
    }

    // Monthly expenses: updates, deletes, adds
    const draftExpById = new Map(dp.expenses.map((e) => [e.id, e]));
    const liveExpById = new Map(lp.expenses.map((e) => [e.id, e]));

    lp.expenses.forEach((le) => {
      const de = draftExpById.get(le.id);
      if (!de) {
        const amtLabel = le.weeklyAmount !== null ? `${fmt(le.weeklyAmount)}/wk` : `${fmt(le.amount)}/mo`;
        const details = [
          amtLabel,
          le.account,
          le.chargeDate ? `clears date ${le.chargeDate}` : null,
          `row ${le.row}`,
        ].filter(Boolean).join(', ');
        deleteOps.push({
          personIndex: idx,
          row: le.row,
          op: { type: 'deleteExpense', personIndex: idx, row: le.row },
          summary: `${dp.name}: Delete "${le.name}" (${details})`,
        });
      } else {
        const changes: string[] = [];
        const op: Extract<MutationOp, { type: 'updateExpense' }> = { type: 'updateExpense', personIndex: idx, row: le.row };
        if (le.name !== de.name) {
          op.name = de.name;
          changes.push(`Name ${le.name} → ${de.name}`);
        }
        if (Math.abs(le.amount - de.amount) > 0.0001 || le.weeklyAmount !== de.weeklyAmount) {
          op.amount = de.amount;
          op.weeklyAmount = de.weeklyAmount;
          const from = le.weeklyAmount === null ? `${fmt(le.amount)}/mo` : `${fmt(le.weeklyAmount)}/wk`;
          const to = de.weeklyAmount === null ? `${fmt(de.amount)}/mo` : `${fmt(de.weeklyAmount)}/wk`;
          changes.push(`Amount ${from} → ${to}`);
        }
        if (le.category !== de.category) {
          op.category = de.category;
          changes.push(`Category ${le.category ?? 'None'} → ${de.category ?? 'None'}`);
        }
        if (le.account !== de.account) {
          op.account = de.account;
          changes.push(`Account ${le.account ?? 'None'} → ${de.account ?? 'None'}`);
        }
        if (changes.length) {
          updateOps.push(op);
          summaries.push(`${dp.name}: ${le.name} · ${changes.join(', ')}`);
        }
      }
    });

    dp.expenses.forEach((de) => {
      if (!liveExpById.has(de.id)) {
        const amtLabel = de.weeklyAmount !== null ? `${fmt(de.weeklyAmount)}/wk` : fmt(de.amount);
        addOps.push({
          op: {
            type: 'addExpense',
            personIndex: idx,
            name: de.name,
            amount: de.amount,
            weeklyAmount: de.weeklyAmount,
            category: de.category,
            account: de.account,
          },
          summary: `${dp.name}: Add "${de.name}" (${[amtLabel, de.category, de.account].filter(Boolean).join(', ')})`,
        });
      }
    });

    // Sub-item sections (Yearly Subs, Yearly Bills, Insurance)
    const sections: { key: SubSectionType; label: string; unit: '/mo' | '/yr' }[] = [
      { key: 'monthlySubscriptions', label: 'Monthly Subscription', unit: '/mo' },
      { key: 'yearlySubscriptions', label: 'Yearly Sub', unit: '/yr' },
      { key: 'yearlyBills', label: 'Yearly Bill', unit: '/yr' },
      { key: 'insurance', label: 'Insurance', unit: '/mo' },
    ];
    sections.forEach(({ key, label, unit }) => {
      const lList = key === 'insurance' ? lp.insuranceItems : lp[key];
      const dList = key === 'insurance' ? dp.insuranceItems : dp[key];
      const dMap = new Map(dList.map((x) => [x.id, x]));
      const lMap = new Map(lList.map((x) => [x.id, x]));

      lList.forEach((li) => {
        const di = dMap.get(li.id);
        if (!di) {
          const details = [
            `${fmt(li.amount)}${unit}`,
            li.account,
            li.chargeDate ? `clears date ${li.chargeDate}` : null,
            `row ${li.row}`,
          ].filter(Boolean).join(', ');
          deleteOps.push({
            personIndex: idx,
            row: li.row,
            op: { type: 'deleteSubItem', personIndex: idx, section: key, row: li.row },
            summary: `${dp.name} (${label}): Delete "${li.name}" (${details})`,
          });
        } else {
          const changes: string[] = [];
          const op: Extract<MutationOp, { type: 'updateSubItem' }> = {
            type: 'updateSubItem', personIndex: idx, section: key, row: li.row,
          };
          if (li.name !== di.name) {
            op.name = di.name;
            changes.push(`Name ${li.name} → ${di.name}`);
          }
          if (key === 'monthlySubscriptions' && li.account !== di.account) {
            op.account = di.account;
            changes.push(`Account ${li.account} → ${di.account}`);
          }
          if (li.amount !== di.amount) {
            op.amount = di.amount;
            changes.push(`Amount ${fmt(li.amount)} → ${fmt(di.amount)}`);
          }
          if (changes.length) {
            updateOps.push(op);
            summaries.push(`${dp.name} (${label}): ${li.name} · ${changes.join(', ')}`);
          }
        }
      });

      dList.forEach((di) => {
        if (!lMap.has(di.id)) {
          addOps.push({
            op: { type: 'addSubItem', personIndex: idx, section: key, name: di.name, amount: di.amount,
              ...(di.account && { account: di.account }) },
            summary: `${dp.name} (${label}): Add "${di.name}" (${[fmt(di.amount), di.account].filter(Boolean).join(', ')})`,
          });
        }
      });
    });
  });

  // Sort deletes by descending row per person so deleting bottom rows first never shifts upper row numbers!
  deleteOps.sort((a, b) => (a.personIndex !== b.personIndex ? a.personIndex - b.personIndex : b.row - a.row));

  const ops: MutationOp[] = [
    ...updateOps,
    ...deleteOps.map((d) => d.op),
    ...addOps.map((a) => a.op),
  ];

  deleteOps.forEach((d) => summaries.push(d.summary));
  addOps.forEach((a) => summaries.push(a.summary));

  return { ops, summaries };
}
