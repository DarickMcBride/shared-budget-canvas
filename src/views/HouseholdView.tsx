import React, { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Edit3, Home, Shield, Zap } from 'lucide-react';
import { MoneyFlowCanvas } from '../components/canvas/MoneyFlowCanvas';
import type { EditorTarget } from '../components/editors/EditBottomSheet';
import { useBudget } from '../store/budgetStore';
import { fmtCurrency, fmtSignedCurrency, PERSON_ACCENTS } from '../utils/format';

interface HouseholdViewProps {
  onOpenEditor: (target: EditorTarget) => void;
}

export const HouseholdView: React.FC<HouseholdViewProps> = ({ onOpenEditor }) => {
  const { activeDoc, activeComputed, setActiveTab } = useBudget();
  const [cadence, setCadence] = useState<'monthly' | 'weekly' | 'biweekly'>('monthly');

  if (!activeDoc || !activeComputed) return null;

  const { shared, combined, settlements } = activeComputed;
  const b = activeDoc.sharedBills;
  const p3Name = activeDoc.people[2]?.name || 'Person 3';
  const fmtWholeOrCents = (val: number) =>
    fmtCurrency(val, Math.abs(val - Math.round(val)) < 0.005 ? 0 : 2);
  const p3ElectricGasTotal = (Math.round(b.p3Smud * 100) + Math.round(b.p3Pge * 100)) / 100;

  const combinedVal =
    cadence === 'monthly'
      ? combined.leftOver
      : cadence === 'weekly'
      ? combined.weekly
      : combined.biweekly;

  const handleEditBillGroup = (group: 'mortgage' | 'taxes' | 'utilities') => {
    if (group === 'mortgage') {
      onOpenEditor({
        kind: 'sharedBill',
        field: 'extraMortgage',
        label: 'Extra Mortgage',
        value: b.extraMortgage,
        subtitle: 'Monthly Extra Principal ($)',
      });
    } else if (group === 'taxes') {
      onOpenEditor({
        kind: 'sharedBill',
        field: 'propertyTaxesMonthly',
        label: 'Property Taxes',
        value: b.propertyTaxesMonthly,
        subtitle: 'Monthly Property Taxes ($)',
      });
    } else {
      onOpenEditor({
        kind: 'sharedBill',
        field: 'trashWater',
        label: 'Trash, Water, Sewer',
        value: b.trashWater,
        subtitle: 'Monthly Shared Bill ($)',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Hero KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="surface-card rounded-3xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Monthly Shared Bills
          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums mt-1.5">
            {fmtCurrency(shared.totalMonthlySharedBills)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 flex items-center gap-2 tabular-nums">
            <span>Mortgage {fmtCurrency(shared.totalMortgage, 0)}</span>
            <span>·</span>
            <span>Util {fmtCurrency(shared.sharedUtilitiesTotal, 0)}</span>
          </div>
        </div>

        <div className="surface-card rounded-3xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {activeDoc.monthlyFirst ? 'Combined After Allowance' : 'Combined Before Allowance'}
            </span>
            <div className="inline-flex p-0.5 rounded-lg surface-elevated text-[10px] font-semibold">
              {(['monthly', 'weekly', 'biweekly'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCadence(c)}
                  className={`px-2 py-0.5 rounded-md cursor-pointer ${
                    cadence === c ? 'bg-emerald-500 text-slate-950' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {c === 'monthly' ? 'Mo' : c === 'weekly' ? 'Wk' : '2Wk'}
                </button>
              ))}
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-emerald-500 dark:text-emerald-400 mt-1.5">
            {fmtCurrency(combinedVal)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
            {activeDoc.people[0]?.name} + {activeDoc.people[1]?.name}
            <br />{activeDoc.monthlyFirst
              ? `${fmtCurrency(combined.beforeAllowance)}/mo before allowance`
              : `${fmtCurrency(combined.afterAllowance)}/mo after allowance`}
            <br />{fmtCurrency(combined.annualMonthlyReserve)}/mo annual reserves {activeDoc.monthlyFirst ? 'included in expenses' : 'tracked separately'}
          </div>
        </div>

        <div className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Settlement Balance
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-500 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {settlements.totalNetCheck === 0 ? 'Payable transfers balance' : 'Check transfers'}
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums mt-1.5">
            {fmtCurrency(settlements.totalNetCheck)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            {settlements.transfers.length} net transfer{settlements.transfers.length === 1 ? '' : 's'} active
          </div>
        </div>
      </section>

      {/* Interactive Money Flow & Net Settlements Canvas */}
      <MoneyFlowCanvas
        computed={activeComputed}
        onSelectPerson={(idx) => setActiveTab(String(idx) as '0' | '1' | '2')}
        onEditBillGroup={handleEditBillGroup}
      />

      {/* People's Monthly Shared Share Matrix */}
      <section className="surface-card rounded-3xl p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-semibold tracking-tight">People&apos;s Monthly Shared Share</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tap a person to open their full budget
            </p>
          </div>
          <span className="text-xs font-bold tabular-nums text-slate-500 dark:text-slate-300">
            Total {fmtCurrency(shared.totalSharesAll)}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {shared.shares.map((share, idx) => {
            const accent = PERSON_ACCENTS[idx] || PERSON_ACCENTS[0];
            return (
              <button
                key={share.name}
                type="button"
                onClick={() => setActiveTab(String(idx) as '0' | '1' | '2')}
                className="text-left rounded-2xl surface-elevated hover:border-sky-500/40 p-3.5 transition space-y-2.5 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${accent.dot}`} />
                    {share.name}
                  </span>
                  <span className="text-sm font-bold tabular-nums flex items-center gap-1">
                    {fmtCurrency(share.total)}
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px] tabular-nums">
                  <div className="rounded-xl bg-slate-200/50 dark:bg-slate-900/60 px-2 py-1.5">
                    <div className="text-slate-500 dark:text-slate-400 text-[10px]">Mortgage</div>
                    <div className="font-semibold">{fmtCurrency(share.mortgage)}</div>
                  </div>
                  <div className="rounded-xl bg-slate-200/50 dark:bg-slate-900/60 px-2 py-1.5">
                    <div className="text-slate-500 dark:text-slate-400 text-[10px]">Taxes</div>
                    <div className="font-semibold">{fmtCurrency(share.taxes)}</div>
                  </div>
                  <div className="rounded-xl bg-slate-200/50 dark:bg-slate-900/60 px-2 py-1.5">
                    <div className="text-slate-500 dark:text-slate-400 text-[10px]">Utilities</div>
                    <div className="font-semibold">{fmtCurrency(share.utilities)}</div>
                  </div>
                </div>
                {idx > 0 && (
                  <div className="text-[11px] flex items-center justify-between text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>Net vs. {activeDoc.people[0]?.name}</span>
                    <span className="font-semibold">{fmtSignedCurrency(share.owesP1)}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Bill total minus base shares {fmtSignedCurrency(shared.unallocatedBills)}.
          Base shares exclude insurance, and utility allocations use separate inputs for {p3Name}.
          Net reimbursements{activeDoc.monthlyFirst ? ' (including home insurance)' : ', the insurance contribution'} and rounding
          change base shares by {fmtSignedCurrency(shared.shareAdjustments)}.
        </p>
      </section>

      {/* Tap-to-Edit Shared Bills Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Mortgage Card */}
        <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-500 dark:text-sky-400 flex items-center justify-center">
                <Home className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-semibold">Mortgage</h3>
            </div>
            <span className="text-sm font-bold tabular-nums">{fmtCurrency(shared.totalMortgage, 0)}</span>
          </div>
          <div className="space-y-1.5">
            {(
              [
                { field: 'firstLoan', label: 'First Loan', val: b.firstLoan },
                { field: 'secondLoan', label: 'Second Loan', val: b.secondLoan },
                { field: 'extraMortgage', label: 'Extra Mortgage', val: b.extraMortgage },
              ] as const
            ).map((row) => (
              <button
                key={row.field}
                type="button"
                onClick={() =>
                  onOpenEditor({
                    kind: 'sharedBill',
                    field: row.field,
                    label: row.label,
                    value: row.val,
                    subtitle: 'Monthly Amount ($)',
                  })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-2xl surface-elevated hover:border-sky-500/40 flex items-center justify-between text-sm transition cursor-pointer"
              >
                <span className="text-slate-600 dark:text-slate-300">{row.label}</span>
                <span className="font-semibold tabular-nums flex items-center gap-1.5">
                  {fmtCurrency(row.val)}
                  <Edit3 className="w-3.5 h-3.5 text-slate-400" />
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Taxes & Insurance Card */}
        <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-violet-500/15 text-violet-500 dark:text-violet-400 flex items-center justify-center">
                <Shield className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-semibold">Taxes &amp; Insurance</h3>
            </div>
            <span className="text-sm font-bold tabular-nums">
              {fmtCurrency(shared.totalTaxesInsuranceMonthly)}/mo
            </span>
          </div>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() =>
                onOpenEditor({
                  kind: 'sharedBill',
                  field: 'propertyTaxesMonthly',
                  label: 'Property Taxes',
                  value: b.propertyTaxesMonthly,
                  subtitle: 'Monthly Property Taxes ($)',
                })
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-2xl surface-elevated hover:border-violet-500/40 flex items-center justify-between text-sm transition cursor-pointer"
            >
              <div className="text-left">
                <div className="text-slate-600 dark:text-slate-300">Property Taxes</div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  {fmtCurrency(shared.propertyTaxesAnnual, 0)}/yr
                </div>
              </div>
              <span className="font-semibold tabular-nums flex items-center gap-1.5">
                {fmtCurrency(b.propertyTaxesMonthly)}/mo
                <Edit3 className="w-3.5 h-3.5 text-slate-400" />
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                onOpenEditor({
                  kind: 'sharedBill',
                  field: 'homeInsuranceAnnual',
                  label: 'Home Insurance',
                  value: b.homeInsuranceAnnual,
                  subtitle: 'Annual Home Insurance ($/yr)',
                })
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-2xl surface-elevated hover:border-violet-500/40 flex items-center justify-between text-sm transition cursor-pointer"
            >
              <div className="text-left">
                <div className="text-slate-600 dark:text-slate-300">Home Insurance</div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  {fmtCurrency(b.homeInsuranceAnnual, 0)}/yr
                </div>
              </div>
              <span className="font-semibold tabular-nums flex items-center gap-1.5">
                {fmtCurrency(shared.homeInsuranceMonthly)}/mo
                <Edit3 className="w-3.5 h-3.5 text-slate-400" />
              </span>
            </button>
          </div>
        </div>

        {/* Shared Utilities Card */}
        <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">Shared Utilities</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Counted in shared bills total
                </p>
              </div>
            </div>
            <span className="text-sm font-bold tabular-nums shrink-0 pt-0.5">
              {fmtWholeOrCents(shared.sharedUtilitiesTotal)}/mo
            </span>
          </div>
          <div className="space-y-1.5">
            {(
              [
                { field: 'trashWater', label: 'Trash, Water, Sewer', val: b.trashWater },
                { field: 'smud', label: 'Electric (Shared)', val: b.smud },
                { field: 'pge', label: 'Gas / PGE (Shared)', val: b.pge },
              ] as const
            ).map((row) => (
              <button
                key={row.field}
                type="button"
                onClick={() =>
                  onOpenEditor({
                    kind: 'sharedBill',
                    field: row.field,
                    label: row.label,
                    value: row.val,
                    subtitle: 'Monthly Shared Utility ($)',
                  })
                }
                className="w-full min-h-[42px] px-3 py-1.5 rounded-2xl surface-elevated hover:border-emerald-500/40 flex items-center justify-between text-xs sm:text-sm transition cursor-pointer"
              >
                <span className="text-slate-600 dark:text-slate-300 truncate">{row.label}</span>
                <span className="font-semibold tabular-nums flex items-center gap-1.5 shrink-0">
                  {fmtWholeOrCents(row.val)}
                  <Edit3 className="w-3 h-3 text-slate-400" />
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Person 3 Electric & Gas Card (Separate from Shared Utilities) */}
        <div className="surface-card rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">{p3Name}&apos;s Electric &amp; Gas</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Not included in shared utilities total
                </p>
              </div>
            </div>
            <span className="text-sm font-bold tabular-nums shrink-0 pt-0.5">
              {fmtWholeOrCents(p3ElectricGasTotal)}/mo
            </span>
          </div>
          <div className="space-y-1.5">
            {(
              [
                { field: 'p3Smud', label: `Electric (${p3Name})`, val: b.p3Smud },
                { field: 'p3Pge', label: `Gas / PGE (${p3Name})`, val: b.p3Pge },
              ] as const
            ).map((row) => (
              <button
                key={row.field}
                type="button"
                onClick={() =>
                  onOpenEditor({
                    kind: 'sharedBill',
                    field: row.field,
                    label: row.label,
                    value: row.val,
                    subtitle: `${p3Name}'s Monthly Utility ($)`,
                  })
                }
                className="w-full min-h-[42px] px-3 py-1.5 rounded-2xl surface-elevated hover:border-teal-500/40 flex items-center justify-between text-xs sm:text-sm transition cursor-pointer"
              >
                <span className="text-slate-600 dark:text-slate-300 truncate">{row.label}</span>
                <span className="font-semibold tabular-nums flex items-center gap-1.5 shrink-0">
                  {fmtWholeOrCents(row.val)}
                  <Edit3 className="w-3 h-3 text-slate-400" />
                </span>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Plus {fmtWholeOrCents(shared.p3TrashWater)} trash, water, sewer (1/3) ={' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {fmtWholeOrCents(shared.p3UtilitiesTotal)}/mo
            </span>{' '}
            {p3Name} utilities
          </p>
        </div>
      </section>
    </div>
  );
};
