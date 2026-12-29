import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { EXPENSE_SOURCE_META, EXPENSE_SOURCE_ORDER } from '../../engine/categorizer';
import type { AccountType, ComputedBudget, ExpenseSource, MonthlyExpenseEntry } from '../../engine/types';
import { useBudget } from '../../store/budgetStore';
import { ModalSheet } from '../layout/ModalSheet';
import { fmtCurrency, fmtWholeOrCents, getCategoryStyle, PERSON_ACCENTS } from '../../utils/format';
import type { EditorTarget } from '../editors/EditBottomSheet';

interface SearchFilterModalProps {
  open: boolean;
  onClose: () => void;
  onSelectEdit: (target: EditorTarget) => void;
}

export interface SearchRow {
  personIndex: number;
  personName: string;
  expense: MonthlyExpenseEntry;
}

export interface SearchFilters {
  query: string;
  personFilter: number | null;
  categoryFilter: string | null;
  accountFilter: AccountType | null;
  payeeFilter: string | null;
  sourceFilter: ExpenseSource | null;
}

export function buildSearchRows(computed: ComputedBudget | null): SearchRow[] {
  if (!computed) return [];
  const rows: SearchRow[] = [];
  computed.people.forEach((p) => {
    p.monthlyExpenses.forEach((exp) => {
      rows.push({ personIndex: p.index, personName: p.name, expense: exp });
    });
  });
  return rows;
}

export function filterSearchRows(rows: SearchRow[], filters: SearchFilters): SearchRow[] {
  const q = filters.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (filters.personFilter !== null && r.personIndex !== filters.personFilter) return false;
    if (filters.categoryFilter && r.expense.category !== filters.categoryFilter) return false;
    if (filters.accountFilter && r.expense.account !== filters.accountFilter) return false;
    if (filters.payeeFilter && r.expense.payeeName !== filters.payeeFilter) return false;
    if (filters.sourceFilter && r.expense.source !== filters.sourceFilter) return false;
    if (q) {
      const sourceMeta = EXPENSE_SOURCE_META[r.expense.source];
      const matchesSource =
        sourceMeta.label.toLowerCase().includes(q) ||
        (sourceMeta.badge || '').toLowerCase().includes(q);
      if (
        !r.expense.name.toLowerCase().includes(q) &&
        !(r.expense.category || '').toLowerCase().includes(q) &&
        !(r.expense.payeeName || '').toLowerCase().includes(q) &&
        !r.personName.toLowerCase().includes(q) &&
        !matchesSource
      ) {
        return false;
      }
    }
    return true;
  });
}

export const SearchFilterModal: React.FC<SearchFilterModalProps> = ({
  open,
  onClose,
  onSelectEdit,
}) => {
  const { activeComputed, activeDoc, setActiveTab } = useBudget();
  const [query, setQuery] = useState('');
  const [personFilter, setPersonFilter] = useState<number | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [accountFilter, setAccountFilter] = useState<AccountType | null>(null);
  const [payeeFilter, setPayeeFilter] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<ExpenseSource | null>(null);

  const allRows = useMemo<SearchRow[]>(() => buildSearchRows(activeComputed), [activeComputed]);

  const availableSources = useMemo(
    () => EXPENSE_SOURCE_ORDER.filter((src) => allRows.some((r) => r.expense.source === src)),
    [allRows]
  );
  const hasBrokenOutSources = availableSources.some((src) => src !== 'monthly');

  const allCategories = useMemo(() => {
    const s = new Set<string>();
    allRows.forEach((r) => {
      if (r.expense.category) s.add(r.expense.category);
    });
    return Array.from(s).sort();
  }, [allRows]);

  const filtered = useMemo(
    () =>
      filterSearchRows(allRows, {
        query,
        personFilter,
        categoryFilter,
        accountFilter,
        payeeFilter,
        sourceFilter,
      }),
    [allRows, query, personFilter, categoryFilter, accountFilter, payeeFilter, sourceFilter]
  );

  const filteredTotal = useMemo(
    () => filtered.reduce((acc, r) => acc + r.expense.computedAmount, 0),
    [filtered]
  );

  if (!open || !activeDoc || !activeComputed) return null;

  const hasFilters =
    query.trim() !== '' ||
    personFilter !== null ||
    categoryFilter !== null ||
    accountFilter !== null ||
    payeeFilter !== null ||
    sourceFilter !== null;

  return (
    <ModalSheet titleId="search-title" onClose={onClose}
      className="sheet-panel sheet-panel-wide surface-card rounded-t-3xl md:rounded-3xl p-4 flex flex-col gap-3 shadow-2xl">
        <h2 id="search-title" className="sr-only">Search and filter expenses</h2>
        {/* Search Input */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search expenses, categories, or payees"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search expenses, categories, payees…"
              className="w-full rounded-2xl surface-elevated pl-10 pr-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="w-10 h-10 rounded-2xl surface-elevated flex items-center justify-center text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Chips */}
        <div className="space-y-2">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {activeDoc.people.map((p) => (
              <button
                key={p.index}
                type="button"
                onClick={() => setPersonFilter(personFilter === p.index ? null : p.index)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  personFilter === p.index
                    ? 'bg-sky-500 text-slate-950'
                    : 'surface-elevated text-slate-600 dark:text-slate-300'
                }`}
              >
                {p.name}
              </button>
            ))}
            <span className="w-px bg-slate-300 dark:bg-slate-700 mx-1 my-1 shrink-0" />
            {activeDoc.people.map((p) => (
              <button
                key={`pay-${p.index}`}
                type="button"
                onClick={() => setPayeeFilter(payeeFilter === p.name ? null : p.name)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  payeeFilter === p.name
                    ? 'bg-violet-500 text-white'
                    : 'surface-elevated text-slate-600 dark:text-slate-300'
                }`}
              >
                Pay {p.name}
              </button>
            ))}
            <span className="w-px bg-slate-300 dark:bg-slate-700 mx-1 my-1 shrink-0" />
            {((activeDoc.monthlyFirst ? ['Mortgage', 'Tax', 'Savings'] : ['Mortgage', 'Tax']) as AccountType[]).map((acct) => (
              <button
                key={acct}
                type="button"
                onClick={() => setAccountFilter(accountFilter === acct ? null : acct)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  accountFilter === acct
                    ? 'bg-emerald-500 text-slate-950'
                    : 'surface-elevated text-slate-600 dark:text-slate-300'
                }`}
              >
                {acct} Acct
              </button>
            ))}
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {allCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(categoryFilter === cat ? null : cat)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300 ring-1 ring-sky-500/40'
                    : 'surface-elevated text-slate-500 dark:text-slate-400'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {hasBrokenOutSources && (
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {availableSources.map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(sourceFilter === src ? null : src)}
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                    sourceFilter === src
                      ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300 ring-1 ring-amber-500/40'
                      : 'surface-elevated text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {EXPENSE_SOURCE_META[src].label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Summary strip */}
        <div className="flex items-center justify-between text-xs px-1">
          <span className="text-slate-500 dark:text-slate-400">
            {filtered.length} item{filtered.length === 1 ? '' : 's'} ·{' '}
            <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
              {fmtCurrency(filteredTotal)}/mo
            </strong>
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setPersonFilter(null);
                setCategoryFilter(null);
                setAccountFilter(null);
                setPayeeFilter(null);
                setSourceFilter(null);
              }}
              className="text-sky-500 dark:text-sky-400 font-medium cursor-pointer"
            >
              Reset all
            </button>
          )}
        </div>

        {/* Results */}
        <div className="overflow-y-auto flex-1 space-y-1.5 pr-0.5">
          {filtered.map((row) => {
            const accent = PERSON_ACCENTS[row.personIndex] || PERSON_ACCENTS[0];
            const catStyle = getCategoryStyle(row.expense.category);
            const sourceMeta = EXPENSE_SOURCE_META[row.expense.source];
            return (
              <button
                key={`${row.personIndex}-${row.expense.source}-${row.expense.id}`}
                type="button"
                onClick={() => {
                  onClose();
                  if (row.expense.rawSubItem && row.expense.source !== 'monthly') {
                    onSelectEdit({
                      kind: 'subItem',
                      section: row.expense.source,
                      item: row.expense.rawSubItem,
                      personIndex: row.personIndex,
                      sectionLabel: sourceMeta.sectionLabel,
                    });
                  } else if (row.expense.linked) {
                    setActiveTab('household');
                  } else if (row.expense.rawExpense) {
                    onSelectEdit({
                      kind: 'expense',
                      personIndex: row.personIndex,
                      item: row.expense.rawExpense,
                    });
                  }
                }}
                className="w-full text-left px-3.5 py-2.5 rounded-2xl surface-elevated hover:border-sky-500/35 flex items-center justify-between gap-3 transition cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{row.expense.name}</div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md border ${accent.bgSoft}`}>
                      {row.personName}
                    </span>
                    {row.expense.category && (
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-md ${catStyle.pill}`}>
                        {row.expense.category}
                      </span>
                    )}
                    {sourceMeta.badge && (
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded-md ${sourceMeta.pill}`}>
                        {sourceMeta.badge}
                      </span>
                    )}
                    {row.expense.account && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-500/15 text-slate-500 dark:text-slate-300">
                        {row.expense.account}
                      </span>
                    )}
                    {row.expense.payeeName && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-600 dark:text-violet-300">
                        → {row.expense.payeeName}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`text-sm font-bold tabular-nums ${
                      row.expense.computedAmount < 0 ? 'text-emerald-500 dark:text-emerald-400' : ''
                    }`}
                  >
                    {fmtCurrency(row.expense.computedAmount)}
                  </div>
                  {row.expense.weeklyAmount !== null && (
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {fmtCurrency(row.expense.weeklyAmount, 0)}/wk
                    </div>
                  )}
                  {row.expense.annualAmount !== null && (
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {fmtWholeOrCents(row.expense.annualAmount)}/yr
                    </div>
                  )}
                </div>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching expenses found.
            </div>
          )}
        </div>
    </ModalSheet>
  );
};
