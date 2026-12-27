import React, { useState } from 'react';
import { Check, FlaskConical, Loader2, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useBudget } from '../../store/budgetStore';
import { fmtCurrency, fmtSignedCurrency } from '../../utils/format';

export const WhatIfBar: React.FC = () => {
  const {
    sandboxActive,
    activeDoc,
    liveComputed,
    activeComputed,
    sandboxDiff,
    updateSandboxDoc,
    resetSandbox,
    toggleSandbox,
    commitSandbox,
  } = useBudget();

  const [showLevers, setShowLevers] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitErr, setCommitErr] = useState<string | null>(null);

  if (!sandboxActive || !activeDoc || !liveComputed || !activeComputed) return null;

  const deltaCombined = activeComputed.combined.leftOver - liveComputed.combined.leftOver;
  const deltaWeekly = activeComputed.combined.weekly - liveComputed.combined.weekly;

  const p0 = activeDoc.people[0];
  const p1 = activeDoc.people[1];
  const p0Paycheck = p0?.incomeItems[0];
  const p1Paycheck = p1?.incomeItems[0];
  const weeklyExpense = p1?.expenses.find((e) => e.weeklyAmount !== null);

  const handleCommit = async () => {
    setCommitting(true);
    setCommitErr(null);
    try {
      await commitSandbox();
      setShowReview(false);
      setShowLevers(false);
    } catch (err) {
      setCommitErr(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <>
      {/* Quick Levers Drawer */}
      {showLevers && (
        <div className="fixed inset-x-0 bottom-[136px] md:bottom-[88px] z-40 px-3 sm:px-6 pointer-events-none">
          <div className="max-w-2xl mx-auto surface-card rounded-3xl p-4 sm:p-5 border-amber-500/40 shadow-2xl pointer-events-auto space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold">What-If Quick Levers</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowLevers(false)}
                className="w-8 h-8 rounded-full surface-elevated flex items-center justify-center text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Extra Mortgage */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Extra Mortgage</span>
                  <strong className="tabular-nums text-amber-500 dark:text-amber-300">
                    {fmtCurrency(activeDoc.sharedBills.extraMortgage, 0)}/mo
                  </strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1500}
                  step={10}
                  value={activeDoc.sharedBills.extraMortgage}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateSandboxDoc((d) => {
                      d.sharedBills.extraMortgage = v;
                    });
                  }}
                  className="w-full fintech-slider"
                />
              </div>

              {/* Weekly Groceries (or first weekly formula expense) */}
              {weeklyExpense && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      {weeklyExpense.name} (Weekly)
                    </span>
                    <strong className="tabular-nums text-amber-500 dark:text-amber-300">
                      {fmtCurrency(weeklyExpense.weeklyAmount || 0, 0)}/wk
                    </strong>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={700}
                    step={10}
                    value={weeklyExpense.weeklyAmount || 0}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      updateSandboxDoc((d) => {
                        const hit = d.people[1].expenses.find((x) => x.id === weeklyExpense.id);
                        if (hit) {
                          hit.weeklyAmount = v;
                          hit.amount = (v * 52) / 12;
                          hit.formula = `=${v}*52/12`;
                        }
                      });
                    }}
                    className="w-full fintech-slider"
                  />
                </div>
              )}

              {/* Spending Allowance */}
              {p1 && p1.monthlySpendingAllowance !== null && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      {p1.name}&apos;s Spending Allowance
                    </span>
                    <strong className="tabular-nums text-amber-500 dark:text-amber-300">
                      {fmtCurrency(p1.monthlySpendingAllowance, 0)}/mo
                    </strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1500}
                    step={25}
                    value={p1.monthlySpendingAllowance}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      updateSandboxDoc((d) => {
                        d.people[1].monthlySpendingAllowance = v;
                      });
                    }}
                    className="w-full fintech-slider"
                  />
                </div>
              )}

              {/* Person 1 Paycheck */}
              {p0Paycheck && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      {p0.name}&apos;s {p0Paycheck.name}
                    </span>
                    <strong className="tabular-nums text-amber-500 dark:text-amber-300">
                      {fmtCurrency(p0Paycheck.amount, 0)}/mo
                    </strong>
                  </div>
                  <input
                    type="range"
                    min={Math.max(1000, Math.round(p0Paycheck.amount * 0.6))}
                    max={Math.round(p0Paycheck.amount * 1.5)}
                    step={50}
                    value={p0Paycheck.amount}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      updateSandboxDoc((d) => {
                        if (d.people[0].incomeItems[0]) d.people[0].incomeItems[0].amount = v;
                      });
                    }}
                    className="w-full fintech-slider"
                  />
                </div>
              )}

              {/* Person 2 Paycheck */}
              {p1Paycheck && (
                <div className="space-y-1.5 sm:col-span-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      {p1.name}&apos;s {p1Paycheck.name}
                    </span>
                    <strong className="tabular-nums text-amber-500 dark:text-amber-300">
                      {fmtCurrency(p1Paycheck.amount, 0)}/mo
                    </strong>
                  </div>
                  <input
                    type="range"
                    min={Math.max(1000, Math.round(p1Paycheck.amount * 0.6))}
                    max={Math.round(p1Paycheck.amount * 1.5)}
                    step={50}
                    value={p1Paycheck.amount}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      updateSandboxDoc((d) => {
                        if (d.people[1].incomeItems[0]) d.people[1].incomeItems[0].amount = v;
                      });
                    }}
                    className="w-full fintech-slider"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Sandbox Status Bar */}
      <div className="fixed inset-x-0 bottom-[74px] md:bottom-4 z-40 px-3 sm:px-6 pointer-events-none">
        <div className="max-w-3xl mx-auto rounded-2xl bg-amber-500/15 dark:bg-amber-950/85 backdrop-blur-xl border border-amber-500/40 px-3.5 py-2.5 shadow-xl pointer-events-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FlaskConical className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
            <div className="text-xs leading-tight truncate">
              <span className="font-bold text-amber-700 dark:text-amber-300">What-If</span>
              <span className="mx-1.5 text-amber-600/60 dark:text-amber-400/50">·</span>
              <span className="tabular-nums font-semibold">
                {fmtSignedCurrency(deltaCombined)}/mo
              </span>
              <span className="hidden sm:inline text-slate-600 dark:text-slate-300 tabular-nums">
                {' '}({fmtSignedCurrency(deltaWeekly)}/wk)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowLevers((s) => !s)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                showLevers
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-amber-500/20 text-amber-700 dark:text-amber-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Levers
            </button>
            {sandboxDiff.ops.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={resetSandbox}
                  aria-label="Reset sandbox changes"
                  className="p-1.5 rounded-xl bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowReview(true)}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save ({sandboxDiff.ops.length})
                </button>
              </>
            )}
            <button
              type="button"
              onClick={toggleSandbox}
              aria-label="Exit What-If mode"
              className="p-1.5 rounded-xl bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Review & Save Confirmation Modal */}
      {showReview && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setShowReview(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md surface-card rounded-t-3xl md:rounded-3xl p-5 pb-safe space-y-4 animate-sheet-up shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Commit Sandbox Changes</h3>
              <button
                type="button"
                onClick={() => setShowReview(false)}
                className="w-8 h-8 rounded-full surface-elevated flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              These {sandboxDiff.ops.length} change(s) will be written atomically to your Google Sheet:
            </p>
            <ul className="max-h-56 overflow-y-auto space-y-1.5">
              {sandboxDiff.summaries.map((line, i) => (
                <li key={i} className="text-xs px-3 py-2 rounded-xl surface-elevated tabular-nums">
                  {line}
                </li>
              ))}
            </ul>
            {commitErr && (
              <div className="text-xs text-rose-500 bg-rose-500/10 rounded-xl px-3 py-2">{commitErr}</div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowReview(false)}
                className="flex-1 min-h-[46px] rounded-2xl surface-elevated text-sm font-semibold cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={handleCommit}
                className="flex-1 min-h-[46px] rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {committing && <Loader2 className="w-4 h-4 animate-spin" />}
                Save to Sheet
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
