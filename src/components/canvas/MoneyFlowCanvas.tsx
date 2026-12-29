import React, { useId, useState } from 'react';
import { ArrowRight, CheckCircle2, Edit3 } from 'lucide-react';
import type { ComputedBudget } from '../../engine/types';
import { fmtCurrency, fmtSignedCurrency, PERSON_ACCENTS } from '../../utils/format';

interface MoneyFlowCanvasProps {
  computed: ComputedBudget;
  onSelectPerson: (personIndex: number) => void;
  onEditBillGroup: (group: 'mortgage' | 'taxes' | 'utilities') => void;
}

export const MoneyFlowCanvas: React.FC<MoneyFlowCanvasProps> = ({
  computed,
  onSelectPerson,
  onEditBillGroup,
}) => {
  const graphId = useId();
  const [mobileLens, setMobileLens] = useState<'flow' | 'settlements'>('flow');
  const [activeNode, setActiveNode] = useState<string | null>(null);

  const { shared, settlements } = computed;
  const sources = [
    {
      id: 'mortgage',
      label: 'Mortgage',
      total: shared.totalMortgage,
      color: '#38BDF8',
      shares: shared.shares.map((s) => s.mortgage),
    },
    {
      id: 'taxes',
      label: 'Property Taxes',
      total: shared.totalSharesTaxes,
      color: '#A78BFA',
      shares: shared.shares.map((s) => s.taxes),
    },
    {
      id: 'utilities',
      label: 'Utility shares',
      total: shared.totalSharesUtilities,
      color: '#34D399',
      shares: shared.shares.map((s) => s.utilities),
    },
  ] as const;

  const leftY = [46, 128, 210];
  const rightY = [46, 128, 210];
  const maxFlow = Math.max(1, ...sources.flatMap((s) => s.shares));

  const renderBillsFlow = (id: string) => (
    <div className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Shared Bills Flow</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tap any bill or person to trace monthly shares
          </p>
        </div>
        {activeNode && (
          <button
            type="button"
            onClick={() => setActiveNode(null)}
            className="text-xs text-sky-500 dark:text-sky-400 font-medium px-2 py-1 rounded-lg hover:bg-sky-500/10 cursor-pointer"
          >
            Reset
          </button>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg viewBox="0 0 460 256" className="w-full h-auto select-none" aria-hidden="true">
          <defs>
            {sources.map((src, si) =>
              shared.shares.map((_, pi) => (
                <linearGradient key={`${si}-${pi}`} id={`${id}-flow-${si}-${pi}`} gradientUnits="userSpaceOnUse" x1="148" y1="0" x2="312" y2="0">
                  <stop offset="0%" stopColor={src.color} />
                  <stop offset="100%" stopColor={PERSON_ACCENTS[pi]?.hex || '#38BDF8'} />
                </linearGradient>
              ))
            )}
          </defs>

          {/* Ribbons */}
          {sources.map((src, si) =>
            src.shares.map((amt, pi) => {
              if (amt === 0) return null;
              const strokeW = Math.max(2.2, Math.min(13, (Math.abs(amt) / maxFlow) * 13));
              const isHighlighted =
                !activeNode || activeNode === src.id || activeNode === `p-${pi}`;
              const x1 = 148;
              const y1 = leftY[si];
              const x2 = 312;
              const y2 = rightY[pi];
              const d = `M ${x1} ${y1} C ${x1 + 78} ${y1}, ${x2 - 78} ${y2}, ${x2} ${y2}`;
              return (
                <path
                  key={`${src.id}-${pi}`}
                  d={d}
                  fill="none"
                  stroke={`url(#${id}-flow-${si}-${pi})`}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                  opacity={isHighlighted ? (activeNode ? 0.92 : 0.45) : 0.08}
                  className="transition-opacity duration-200"
                />
              );
            })
          )}

          {/* Left source nodes */}
          {sources.map((src, si) => {
            const y = leftY[si];
            const selected = activeNode === src.id;
            return (
              <g
                key={src.id}
                transform={`translate(4, ${y - 26})`}
                onClick={() => setActiveNode(selected ? null : src.id)}
                className="cursor-pointer"
              >
                <rect
                  width="144"
                  height="52"
                  rx="14"
                  className="fill-slate-100 dark:fill-slate-900/90"
                  stroke={selected ? src.color : 'rgba(148,163,184,0.22)'}
                  strokeWidth={selected ? 2 : 1}
                />
                <circle cx="16" cy="26" r="5" fill={src.color} />
                <text x="28" y="21" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium">
                  {src.label}
                </text>
                <text x="28" y="39" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-bold tabular-nums">
                  {fmtCurrency(src.total, 0)}/mo
                </text>
              </g>
            );
          })}

          {/* Right person share nodes */}
          {shared.shares.map((share, pi) => {
            const y = rightY[pi];
            const accent = PERSON_ACCENTS[pi] || PERSON_ACCENTS[0];
            const selected = activeNode === `p-${pi}`;
            return (
              <g
                key={share.name}
                transform={`translate(312, ${y - 26})`}
                onClick={() => setActiveNode(selected ? null : `p-${pi}`)}
                className="cursor-pointer"
              >
                <rect
                  width="144"
                  height="52"
                  rx="14"
                  className="fill-slate-100 dark:fill-slate-900/90"
                  stroke={selected ? accent.hex : 'rgba(148,163,184,0.22)'}
                  strokeWidth={selected ? 2 : 1}
                />
                <circle cx="16" cy="26" r="5" fill={accent.hex} />
                <text x="28" y="21" className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium">
                  {share.name}
                </text>
                <text x="28" y="39" className="fill-slate-900 dark:fill-slate-100 text-[13px] font-bold tabular-nums">
                  {fmtCurrency(share.baseBillsTotal)}/mo
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Trace a bill or person">
        {sources.map((source) => (
          <button key={source.id} type="button" aria-pressed={activeNode === source.id}
            className="surface-elevated rounded-lg min-h-9 px-2 text-xs"
            onClick={() => setActiveNode(activeNode === source.id ? null : source.id)}>{source.label}</button>
        ))}
        {shared.shares.map((share, index) => (
          <button key={share.name} type="button" aria-pressed={activeNode === `p-${index}`}
            className="surface-elevated rounded-lg min-h-9 px-2 text-xs"
            onClick={() => setActiveNode(activeNode === `p-${index}` ? null : `p-${index}`)}>{share.name}</button>
        ))}
      </div>
      {/* Contextual quick action strip when a node is selected */}
      <div aria-live="polite" className="mt-2 min-h-[34px] flex items-center justify-between gap-2 text-xs">
        {activeNode && ['mortgage', 'taxes', 'utilities'].includes(activeNode) ? (
          <>
            <span className="text-slate-500 dark:text-slate-400 break-words">
              {shared.shares
                .map((s) => {
                  const v =
                    activeNode === 'mortgage'
                      ? s.mortgage
                      : activeNode === 'taxes'
                      ? s.taxes
                      : s.utilities;
                  return `${s.name}: ${fmtCurrency(v)}`;
                })
                .join(' · ')}
            </span>
            <button
              type="button"
              onClick={() => onEditBillGroup(activeNode as 'mortgage' | 'taxes' | 'utilities')}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 font-medium cursor-pointer"
            >
              <Edit3 className="w-3 h-3" /> Edit
            </button>
          </>
        ) : activeNode && activeNode.startsWith('p-') ? (
          (() => {
            const idx = Number(activeNode.slice(2));
            const s = shared.shares[idx];
            return (
              <>
                <span className="text-slate-500 dark:text-slate-400 break-words">
                  Mortgage {fmtCurrency(s.mortgage)} · Property tax {fmtCurrency(s.taxes)} · Utilities {fmtCurrency(s.utilities)}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectPerson(idx)}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 font-medium cursor-pointer"
                >
                  Open {s.name} <ArrowRight className="w-3 h-3" />
                </button>
              </>
            );
          })()
        ) : (
          <span className="text-slate-500 dark:text-slate-400">
            Base shares <strong className="text-slate-900 dark:text-slate-100 tabular-nums">{fmtCurrency(shared.totalSharesMortgage + shared.totalSharesTaxes + shared.totalSharesUtilities)}</strong>/mo
          </span>
        )}
      </div>
    </div>
  );

  // Triangle coordinates for 3 people in Net Settlements Web
  const triPos = [
    { x: 230, y: 42 },  // Person 0 (top)
    { x: 86, y: 196 },  // Person 1 (bottom-left)
    { x: 374, y: 196 }, // Person 2 (bottom-right)
  ];

  const renderSettlementsWeb = (id: string) => (
    <div className="surface-card rounded-3xl p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex items-center justify-between mb-3 gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Net Settlements Web</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Exact monthly peer-to-peer transfers
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${
            Math.abs(settlements.totalNetCheck) < 0.01
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/25'
              : 'bg-rose-500/15 text-rose-500 border border-rose-500/25'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {fmtCurrency(settlements.totalNetCheck)} Check
        </span>
      </div>

      <div className="w-full overflow-hidden">
        <svg viewBox="0 0 460 240" className="w-full h-auto select-none" aria-hidden="true">
          <defs>
            <marker id={`${id}-arrow`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38BDF8" />
            </marker>
          </defs>

          {/* Directional transfer arcs */}
          {settlements.transfers.map((tr, i) => {
            const pA = triPos[tr.fromIndex];
            const pB = triPos[tr.toIndex];
            const dx = pB.x - pA.x;
            const dy = pB.y - pA.y;
            const len = Math.hypot(dx, dy) || 1;
            const ux = dx / len;
            const uy = dy / len;
            const edge = Math.min(62 / Math.abs(ux), 26 / Math.abs(uy));
            const sx = pA.x + ux * (edge + 4);
            const sy = pA.y + uy * (edge + 4);
            const ex = pB.x - ux * (edge + 6);
            const ey = pB.y - uy * (edge + 6);
            const mx = (sx + ex) / 2;
            const my = (sy + ey) / 2;
            return (
              <g key={i}>
                <line
                  x1={sx}
                  y1={sy}
                  x2={ex}
                  y2={ey}
                  stroke="#38BDF8"
                  strokeWidth="2.5"
                  strokeDasharray="6 4"
                  markerEnd={`url(#${id}-arrow)`}
                  opacity="0.78"
                />
                <g transform={`translate(${mx - 36}, ${my - 13})`}>
                  <rect
                    width="72"
                    height="26"
                    rx="13"
                    className="fill-slate-900 dark:fill-slate-950"
                    stroke="rgba(56,189,248,0.5)"
                    strokeWidth="1.2"
                  />
                  <text
                    x="36"
                    y="16.5"
                    textAnchor="middle"
                    className="fill-sky-300 text-[11px] font-bold tabular-nums"
                  >
                    {fmtCurrency(tr.amount, tr.amount % 1 === 0 ? 0 : 2)}
                  </text>
                </g>
              </g>
            );
          })}

          {/* Person nodes */}
          {settlements.positions.map((pos, idx) => {
            const pt = triPos[idx];
            const accent = PERSON_ACCENTS[idx] || PERSON_ACCENTS[0];
            const isPositive = pos.netPosition > 0.005;
            const isNegative = pos.netPosition < -0.005;
            return (
              <g
                key={pos.name}
                transform={`translate(${pt.x - 62}, ${pt.y - 26})`}
                onClick={() => onSelectPerson(idx)}
                className="cursor-pointer"
              >
                <rect
                  width="124"
                  height="52"
                  rx="16"
                  className="fill-slate-100 dark:fill-slate-900"
                  stroke={accent.hex}
                  strokeOpacity="0.55"
                  strokeWidth="1.5"
                />
                <text x="62" y="21" textAnchor="middle" className="fill-slate-900 dark:fill-slate-100 text-[12px] font-semibold">
                  {pos.name}
                </text>
                <text
                  x="62"
                  y="39"
                  textAnchor="middle"
                  className={`text-[12px] font-bold tabular-nums ${
                    isPositive
                      ? 'fill-emerald-500 dark:fill-emerald-400'
                      : isNegative
                      ? 'fill-rose-500 dark:fill-rose-400'
                      : 'fill-slate-400'
                  }`}
                >
                  {fmtSignedCurrency(pos.netPosition)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Settlement positions">
        {settlements.positions.map((pos) => (
          <button key={pos.personIndex} type="button" onClick={() => onSelectPerson(pos.personIndex)}
            className="surface-elevated rounded-lg px-2 min-h-9 text-xs">
            {pos.name} {pos.netPosition < 0 ? 'pays' : 'receives'} {fmtCurrency(Math.abs(pos.netPosition))} net
          </button>
        ))}
      </div>
      {/* Transfer pills */}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {settlements.transfers.map((tr, i) => (
          <div
            key={i}
            className="text-[11px] px-2.5 py-1 rounded-xl surface-elevated inline-flex items-center gap-1.5 tabular-nums"
          >
            <span className="font-medium">{tr.fromName}</span>
            <span>pays</span>
            <span className="font-medium">{tr.toName}</span>
            <strong className="text-sky-500 dark:text-sky-300">{fmtCurrency(tr.amount)}</strong>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <section className="space-y-3">
      {/* Mobile segmented switcher */}
      <div className="flex lg:hidden p-1 rounded-2xl surface-card">
        <button
          type="button"
          onClick={() => setMobileLens('flow')}
          aria-pressed={mobileLens === 'flow'}
          className={`flex-1 py-2 text-xs font-semibold rounded-xl transition cursor-pointer ${
            mobileLens === 'flow'
              ? 'bg-sky-500 text-slate-950 shadow-sm'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          Shared Bills Flow
        </button>
        <button
          type="button"
          onClick={() => setMobileLens('settlements')}
          aria-pressed={mobileLens === 'settlements'}
          className={`flex-1 py-2 text-xs font-semibold rounded-xl transition cursor-pointer ${
            mobileLens === 'settlements'
              ? 'bg-sky-500 text-slate-950 shadow-sm'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          Net Settlements
        </button>
      </div>

      {/* Mobile: active lens; Desktop (lg+): side-by-side 2-column financial canvas */}
      <div className="hidden lg:grid lg:grid-cols-2 gap-4">
        {renderBillsFlow(graphId + '-desktop')}
        {renderSettlementsWeb(graphId + '-desktop')}
      </div>
      <div className="lg:hidden">
        {mobileLens === 'flow' ? renderBillsFlow(graphId + '-mobile') : renderSettlementsWeb(graphId + '-mobile')}
      </div>
    </section>
  );
};
