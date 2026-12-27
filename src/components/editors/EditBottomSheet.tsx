import React, { useEffect, useState } from 'react';
import { Loader2, Trash2, X } from 'lucide-react';
import type {
  AccountType,
  BudgetDocument,
  ExpenseItem,
  IncomeItem,
  MutationOp,
  SharedBillField,
  SubItem,
  SubSectionType,
} from '../../engine/types';
import { useBudget } from '../../store/budgetStore';
import { fmtCurrency } from '../../utils/format';

export type EditorTarget =
  | { kind: 'sharedBill'; field: SharedBillField; label: string; value: number; subtitle?: string }
  | { kind: 'income'; personIndex: number; item: IncomeItem }
  | { kind: 'allowance'; personIndex: number; amount: number }
  | { kind: 'expense'; personIndex: number; item: ExpenseItem }
  | { kind: 'addExpense'; personIndex: number }
  | { kind: 'subItem'; personIndex: number; section: SubSectionType; item: SubItem; sectionLabel: string }
  | { kind: 'addSubItem'; personIndex: number; section: SubSectionType; sectionLabel: string };

interface EditBottomSheetProps {
  target: EditorTarget | null;
  onClose: () => void;
}

function stripPayeeTag(name: string, otherNames: string[]): string {
  let out = name;
  for (const nm of otherNames) {
    const re = new RegExp(`\\s*\\(\\s*pay\\s+${nm}\\s*\\)`, 'gi');
    out = out.replace(re, '');
  }
  return out.trim();
}

function applyPayeeTag(name: string, payee: string | null, otherNames: string[]): string {
  const base = stripPayeeTag(name, otherNames);
  if (!payee) return base;
  return `${base} (Pay ${payee})`;
}

export const EditBottomSheet: React.FC<EditBottomSheetProps> = ({ target, onClose }) => {
  const { activeDoc, applyEdit, sandboxActive } = useBudget();
  const [name, setName] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [isWeekly, setIsWeekly] = useState(false);
  const [category, setCategory] = useState('Bills & Services');
  const [account, setAccount] = useState<AccountType>('Mortgage');
  const [payee, setPayee] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target || !activeDoc) return;
    setConfirmDelete(false);
    setError(null);
    setSaving(false);

    if (target.kind === 'sharedBill') {
      setName(target.label);
      setAmountStr(String(target.value));
      setIsWeekly(false);
    } else if (target.kind === 'income') {
      setName(target.item.name);
      setAmountStr(String(target.item.amount));
      setIsWeekly(false);
    } else if (target.kind === 'allowance') {
      setName('Monthly Spending Allowance');
      setAmountStr(String(target.amount));
      setIsWeekly(false);
    } else if (target.kind === 'expense') {
      const others = activeDoc.people
        .filter((p) => p.index !== target.personIndex)
        .map((p) => p.name);
      const matchedPayee =
        others.find((n) => target.item.name.toLowerCase().includes(n.toLowerCase())) || null;
      setName(target.item.name);
      setPayee(matchedPayee);
      if (target.item.weeklyAmount !== null) {
        setIsWeekly(true);
        setAmountStr(String(target.item.weeklyAmount));
      } else {
        setIsWeekly(false);
        setAmountStr(String(Number(target.item.amount.toFixed(2))));
      }
      setCategory(target.item.category || 'Bills & Services');
      setAccount(target.item.account || 'Mortgage');
    } else if (target.kind === 'addExpense') {
      const person = activeDoc.people[target.personIndex];
      setName('');
      setAmountStr('');
      setIsWeekly(false);
      setCategory(person?.categories[0] || 'Bills & Services');
      setAccount('Mortgage');
      setPayee(null);
    } else if (target.kind === 'subItem') {
      setName(target.item.name);
      setAmountStr(String(target.item.amount));
      setIsWeekly(false);
    } else if (target.kind === 'addSubItem') {
      setName('');
      setAmountStr('');
      setIsWeekly(false);
    }
  }, [target, activeDoc]);

  if (!target || !activeDoc) return null;

  const personIdx = 'personIndex' in target ? target.personIndex : -1;
  const person = personIdx >= 0 ? activeDoc.people[personIdx] : null;
  const otherPeople = person
    ? activeDoc.people.filter((p) => p.index !== person.index).map((p) => p.name)
    : [];

  const parsedNum = Number(amountStr);
  const monthlyPreview =
    isWeekly && Number.isFinite(parsedNum) ? (parsedNum * 52) / 12 : parsedNum;

  const handlePayeeSelect = (nextPayee: string | null) => {
    setPayee(nextPayee);
    setName((prev) => applyPayeeTag(prev, nextPayee, otherPeople));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsedNum)) {
      setError('Enter a valid number.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (target.kind === 'sharedBill') {
        const op: MutationOp = { type: 'updateSharedBill', field: target.field, value: parsedNum };
        await applyEdit((draft: BudgetDocument) => {
          draft.sharedBills[target.field] = parsedNum;
        }, [op]);
      } else if (target.kind === 'income') {
        const op: MutationOp = {
          type: 'updateIncome',
          personIndex: target.personIndex,
          row: target.item.row,
          name: name.trim() || target.item.name,
          amount: parsedNum,
        };
        await applyEdit((draft) => {
          const hit = draft.people[target.personIndex].incomeItems.find((x) => x.id === target.item.id);
          if (hit) {
            hit.name = name.trim() || hit.name;
            hit.amount = parsedNum;
          }
        }, [op]);
      } else if (target.kind === 'allowance') {
        const op: MutationOp = {
          type: 'updateAllowance',
          personIndex: target.personIndex,
          amount: parsedNum,
        };
        await applyEdit((draft) => {
          draft.people[target.personIndex].monthlySpendingAllowance = parsedNum;
        }, [op]);
      } else if (target.kind === 'expense') {
        const cleanName = name.trim();
        if (!cleanName) {
          setError('Expense name is required.');
          setSaving(false);
          return;
        }
        const weeklyVal = isWeekly ? parsedNum : null;
        const amtVal = isWeekly ? (parsedNum * 52) / 12 : parsedNum;
        const catVal = person?.layout === 'compact' ? null : category;
        const acctVal = person?.layout === 'detailed' ? account : null;
        const op: MutationOp = {
          type: 'updateExpense',
          personIndex: target.personIndex,
          row: target.item.row,
          name: cleanName,
          amount: amtVal,
          weeklyAmount: weeklyVal,
          category: catVal,
          account: acctVal,
        };
        await applyEdit((draft) => {
          const p = draft.people[target.personIndex];
          const hit = p.expenses.find((x) => x.id === target.item.id);
          if (hit) {
            hit.name = cleanName;
            hit.amount = amtVal;
            hit.weeklyAmount = weeklyVal;
            hit.formula = weeklyVal !== null ? `=${weeklyVal}*52/12` : hit.linked ? hit.formula : null;
            hit.category = catVal;
            hit.account = acctVal;
          }
          if (catVal && !p.categories.includes(catVal)) p.categories.push(catVal);
        }, [op]);
      } else if (target.kind === 'addExpense') {
        const cleanName = name.trim();
        if (!cleanName) {
          setError('Expense name is required.');
          setSaving(false);
          return;
        }
        const weeklyVal = isWeekly ? parsedNum : null;
        const amtVal = isWeekly ? (parsedNum * 52) / 12 : parsedNum;
        const catVal = person?.layout === 'compact' ? null : category;
        const acctVal = person?.layout === 'detailed' ? account : null;
        const op: MutationOp = {
          type: 'addExpense',
          personIndex: target.personIndex,
          name: cleanName,
          amount: amtVal,
          weeklyAmount: weeklyVal,
          category: catVal,
          account: acctVal,
        };
        await applyEdit((draft) => {
          const p = draft.people[target.personIndex];
          p.expenses.push({
            id: `temp-exp-${Date.now()}`,
            row: -1,
            name: cleanName,
            amount: amtVal,
            formula: weeklyVal !== null ? `=${weeklyVal}*52/12` : null,
            weeklyAmount: weeklyVal,
            category: catVal,
            account: acctVal,
            linked: false,
            linkedTarget: null,
          });
          if (catVal && !p.categories.includes(catVal)) p.categories.push(catVal);
        }, [op]);
      } else if (target.kind === 'subItem') {
        const cleanName = name.trim();
        if (!cleanName) {
          setError('Name is required.');
          setSaving(false);
          return;
        }
        const op: MutationOp = {
          type: 'updateSubItem',
          personIndex: target.personIndex,
          section: target.section,
          row: target.item.row,
          name: cleanName,
          amount: parsedNum,
        };
        await applyEdit((draft) => {
          const p = draft.people[target.personIndex];
          const list = target.section === 'insurance' ? p.insuranceItems : p[target.section];
          const hit = list.find((x) => x.id === target.item.id);
          if (hit) {
            hit.name = cleanName;
            hit.amount = parsedNum;
          }
        }, [op]);
      } else if (target.kind === 'addSubItem') {
        const cleanName = name.trim();
        if (!cleanName) {
          setError('Name is required.');
          setSaving(false);
          return;
        }
        const op: MutationOp = {
          type: 'addSubItem',
          personIndex: target.personIndex,
          section: target.section,
          name: cleanName,
          amount: parsedNum,
        };
        await applyEdit((draft) => {
          const p = draft.people[target.personIndex];
          const list = target.section === 'insurance' ? p.insuranceItems : p[target.section];
          list.push({ id: `temp-sub-${Date.now()}`, row: -1, name: cleanName, amount: parsedNum });
        }, [op]);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (target.kind === 'expense') {
        const op: MutationOp = {
          type: 'deleteExpense',
          personIndex: target.personIndex,
          row: target.item.row,
        };
        await applyEdit((draft) => {
          const p = draft.people[target.personIndex];
          p.expenses = p.expenses.filter((x) => x.id !== target.item.id);
        }, [op]);
      } else if (target.kind === 'subItem') {
        const op: MutationOp = {
          type: 'deleteSubItem',
          personIndex: target.personIndex,
          section: target.section,
          row: target.item.row,
        };
        await applyEdit((draft) => {
          const p = draft.people[target.personIndex];
          if (target.section === 'insurance') {
            p.insuranceItems = p.insuranceItems.filter((x) => x.id !== target.item.id);
          } else {
            p[target.section] = p[target.section].filter((x) => x.id !== target.item.id);
          }
        }, [op]);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
      setSaving(false);
    }
  };

  const isExpenseForm = target.kind === 'expense' || target.kind === 'addExpense';
  const canDelete =
    (target.kind === 'expense' && !target.item.linked) || target.kind === 'subItem';
  const showNameField =
    target.kind === 'expense' ||
    target.kind === 'addExpense' ||
    target.kind === 'subItem' ||
    target.kind === 'addSubItem' ||
    target.kind === 'income';

  const title =
    target.kind === 'sharedBill'
      ? `Edit ${target.label}`
      : target.kind === 'income'
      ? `Edit ${person?.name}'s Income`
      : target.kind === 'allowance'
      ? `${person?.name}'s Spending Allowance`
      : target.kind === 'addExpense'
      ? `Add Expense · ${person?.name}`
      : target.kind === 'expense'
      ? `Edit Expense · ${person?.name}`
      : target.kind === 'addSubItem'
      ? `Add ${target.sectionLabel}`
      : `Edit ${target.sectionLabel}`;

  const defaultCategories = [
    'Housing',
    'Food',
    'Transportation',
    'Bills & Services',
    'Insurance',
    'Subscriptions',
    'Personal & Leisure',
    'Debt',
  ];
  const categoryOptions = Array.from(
    new Set([...(person?.categories || []), ...defaultCategories])
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-md surface-card rounded-t-3xl md:rounded-3xl p-5 pb-safe max-h-[90dvh] overflow-y-auto animate-sheet-up shadow-2xl"
      >
        <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-3 md:hidden" />

        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-bold tracking-tight">{title}</h2>
            {sandboxActive && (
              <p className="text-[11px] font-medium text-amber-500 dark:text-amber-400">
                What-If Sandbox — won&apos;t touch live sheet until saved
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="w-9 h-9 rounded-full surface-elevated flex items-center justify-center text-slate-400 hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {showNameField && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Internet, Car Payment"
                className="w-full rounded-2xl surface-elevated px-4 py-3 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
              />
            </div>
          )}

          {/* Amount + optional Weekly/Monthly toggle */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {target.kind === 'sharedBill' && target.subtitle
                  ? target.subtitle
                  : isWeekly
                  ? 'Weekly Amount ($/wk)'
                  : target.kind === 'subItem' || target.kind === 'addSubItem'
                  ? target.section === 'insurance'
                    ? 'Monthly Amount ($)'
                    : 'Annual Amount ($/yr)'
                  : 'Monthly Amount ($)'}
              </label>
              {isExpenseForm && (
                <div className="inline-flex p-0.5 rounded-xl surface-elevated text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      if (isWeekly && Number.isFinite(parsedNum)) {
                        setAmountStr(((parsedNum * 52) / 12).toFixed(2));
                      }
                      setIsWeekly(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                      !isWeekly ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isWeekly && Number.isFinite(parsedNum)) {
                        setAmountStr(((parsedNum * 12) / 52).toFixed(2));
                      }
                      setIsWeekly(true);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                      isWeekly ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    Weekly
                  </button>
                </div>
              )}
            </div>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0.00"
              className="w-full rounded-2xl surface-elevated px-4 py-3 text-lg font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            />
            {isWeekly && Number.isFinite(parsedNum) && (
              <p className="text-xs text-sky-500 dark:text-sky-400 tabular-nums">
                Saves as formula <code className="font-mono">={parsedNum}*52/12</code> ({fmtCurrency(monthlyPreview)}/mo)
              </p>
            )}
          </div>

          {/* Category selector */}
          {isExpenseForm && person && person.layout !== 'compact' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">Category</label>
              <div className="flex flex-wrap gap-1.5">
                {categoryOptions.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                      category === cat
                        ? 'bg-sky-500 text-slate-950'
                        : 'surface-elevated text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Account selector for detailed layout */}
          {isExpenseForm && person?.layout === 'detailed' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Bank Account Bucket
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['Mortgage', 'Tax'] as AccountType[]).map((acct) => (
                  <button
                    key={acct}
                    type="button"
                    onClick={() => setAccount(acct)}
                    className={`min-h-[44px] rounded-2xl text-sm font-semibold transition cursor-pointer ${
                      account === acct
                        ? 'bg-sky-500 text-slate-950'
                        : 'surface-elevated text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {acct} Account
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Payee quick-tag pills */}
          {isExpenseForm && otherPeople.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Reimbursement Tag (auto-updates Net Settlements)
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePayeeSelect(null)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                    payee === null
                      ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-950'
                      : 'surface-elevated text-slate-500 dark:text-slate-300'
                  }`}
                >
                  None
                </button>
                {otherPeople.map((other) => (
                  <button
                    key={other}
                    type="button"
                    onClick={() => handlePayeeSelect(other)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                      payee === other
                        ? 'bg-violet-500 text-white'
                        : 'surface-elevated text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Pay {other}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-2xl bg-rose-500/12 border border-rose-500/25 px-3.5 py-2 text-xs text-rose-500 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center gap-2 pt-2">
            {canDelete && (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className={`min-h-[48px] px-4 rounded-2xl font-semibold text-sm flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  confirmDelete
                    ? 'bg-rose-500 text-white'
                    : 'bg-rose-500/12 text-rose-500 dark:text-rose-400 border border-rose-500/25'
                }`}
              >
                <Trash2 className="w-4 h-4" />
                {confirmDelete ? 'Confirm' : 'Delete'}
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[48px] rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {sandboxActive ? 'Apply to Sandbox' : 'Save to Sheet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
