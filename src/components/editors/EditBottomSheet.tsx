import React, { useEffect, useState } from 'react';
import { Loader2, Trash2, X } from 'lucide-react';
import type {
  AccountType,
  BudgetDocument,
  ExpenseItem,
  IncomeItem,
  SharedBillField,
  SubItem,
  SubSectionType,
} from '../../engine/types';
import { useBudget } from '../../store/budgetStore';
import { monthlyPayee } from '../../engine/payees';
import { detectPayeeName } from '../../engine/calculator';
import { ModalSheet } from '../layout/ModalSheet';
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
  target: EditorTarget;
  openedFrom: BudgetDocument;
  onClose: () => void;
}

function applyPayeeTag(name: string, payee: string | null): string {
  const base = name.replace(/ \(Pay [^()]+\)$/i, '').trim();
  return payee ? `${base} (Pay ${payee})` : base;
}

export interface ExpenseAmountState {
  amountStr: string;
  isWeekly: boolean;
  anchor: { amountStr: string; isWeekly: boolean } | null;
}

export function createExpenseAmountState(
  amountStr: string,
  isWeekly: boolean,
  hasAnchor = true
): ExpenseAmountState {
  return {
    amountStr,
    isWeekly,
    anchor: hasAnchor ? { amountStr, isWeekly } : null,
  };
}

export function editExpenseAmountState(
  state: ExpenseAmountState,
  nextAmountStr: string
): ExpenseAmountState {
  return {
    amountStr: nextAmountStr,
    isWeekly: state.isWeekly,
    anchor: { amountStr: nextAmountStr, isWeekly: state.isWeekly },
  };
}

export function switchExpenseUnitState(
  state: ExpenseAmountState,
  nextIsWeekly: boolean
): ExpenseAmountState {
  if (state.isWeekly === nextIsWeekly) return state;
  if (state.anchor && state.anchor.isWeekly === nextIsWeekly) {
    return {
      ...state,
      amountStr: state.anchor.amountStr,
      isWeekly: nextIsWeekly,
    };
  }
  const parsed = state.amountStr.trim() === '' ? NaN : Number(state.amountStr);
  const converted = Number.isFinite(parsed)
    ? (nextIsWeekly ? (parsed * 12) / 52 : (parsed * 52) / 12).toFixed(2)
    : state.amountStr;
  return {
    ...state,
    amountStr: converted,
    isWeekly: nextIsWeekly,
  };
}

export function applyExpenseAmountUpdate(
  item: ExpenseItem,
  amountState: ExpenseAmountState,
  amountReadOnly: boolean
): void {
  if (amountReadOnly) return;
  const parsedNum = amountState.amountStr.trim() === '' ? NaN : Number(amountState.amountStr);
  const weeklyAmount = amountState.isWeekly ? parsedNum : null;
  const amount = amountState.isWeekly ? (parsedNum * 52) / 12 : parsedNum;
  if (
    item.weeklyAmount !== weeklyAmount ||
    (weeklyAmount === null && parsedNum !== Number(item.amount.toFixed(2)))
  ) {
    item.weeklyAmount = weeklyAmount;
    item.amount = amount;
    item.formula = weeklyAmount === null ? null : `=${weeklyAmount}*52/12`;
  }
}

export const EditBottomSheet: React.FC<EditBottomSheetProps> = ({ target, openedFrom, onClose }) => {
  const { applyEdit, sandboxActive, canWrite, syncStatus, syncNotice, refreshNow, config, liveDoc } = useBudget();
  const [name, setName] = useState('');
  const [amountState, setAmountState] = useState<ExpenseAmountState>(() => createExpenseAmountState('', false, false));
  const { amountStr, isWeekly } = amountState;
  const [category, setCategory] = useState('Bills & Services');
  const [account, setAccount] = useState<AccountType>('Mortgage');
  const [payee, setPayee] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const activeDoc = openedFrom;
    setConfirmDelete(false);
    setError(null);
    setSaving(false);

    if (target.kind === 'sharedBill') {
      setName(target.label);
      setAmountState(createExpenseAmountState(String(target.value), false, false));
    } else if (target.kind === 'income') {
      setName(target.item.name);
      setAmountState(createExpenseAmountState(String(target.item.amount), false, false));
    } else if (target.kind === 'allowance') {
      setName('Monthly Spending Allowance');
      setAmountState(createExpenseAmountState(String(target.amount), false, false));
    } else if (target.kind === 'expense') {
      const others = activeDoc.people
        .filter((p) => p.index !== target.personIndex)
        .map((p) => p.name);
      const matchedPayee = detectPayeeName(target.item.name, others);
      setName(matchedPayee ? applyPayeeTag(target.item.name, null) : target.item.name);
      setPayee(matchedPayee);
      if (target.item.weeklyAmount !== null) {
        setAmountState(createExpenseAmountState(String(target.item.weeklyAmount), true, true));
      } else {
        setAmountState(createExpenseAmountState(String(Number(target.item.amount.toFixed(2))), false, true));
      }
      setCategory(target.item.category || 'Bills & Services');
      setAccount(target.item.account || 'Mortgage');
    } else if (target.kind === 'addExpense') {
      const person = activeDoc.people[target.personIndex];
      setName('');
      setAmountState(createExpenseAmountState('', false, false));
      setCategory(person?.categories[0] || 'Bills & Services');
      setAccount('Mortgage');
      setPayee(null);
    } else if (target.kind === 'subItem') {
      setName(target.item.name);
      setAmountState(createExpenseAmountState(String(target.item.amount), false, false));
      setAccount(target.item.account ?? 'Savings');
    } else if (target.kind === 'addSubItem') {
      setAccount('Savings');
      setName('');
      setAmountState(createExpenseAmountState('', false, false));
    }
  }, [target, openedFrom]);

  const subscription = 'section' in target && target.section === 'monthlySubscriptions';
  const personIdx = 'personIndex' in target ? target.personIndex : -1;
  const person = personIdx >= 0 ? openedFrom.people[personIdx] : null;
  const otherPeople = person
    ? openedFrom.people.filter((p) => p.index !== person.index).map((p) => p.name)
    : [];

  const parsedNum = amountStr.trim() === '' ? NaN : Number(amountStr);
  const amountReadOnly = 'item' in target && !!target.item.amountReadOnly;
  const stale = !sandboxActive && config?.mode === 'live' && openedFrom.revision !== liveDoc?.revision;
  const canSubmit = sandboxActive ? true : canWrite && !stale;
  const monthlyPreview =
    isWeekly && Number.isFinite(parsedNum) ? (parsedNum * 52) / 12 : parsedNum;

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !canSubmit) return;
    if (!amountReadOnly && (!Number.isFinite(parsedNum) || Math.abs(parsedNum) > 1000000000 ||
      Math.abs(parsedNum * 100 - Math.round(parsedNum * 100)) > 0.00002 ||
      ((target.kind === 'allowance' || target.kind === 'sharedBill') && parsedNum < 0))) {
      setError('Enter an amount with at most two decimal places. Allowances and shared bills must be zero or greater.');
      return;
    }
    const baseName = name.trim();
    const isExpense = target.kind === 'expense' || target.kind === 'addExpense';
    if (isExpense && /\(pay\b/i.test(baseName)) {
      setError('Use the payee buttons to add a reimbursement.');
      return;
    }
    if (isExpense && openedFrom.monthlyFirst && monthlyPayee(baseName, otherPeople) !== null) {
      setError('The sheet counts names anywhere in an expense as reimbursements. Remove the name and use the payee buttons.');
      return;
    }
    const proposedName = isExpense && baseName ? applyPayeeTag(baseName, payee) : baseName;
    // Keep the workbook's original "(pay ...)" casing on amount-only changes.
    const cleanName = target.kind === 'expense' &&
      proposedName === applyPayeeTag(target.item.name, detectPayeeName(target.item.name, otherPeople))
      ? target.item.name : proposedName;
    if (isExpense && openedFrom.monthlyFirst && cleanName && monthlyPayee(cleanName, otherPeople) !== payee) {
      setError('This label matches both payees. Use distinct names in the workbook before saving this reimbursement.');
      return;
    }
    if (['income', 'expense', 'addExpense', 'subItem', 'addSubItem'].includes(target.kind) && !cleanName) {
      setError('Enter a name for this entry.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await applyEdit((draft) => {
        if (target.kind === 'sharedBill') {
          draft.sharedBills[target.field] = parsedNum;
          return;
        }
        const p = draft.people[target.personIndex];
        if (target.kind === 'allowance') {
          p.monthlySpendingAllowance = parsedNum;
        } else if (target.kind === 'income') {
          const item = p.incomeItems.find((entry) => entry.id === target.item.id);
          if (item) {
            item.name = cleanName;
            if (!amountReadOnly) item.amount = parsedNum;
          }
        } else if (target.kind === 'expense' || target.kind === 'addExpense') {
          const fields = {
            name: cleanName,
            category: p.layout === 'compact' ? null : category,
            account: p.layout === 'detailed' ? account : null,
          };
          if (target.kind === 'expense') {
            const item = p.expenses.find((entry) => entry.id === target.item.id);
            if (item) {
              Object.assign(item, fields);
              applyExpenseAmountUpdate(item, amountState, amountReadOnly);
            }
          } else {
            const weeklyAmount = isWeekly ? parsedNum : null;
            const amount = isWeekly ? parsedNum * 52 / 12 : parsedNum;
            const amountFields = { weeklyAmount, amount, formula: weeklyAmount === null ? null : `=${weeklyAmount}*52/12` };
            p.expenses.push({ ...fields, ...amountFields, id: crypto.randomUUID(), row: -1, linked: false, linkedTarget: null });
          }
          if (fields.category && !p.categories.includes(fields.category)) p.categories.push(fields.category);
        } else {
          const list = target.section === 'insurance' ? p.insuranceItems : p[target.section];
          if (target.kind === 'addSubItem') {
            list.push({ id: crypto.randomUUID(), row: -1, name: cleanName, amount: parsedNum,
              ...(subscription && { account, excludedFromTransfers: false }) });
          } else {
            const item = list.find((entry) => entry.id === target.item.id);
            if (item) {
              item.name = cleanName;
              if (subscription) item.account = account;
              if (!amountReadOnly) item.amount = parsedNum;
            }
          }
        }
      }, openedFrom);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The save could not finish.');
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (saving || !canSubmit || amountReadOnly) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await applyEdit((draft) => {
        if (target.kind === 'expense') {
          const p = draft.people[target.personIndex];
          p.expenses = p.expenses.filter((item) => item.id !== target.item.id);
        } else if (target.kind === 'subItem') {
          const p = draft.people[target.personIndex];
          if (target.section === 'insurance') p.insuranceItems = p.insuranceItems.filter((item) => item.id !== target.item.id);
          else p[target.section] = p[target.section].filter((item) => item.id !== target.item.id);
        }
      }, openedFrom);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The deletion could not finish.');
      setSaving(false);
    }
  };

  const isExpenseForm = target.kind === 'expense' || target.kind === 'addExpense';
  const canDelete =
    !amountReadOnly && ((target.kind === 'expense' && !target.item.linked) || target.kind === 'subItem');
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
  const categoryOptions = !sandboxActive && person?.openSlots?.categories === 0 ? person.categories : Array.from(
    new Set([...(person?.categories || []), ...defaultCategories])
  );

  return (
    <ModalSheet titleId="edit-title" onClose={onClose} busy={saving}
      className="sheet-panel surface-card rounded-t-3xl md:rounded-3xl p-5 shadow-2xl">
        <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-3 md:hidden" />

        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 id="edit-title" className="text-base font-bold tracking-tight">{title}</h2>
            {sandboxActive && (
              <p className="text-[11px] font-medium text-amber-500 dark:text-amber-400">
                Temporary What-If scenario — won&apos;t save to sheet
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close editor"
            className="w-9 h-9 rounded-full surface-elevated flex items-center justify-center text-slate-400 hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <fieldset disabled={saving} className="space-y-4">
          {showNameField && (
            <div className="space-y-1.5">
              <label htmlFor="edit-name" className="text-xs font-medium text-slate-500 dark:text-slate-400">Name</label>
              <input
                id="edit-name"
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
              <label htmlFor="edit-amount" className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {target.kind === 'sharedBill' && target.subtitle
                  ? target.subtitle
                  : isWeekly
                  ? 'Weekly Amount ($/wk)'
                  : target.kind === 'subItem' || target.kind === 'addSubItem'
                  ? target.section === 'insurance' || subscription
                    ? 'Monthly Amount ($)'
                    : 'Annual Amount ($/yr)'
                  : 'Monthly Amount ($)'}
              </label>
              {isExpenseForm && !amountReadOnly && (
                <div className="inline-flex p-0.5 rounded-xl surface-elevated text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAmountState((current) => switchExpenseUnitState(current, false))}
                    className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                      !isWeekly ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmountState((current) => switchExpenseUnitState(current, true))}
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
              id="edit-amount"
              type="number"
              readOnly={amountReadOnly}
              required={!amountReadOnly}
              step="0.01"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => setAmountState((current) => editExpenseAmountState(current, e.target.value))}
              placeholder="0.00"
              className="w-full rounded-2xl surface-elevated px-4 py-3 text-lg font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            />
            {!amountReadOnly && target.kind !== 'allowance' && target.kind !== 'sharedBill' && (
              <button type="button" aria-label="Change amount sign" className="surface-elevated text-xs px-2 py-1 rounded-lg"
                onClick={() => setAmountState((current) => editExpenseAmountState(
                  current,
                  current.amountStr.startsWith('-') ? current.amountStr.slice(1) : current.amountStr ? '-' + current.amountStr : ''
                ))}>±</button>
            )}
            {amountReadOnly && <p className="text-xs">The spreadsheet controls this amount.</p>}
            {isWeekly && Number.isFinite(parsedNum) && (
              <p className="text-xs text-sky-500 dark:text-sky-400 tabular-nums">
                {sandboxActive ? 'Uses formula' : 'Saves as formula'}{' '}
                <code className="font-mono">={parsedNum}*52/12</code> ({fmtCurrency(monthlyPreview)}/mo)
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
          {(isExpenseForm || subscription) && person?.layout === 'detailed' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Bank Account Bucket
              </label>
              <div className="flex flex-wrap gap-2">
                {((openedFrom.monthlyFirst ? ['Mortgage', 'Tax', 'Savings'] : ['Mortgage', 'Tax']) as AccountType[]).map((acct) => (
                  <button
                    key={acct}
                    type="button"
                    onClick={() => setAccount(acct)}
                    className={`flex-1 px-2 min-h-[44px] rounded-2xl text-sm font-semibold transition cursor-pointer ${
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
                Payee for reimbursement
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setPayee(null)}
                  aria-pressed={payee === null}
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
                    onClick={() => setPayee(other)}
                    aria-pressed={payee === other}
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

          {target.kind === 'subItem' && target.item.excludedFromTransfers && (
            <p className="text-xs text-amber-600 dark:text-amber-300">This row is outside the sheet’s account transfer formulas.</p>
          )}
          {confirmDelete && (target.kind === 'expense' || target.kind === 'subItem') && target.item.chargeDate && (
            <p className="text-xs">Deleting this entry will also clear its charge date ({target.item.chargeDate}).</p>
          )}
          {stale && <p role="status" className="text-xs">The sheet changed. Reopen this editor from the current budget.</p>}
          {error && !stale && (
            <div role="alert" className="rounded-2xl bg-rose-500/12 border border-rose-500/25 px-3.5 py-2 text-xs text-rose-500 dark:text-rose-300">
              {error}
            </div>
          )}

          {!sandboxActive && syncNotice && <p role="status" className="text-xs">{syncNotice}</p>}
          {!sandboxActive && (syncStatus === 'unknown' || syncStatus === 'error') && (
            <button type="button" className="underline text-sm" onClick={async () => {
              const result = await refreshNow();
              if (result === 'committed') onClose();
              else if (result) setError(null);
            }}>
              {syncStatus === 'unknown' ? 'Check previous save' : 'Refresh sheet'}
            </button>
          )}
          <div className="flex items-center gap-2 pt-2">
            {canDelete && (
              <button
                type="button"
                disabled={saving || !canSubmit}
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
              disabled={saving || !canSubmit}
              className="flex-1 min-h-[48px] rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {sandboxActive ? 'Apply to Scenario' : config?.mode === 'demo' ? 'Apply to demo' : 'Save to Sheet'}
            </button>
          </div>
          </fieldset>
        </form>
    </ModalSheet>
  );
};
