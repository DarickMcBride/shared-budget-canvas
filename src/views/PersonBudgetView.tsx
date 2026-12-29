import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Edit3,
  Link2,
  Plus,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { CategoryCharts } from '../components/charts/CategoryCharts';
import type { EditorTarget } from '../components/editors/EditBottomSheet';
import { categorizeSubItem, EXPENSE_SOURCE_META, EXPENSE_SOURCE_ORDER } from '../engine/categorizer';
import type { ExpenseSource, MonthlyExpenseEntry, SubSectionType } from '../engine/types';
import { useBudget } from '../store/budgetStore';
import { fmtCurrency, fmtPercent, fmtWholeOrCents, getCategoryStyle, PERSON_ACCENTS } from '../utils/format';

interface PersonBudgetViewProps {
  personIndex: number;
  onOpenEditor: (target: EditorTarget) => void;
}

export const PersonBudgetView: React.FC<PersonBudgetViewProps> = ({
  personIndex,
  onOpenEditor,
}) => {
  const { activeDoc, activeComputed, setActiveTab, sandboxActive } = useBudget();
  const [cadence, setCadence] = useState<'monthly' | 'weekly' | 'biweekly'>('monthly');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedSource, setSelectedSource] = useState<ExpenseSource | 'all'>('all');
  const [openSection, setOpenSection] = useState<SubSectionType | null>('insurance');

  if (!activeDoc || !activeComputed) return null;
  const rawPerson = activeDoc.people[personIndex];
  const person = activeComputed.people[personIndex];
  if (!rawPerson || !person) return null;

  const excluded = rawPerson.monthlySubscriptions.filter((item) => item.excludedFromTransfers);
  const full = (section: SubSectionType | 'expenses', items: { row: number }[]) => {
    if (sandboxActive) return false;
    const count = rawPerson.openSlots?.[section];
    return count !== undefined && count <= items.filter((item) => item.row < 0).length;
  };
  const accent = PERSON_ACCENTS[personIndex] || PERSON_ACCENTS[0];

  const availableSources = EXPENSE_SOURCE_ORDER.filter((src) =>
    person.monthlyExpenses.some((e) => e.source === src)
  );
  const hasBrokenOutSources = availableSources.some((src) => src !== 'monthly');
  const activeSource: ExpenseSource | 'all' =
    selectedSource === 'all' || availableSources.includes(selectedSource) ? selectedSource : 'all';

  const categoryScopedExpenses = selectedCategory
    ? person.monthlyExpenses.filter((e) => e.category === selectedCategory)
    : person.monthlyExpenses;
  const filteredExpenses =
    activeSource === 'all'
      ? categoryScopedExpenses
      : categoryScopedExpenses.filter((e) => e.source === activeSource);
  const filteredTotal = filteredExpenses.reduce((acc, e) => acc + e.computedAmount, 0);
  const isFiltered = selectedCategory !== null || activeSource !== 'all';

  const addTargetSection: SubSectionType | 'expenses' =
    activeSource === 'all' || activeSource === 'monthly' ? 'expenses' : activeSource;
  const addTargetItems =
    addTargetSection === 'expenses'
      ? rawPerson.expenses
      : addTargetSection === 'insurance'
      ? rawPerson.insuranceItems
      : rawPerson[addTargetSection];
  const addTargetFull = full(addTargetSection, addTargetItems);

  const groupedExpenses = (() => {
    if (person.layout === 'compact') return null;
    const groups = new Map<string, MonthlyExpenseEntry[]>();
    for (const exp of filteredExpenses) {
      const key = exp.category ?? 'Uncategorized';
      const list = groups.get(key);
      if (list) list.push(exp);
      else groups.set(key, [exp]);
    }
    return Array.from(groups.entries())
      .map(([category, items]) => {
        const sorted = [...items].sort((a, b) => b.computedAmount - a.computedAmount);
        const total = sorted.reduce((acc, item) => acc + item.computedAmount, 0);
        return { category, items: sorted, total };
      })
      .sort((a, b) => b.total - a.total);
  })();

  const leftOverDisplay =
    cadence === 'monthly'
      ? person.leftOver
      : cadence === 'weekly'
      ? person.weeklyMoney
      : person.biweeklyMoney;

  const afterAllowanceDisplay =
    person.leftOverAfterAllowance !== null
      ? cadence === 'monthly'
        ? person.leftOverAfterAllowance
        : cadence === 'weekly'
        ? person.weeklyAfterAllowance || 0
        : person.biweeklyAfterAllowance || 0
      : null;

  const hasDetailedAllowance = person.layout === 'detailed' && afterAllowanceDisplay !== null;
  const allowanceDecimals = (person.monthlySpendingAllowance || 0) % 1 === 0 ? 0 : 2;
  const showIncomeSources = person.layout !== 'compact' && rawPerson.incomeItems.length > 1;
  const showAside = person.layout === 'detailed' || showIncomeSources;

  const combinedDisplay =
    cadence === 'monthly'
      ? activeComputed.combined.leftOver
      : cadence === 'weekly'
      ? activeComputed.combined.weekly
      : activeComputed.combined.biweekly;

  const renderCollapsibleSubSection = (
    section: SubSectionType,
    title: string,
    totalLabel: string,
    monthlyEquiv: number | null
  ) => {
    const items = section === 'insurance' ? rawPerson.insuranceItems : rawPerson[section];
    const isOpen = openSection === section;
    return (
      <div id={section} className="surface-card rounded-3xl overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenSection(isOpen ? null : section)}
          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            {isOpen ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{title}</div>
              {monthlyEquiv !== null && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {fmtCurrency(monthlyEquiv)}/mo reserve
                </div>
              )}
            </div>
          </div>
          <span className="text-sm font-bold tabular-nums shrink-0">{totalLabel}</span>
        </button>

        {isOpen && (
          <div className="px-4 sm:px-5 pb-4 space-y-1.5 border-t border-slate-200/70 dark:border-slate-800/80 pt-3">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  onOpenEditor({
                    kind: 'subItem',
                    personIndex,
                    section,
                    item,
                    sectionLabel: title,
                  })
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-2xl surface-elevated hover:border-sky-500/40 flex items-center justify-between gap-2 text-xs sm:text-sm transition cursor-pointer"
              >
                <span className="min-w-0 text-left">
                  <span className="block break-words text-slate-700 dark:text-slate-200">{item.name}</span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {[
                      categorizeSubItem(item.name, section, rawPerson.categories),
                      item.account,
                      item.chargeDate,
                      monthlyEquiv !== null && fmtCurrency(item.amount / 12) + '/mo',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span
                  className={`font-semibold tabular-nums shrink-0 flex items-center gap-1.5 ${
                    item.amount < 0 ? 'text-emerald-500 dark:text-emerald-400' : ''
                  }`}
                >
                  {fmtCurrency(item.amount)}
                  <Edit3 className="w-3 h-3 text-slate-400" />
                </span>
              </button>
            ))}
            {full(section, items) ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Section full. Add a blank row in Sheets to make room.</p>
            ) : <button
              type="button"
              onClick={() =>
                onOpenEditor({ kind: 'addSubItem', personIndex, section, sectionLabel: title })
              }
              className="w-full min-h-[40px] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-sky-500 dark:text-sky-400 flex items-center justify-center gap-1.5 hover:bg-sky-500/5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add {title.replace(/s$/, '')}
            </button>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Person Header & Cadence Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={`w-3 h-3 rounded-full ${accent.dot}`} />
          <h2 className="text-lg sm:text-xl font-bold tracking-tight">{person.name}&apos;s Budget</h2>
        </div>
        {person.layout !== 'compact' && (
          <div className="inline-flex p-1 rounded-xl surface-card text-xs font-semibold">
            {(['monthly', 'weekly', 'biweekly'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCadence(c)}
                className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                  cadence === c ? 'bg-sky-500 text-slate-950' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {c === 'monthly' ? 'Monthly' : c === 'weekly' ? 'Weekly' : 'Biweekly'}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Hero KPI Grid */}
      <section className={`grid grid-cols-2 ${hasDetailedAllowance ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-3`}>
        {rawPerson.incomeItems.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const firstInc = rawPerson.incomeItems[0];
              if (firstInc) onOpenEditor({ kind: 'income', personIndex, item: firstInc });
            }}
            className="text-left surface-card hover:border-sky-500/40 rounded-3xl p-4 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Total Income</span>
              <Edit3 className="w-3.5 h-3.5" />
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1.5">
              {fmtCurrency(person.totalIncome, 0)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
              {rawPerson.incomeItems.map((i) => `${i.name} ${fmtCurrency(i.amount, 0)}`).join(' + ')}
            </div>
          </button>
        )}

        <div className="surface-card rounded-3xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Expenses</div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums mt-1.5">
            {fmtCurrency(person.totalExpenses)}
          </div>
          {person.totalIncome > 0 && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {fmtPercent(person.expenseRatio)} of income
            </div>
          )}
        </div>

        {person.layout !== 'compact' && (
          <div className="surface-card rounded-3xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Left Over ({cadence === 'monthly' ? 'Mo' : cadence === 'weekly' ? 'Wk' : '2Wk'})
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-emerald-500 dark:text-emerald-400 mt-1.5">
              {fmtCurrency(leftOverDisplay)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {fmtCurrency(person.weeklyMoney)}/wk · {fmtCurrency(person.biweeklyMoney)}/2wk
            </div>
          </div>
        )}

        {/* Layout-specific Hero Cards */}
        {person.layout !== 'compact' && afterAllowanceDisplay !== null && (
          <button
            type="button"
            onClick={() =>
              onOpenEditor({
                kind: 'allowance',
                personIndex,
                amount: rawPerson.monthlySpendingAllowance || 0,
              })
            }
            className="text-left surface-card hover:border-violet-500/40 rounded-3xl p-4 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>After Allowance</span>
              <Edit3 className="w-3.5 h-3.5" />
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-violet-500 dark:text-violet-400 mt-1.5">
              {fmtCurrency(afterAllowanceDisplay)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              Allowance: {fmtCurrency(person.monthlySpendingAllowance || 0, allowanceDecimals)}/mo
            </div>
          </button>
        )}

        {person.layout === 'detailed' && (
          <div className={`surface-card rounded-3xl p-4 ${hasDetailedAllowance ? 'col-span-2 lg:col-span-1' : ''}`}>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Combined Left Over{activeDoc.monthlyFirst && ' After Allowance'}
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-sky-500 dark:text-sky-400 mt-1.5">
              {fmtCurrency(combinedDisplay)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {activeDoc.people[0]?.name} + {activeDoc.people[1]?.name}
            </div>
          </div>
        )}

        {person.layout === 'compact' && (
          <div className="surface-card rounded-3xl p-4 col-span-1 lg:col-span-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-semibold">Sub-Totals Owed</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(person.owedByTarget).map(([targetName, amt]) => (
                <div
                  key={targetName}
                  className="px-3 py-1.5 rounded-xl surface-elevated text-xs tabular-nums"
                >
                  Owes <strong>{targetName}</strong>: <strong className="text-sky-500 dark:text-sky-300">{fmtCurrency(amt)}</strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Detailed Layout: Account Transfer Splits + Secondary Income Items */}
      {person.layout === 'detailed' && (
        <section className={`grid gap-3 ${activeDoc.monthlyFirst ? 'sm:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'}`}>
          <div className="surface-card rounded-3xl p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Add to Mortgage Account</div>
              <div className="text-lg font-bold tabular-nums mt-0.5">
                {fmtCurrency(person.addToMortgageAccount || 0)}
              </div>
              <div className="text-[11px] text-slate-400">Includes −Gas/PGE offset</div>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-300 text-xs font-semibold">
              Mortgage
            </span>
          </div>

          <div className="surface-card rounded-3xl p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Add to Tax Account</div>
              <div className="text-lg font-bold tabular-nums mt-0.5">
                {fmtCurrency(person.addToTaxAccount || 0)}
              </div>
              <div className="text-[11px] text-slate-400">Includes +Gas/PGE offset</div>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300 text-xs font-semibold">
              Tax
            </span>
          </div>

          {person.addToSavingsAccount !== null && (
            <div className="surface-card rounded-3xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Add to Savings Account</div>
              <div className="text-lg font-bold tabular-nums mt-0.5">{fmtCurrency(person.addToSavingsAccount)}</div>
              <div className="text-[11px] text-slate-400">Includes annual reserves</div>
            </div>
          )}
          <div className="surface-card rounded-3xl p-4 flex flex-col justify-between gap-2">
            <div className="text-xs text-slate-500 dark:text-slate-400">Sub-Totals Owed</div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(person.owedByTarget).map(([targetName, amt]) => (
                <span
                  key={targetName}
                  className="text-xs px-2.5 py-1 rounded-xl surface-elevated tabular-nums"
                >
                  → {targetName}: <strong>{fmtCurrency(amt)}</strong>
                </span>
              ))}
            </div>
          </div>
          {activeDoc.monthlyFirst && (
            <div className="col-span-full surface-card rounded-2xl px-4 py-3 text-xs space-y-2">
              <div className="flex justify-between gap-2">
                <span>Monthly transfers · rounded per account</span>
                <strong>{fmtCurrency(person.totalTransfers ?? 0)}</strong>
              </div>
              {excluded.map((item) => (
                <p key={item.id} className="text-amber-700 dark:text-amber-300">
                  {item.name} ({fmtCurrency(item.amount)}) is in expenses but outside the sheet’s transfer formulas.
                </p>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Charts (for layouts with categories) */}
      {person.categoryBreakdown.length > 0 && (
        <CategoryCharts
          person={person}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
        />
      )}

      {/* Monthly Expenses List + Collapsible Yearly/Insurance side-by-side on desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section
          className={`${
            showAside ? 'lg:col-span-8' : 'lg:col-span-12'
          } surface-card rounded-3xl p-4 sm:p-5 space-y-3`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold tracking-tight">
                  Monthly Expenses
                  {selectedCategory ? ` · ${selectedCategory}` : ''}
                  {activeSource !== 'all' ? ` · ${EXPENSE_SOURCE_META[activeSource].label}` : ''}
                </h3>
                {isFiltered && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory(null);
                      setSelectedSource('all');
                    }}
                    className="text-xs font-medium text-sky-500 dark:text-sky-400 px-2 py-0.5 rounded-lg hover:bg-sky-500/10 cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {filteredExpenses.length} {filteredExpenses.length === 1 ? 'item' : 'items'}
                {isFiltered ? ` · ${fmtCurrency(filteredTotal)}/mo` : ''}
                {' · '}
                {addTargetFull
                  ? addTargetSection === 'expenses'
                    ? 'Add a blank row in Sheets for new expenses'
                    : 'Section full in Sheets'
                  : 'Tap an item to edit'}
              </p>
            </div>
            {!addTargetFull && (
              <button
                type="button"
                onClick={() => {
                  if (addTargetSection === 'expenses') {
                    onOpenEditor({ kind: 'addExpense', personIndex });
                  } else {
                    onOpenEditor({
                      kind: 'addSubItem',
                      personIndex,
                      section: addTargetSection,
                      sectionLabel: EXPENSE_SOURCE_META[addTargetSection].sectionLabel,
                    });
                  }
                }}
                className="min-h-[38px] px-3.5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            )}
          </div>

          {hasBrokenOutSources && (
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5" role="group" aria-label="Filter monthly expenses by source">
              <button
                type="button"
                aria-pressed={activeSource === 'all'}
                onClick={() => setSelectedSource('all')}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer tabular-nums ${
                  activeSource === 'all'
                    ? 'bg-sky-500 text-slate-950'
                    : 'surface-elevated text-slate-600 dark:text-slate-300'
                }`}
              >
                All ({categoryScopedExpenses.length})
              </button>
              {availableSources.map((src) => {
                const count = categoryScopedExpenses.filter((e) => e.source === src).length;
                const isSelected = activeSource === src;
                return (
                  <button
                    key={src}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedSource(isSelected ? 'all' : src)}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer tabular-nums ${
                      isSelected
                        ? 'bg-sky-500 text-slate-950'
                        : 'surface-elevated text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {EXPENSE_SOURCE_META[src].label} ({count})
                  </button>
                );
              })}
            </div>
          )}

          {filteredExpenses.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm text-slate-500 dark:text-slate-400">No expenses match this filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory(null);
                  setSelectedSource('all');
                }}
                className="text-xs font-semibold text-sky-500 dark:text-sky-400 px-3 py-1.5 rounded-xl hover:bg-sky-500/10 cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : groupedExpenses ? (
            <div className="space-y-4">
              {groupedExpenses.map((group) => {
                const groupStyle = getCategoryStyle(group.category);
                return (
                  <div key={group.category} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: groupStyle.hex }}
                        />
                        <span className="text-xs font-semibold tracking-tight truncate">
                          {group.category}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                        </span>
                      </div>
                      <span className="text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                        {fmtCurrency(group.total)}/mo
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {group.items.map((exp) => {
                        const catStyle = getCategoryStyle(exp.category);
                        const sourceMeta = EXPENSE_SOURCE_META[exp.source];
                        return (
                          <button
                            key={`${exp.source}-${exp.id}`}
                            type="button"
                            onClick={() => {
                              if (exp.rawSubItem && exp.source !== 'monthly') {
                                onOpenEditor({
                                  kind: 'subItem',
                                  personIndex,
                                  section: exp.source,
                                  item: exp.rawSubItem,
                                  sectionLabel: sourceMeta.sectionLabel,
                                });
                              } else if (exp.linked) {
                                setActiveTab('household');
                              } else if (exp.rawExpense) {
                                onOpenEditor({ kind: 'expense', personIndex, item: exp.rawExpense });
                              }
                            }}
                            className="w-full min-h-[54px] px-3.5 py-2.5 rounded-2xl surface-elevated hover:border-sky-500/40 flex items-center justify-between gap-3 text-left transition cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-medium truncate">{exp.name}</span>
                                {exp.linked && (
                                  <Link2 className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-label="Linked formula" />
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                {exp.chargeDate && (
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {exp.chargeDate}
                                  </span>
                                )}
                                {exp.category && (
                                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded-md ${catStyle.pill}`}>
                                    {exp.category}
                                  </span>
                                )}
                                {sourceMeta.badge && (
                                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded-md ${sourceMeta.pill}`}>
                                    {sourceMeta.badge}
                                  </span>
                                )}
                                {exp.account && (
                                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-500/15 text-slate-500 dark:text-slate-300">
                                    {exp.account}
                                  </span>
                                )}
                                {exp.payeeName && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-600 dark:text-violet-300">
                                    → {exp.payeeName}
                                  </span>
                                )}
                                {exp.weeklyAmount !== null && (
                                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 tabular-nums">
                                    {fmtCurrency(exp.weeklyAmount, 0)}/wk
                                  </span>
                                )}
                                {exp.annualAmount !== null && (
                                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300 tabular-nums">
                                    {fmtWholeOrCents(exp.annualAmount)}/yr
                                  </span>
                                )}
                                {exp.excludedFromTransfers && (
                                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                    Outside transfers
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div
                                className={`text-sm font-bold tabular-nums ${
                                  exp.computedAmount < 0 ? 'text-emerald-500 dark:text-emerald-400' : ''
                                }`}
                              >
                                {fmtCurrency(exp.computedAmount)}
                              </div>
                              {person.totalIncome > 0 && (
                                <div className="text-[10px] text-slate-400 tabular-nums">
                                  {fmtPercent(exp.percentOfIncome)}
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredExpenses.map((exp) => (
                <button
                  key={`${exp.source}-${exp.id}`}
                  type="button"
                  onClick={() => {
                    if (exp.linked) {
                      setActiveTab('household');
                    } else if (exp.rawExpense) {
                      onOpenEditor({ kind: 'expense', personIndex, item: exp.rawExpense });
                    }
                  }}
                  className="w-full min-h-[54px] px-3.5 py-2.5 rounded-2xl surface-elevated hover:border-sky-500/40 flex items-center justify-between gap-3 text-left transition cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium truncate">{exp.name}</span>
                      {exp.linked && (
                        <Link2 className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-label="Linked formula" />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {exp.chargeDate && <span className="text-[11px] text-slate-500 dark:text-slate-400">{exp.chargeDate}</span>}
                      {exp.payeeName && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-600 dark:text-violet-300">
                          → {exp.payeeName}
                        </span>
                      )}
                      {exp.weeklyAmount !== null && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 tabular-nums">
                          {fmtCurrency(exp.weeklyAmount, 0)}/wk
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-sm font-bold tabular-nums ${
                        exp.computedAmount < 0 ? 'text-emerald-500 dark:text-emerald-400' : ''
                      }`}
                    >
                      {fmtCurrency(exp.computedAmount)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Sidebar: Income Sources (when multiple) and Detailed Breakdowns */}
        {showAside && (
          <aside className="lg:col-span-4 space-y-3">
            {showIncomeSources && (
              <div className="surface-card rounded-3xl p-4 space-y-2">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  Income Sources
                </div>
                {rawPerson.incomeItems.map((inc) => (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => onOpenEditor({ kind: 'income', personIndex, item: inc })}
                    className="w-full min-h-[42px] px-3 py-2 rounded-2xl surface-elevated hover:border-sky-500/40 flex items-center justify-between gap-2 text-xs sm:text-sm cursor-pointer"
                  >
                    <span className="truncate text-left">{inc.name}</span>
                    <span className="font-semibold tabular-nums flex items-center gap-1.5 shrink-0">
                      {fmtCurrency(inc.amount)}
                      <Edit3 className="w-3 h-3 text-slate-400" />
                    </span>
                  </button>
                ))}
              </div>
            )}

            {person.layout === 'detailed' && (
              <>
                {renderCollapsibleSubSection(
                  'insurance',
                  'Auto Insurance Breakdown',
                  `${fmtCurrency(person.totalInsurance)}/mo`,
                  null
                )}
                {activeDoc.monthlyFirst && renderCollapsibleSubSection(
                  'monthlySubscriptions',
                  'Monthly Subscriptions',
                  `${fmtCurrency(person.monthlySubsTotal)}/mo`,
                  null
                )}
                {renderCollapsibleSubSection(
                  'yearlySubscriptions',
                  'Yearly Subscriptions',
                  `${fmtCurrency(person.yearlySubsTotal, 0)}/yr`,
                  person.yearlySubsMonthly
                )}
                {renderCollapsibleSubSection(
                  'yearlyBills',
                  'Yearly Bills',
                  `${fmtCurrency(person.yearlyBillsTotal, 0)}/yr`,
                  person.yearlyBillsMonthly
                )}

                <div className="rounded-2xl bg-sky-500/8 border border-sky-500/20 px-3.5 py-2.5 text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <span>
                    Editing breakdown items updates <strong>Monthly Expenses</strong>, categories, and settlements automatically.
                  </span>
                </div>
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};
