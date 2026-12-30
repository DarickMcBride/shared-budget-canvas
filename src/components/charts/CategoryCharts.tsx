import React from 'react';
import type { ComputedPersonBudget } from '../../engine/types';
import { fmtCurrency, fmtPercent, getCategoryStyle } from '../../utils/format';

interface CategoryChartsProps {
  person: ComputedPersonBudget;
  selectedCategory: string | null;
  onSelectCategory: (category: string | null) => void;
}

export function formatSpentLabel(spentRatio: number): string {
  if (spentRatio <= 1) return fmtPercent(spentRatio, 0);
  if (Math.round(spentRatio * 100) > 100) return fmtPercent(spentRatio, 0);
  const oneDecimal = fmtPercent(spentRatio, 1);
  return oneDecimal === '100.0%' ? '>100%' : oneDecimal;
}

export const CategoryCharts: React.FC<CategoryChartsProps> = ({
  person,
  selectedCategory,
  onSelectCategory,
}) => {
  const hasIncome = person.totalIncome > 0;
  const spentRatio = hasIncome ? person.totalExpenses / person.totalIncome : 0;
  const ringRatio = hasIncome ? Math.min(1, Math.max(0, spentRatio)) : 1;
  const overspent = hasIncome && spentRatio > 1;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const spentStroke = circumference * ringRatio;
  const spentLabel = formatSpentLabel(spentRatio);

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
      {/* Income Allocation Donut */}
      {hasIncome && (
        <div className="md:col-span-5 surface-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between">
          <div className="mb-2">
            <h3 className="text-sm font-semibold tracking-tight">Income Allocation</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Expenses vs. money left over
            </p>
          </div>
          <div className="flex items-center gap-4 my-auto py-1">
            <div className="relative w-28 h-28 shrink-0">
              <svg viewBox="0 0 112 112" className="w-full h-full -rotate-90">
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke="#10B981"
                  strokeOpacity="0.25"
                  strokeWidth="12"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke={overspent ? '#FB7185' : '#38BDF8'}
                  strokeWidth="12"
                  strokeDasharray={`${spentStroke} ${circumference}`}
                  strokeLinecap={ringRatio > 0 ? 'round' : 'butt'}
                  className="transition-all duration-300"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className={`text-base font-bold tabular-nums ${overspent ? 'text-rose-500 dark:text-rose-400' : ''}`}>
                  {spentLabel}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">spent</span>
              </div>
            </div>

            <div className="flex-1 space-y-2.5 min-w-0">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <span className={`w-2.5 h-2.5 rounded-full ${overspent ? 'bg-rose-400' : 'bg-sky-400'}`} />
                  Expenses
                </span>
                <span className="font-semibold tabular-nums">{fmtCurrency(person.totalExpenses)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <span className={`w-2.5 h-2.5 rounded-full ${overspent ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                  Left Over
                </span>
                <span
                  className={`font-semibold tabular-nums ${
                    overspent
                      ? 'text-rose-500 dark:text-rose-400'
                      : 'text-emerald-500 dark:text-emerald-400'
                  }`}
                >
                  {fmtCurrency(person.leftOver)}
                </span>
              </div>
              <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">Income</span>
                <span className="font-bold tabular-nums">{fmtCurrency(person.totalIncome)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Spending by Category */}
      <div className={`${hasIncome ? 'md:col-span-7' : 'md:col-span-12'} surface-card rounded-3xl p-4 sm:p-5`}>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-semibold tracking-tight">Spending by Category</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tap a category to filter expenses
            </p>
          </div>
          {selectedCategory && (
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="text-xs font-medium text-sky-500 dark:text-sky-400 px-2 py-1 rounded-lg hover:bg-sky-500/10 cursor-pointer"
            >
              Clear filter
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {person.categoryBreakdown.map((cat) => {
            const style = getCategoryStyle(cat.category);
            const isSelected = selectedCategory === cat.category;
            return (
              <button
                key={cat.category}
                type="button"
                onClick={() => onSelectCategory(isSelected ? null : cat.category)}
                className={`w-full text-left rounded-2xl px-2.5 py-1.5 transition cursor-pointer ${
                  isSelected
                    ? 'bg-sky-500/12 ring-1 ring-sky-500/40'
                    : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center justify-between text-xs mb-1 gap-2">
                  <span className="font-medium flex items-center gap-2 truncate">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: style.hex }} />
                    <span className="truncate">{cat.category}</span>
                  </span>
                  <span className="tabular-nums shrink-0 flex items-center gap-2">
                    <span className="text-slate-500 dark:text-slate-400">{fmtPercent(cat.percentOfExpenses)}</span>
                    <strong className="font-semibold">{fmtCurrency(cat.amount)}</strong>
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(2, Math.min(100, Math.max(0, cat.percentOfExpenses) * 100))}%`,
                      backgroundColor: style.hex,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
