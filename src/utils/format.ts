export function fmtCurrency(val: number, decimals = 2): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return val < -0.004 ? `-$${formatted}` : `$${formatted}`;
}

export function fmtWholeOrCents(val: number): string {
  return fmtCurrency(val, Math.abs(val - Math.round(val)) < 0.005 ? 0 : 2);
}

export function fmtSignedCurrency(val: number, decimals = 2): string {
  if (Math.abs(val) < 0.005) return '$0.00';
  const sign = val > 0 ? '+' : '-';
  const formatted = Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}$${formatted}`;
}

export function fmtPercent(ratio: number, decimals = 1): string {
  return `${(ratio * 100).toFixed(decimals)}%`;
}

export function fmtRelativeTime(iso: string | null): string {
  if (!iso) return 'Not synced';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export const PERSON_ACCENTS = [
  {
    hex: '#38BDF8',
    hexAlt: '#818CF8',
    dot: 'bg-sky-400',
    text: 'text-sky-400 dark:text-sky-400 text-sky-600',
    bgSoft: 'bg-sky-500/12 text-sky-600 dark:text-sky-300 border-sky-500/25',
    ring: 'ring-sky-500/40',
  },
  {
    hex: '#A78BFA',
    hexAlt: '#F472B6',
    dot: 'bg-violet-400',
    text: 'text-violet-600 dark:text-violet-400',
    bgSoft: 'bg-violet-500/12 text-violet-600 dark:text-violet-300 border-violet-500/25',
    ring: 'ring-violet-500/40',
  },
  {
    hex: '#34D399',
    hexAlt: '#2DD4BF',
    dot: 'bg-emerald-400',
    text: 'text-emerald-600 dark:text-emerald-400',
    bgSoft: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 border-emerald-500/25',
    ring: 'ring-emerald-500/40',
  },
];

const CATEGORY_COLOR_MAP: Record<string, { hex: string; pill: string }> = {
  housing: { hex: '#38BDF8', pill: 'bg-sky-500/15 text-sky-600 dark:text-sky-300' },
  food: { hex: '#34D399', pill: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  transportation: { hex: '#818CF8', pill: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' },
  'personal & leisure': { hex: '#F472B6', pill: 'bg-pink-500/15 text-pink-600 dark:text-pink-300' },
  insurance: { hex: '#FBBF24', pill: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  'bills & services': { hex: '#2DD4BF', pill: 'bg-teal-500/15 text-teal-600 dark:text-teal-300' },
  subscriptions: { hex: '#A78BFA', pill: 'bg-violet-500/15 text-violet-600 dark:text-violet-300' },
  debt: { hex: '#FB7185', pill: 'bg-rose-500/15 text-rose-600 dark:text-rose-300' },
};

export function getCategoryStyle(category: string | null): { hex: string; pill: string } {
  if (!category) {
    return { hex: '#94A3B8', pill: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' };
  }
  const hit = CATEGORY_COLOR_MAP[category.toLowerCase()];
  if (hit) return hit;
  return { hex: '#60A5FA', pill: 'bg-blue-500/15 text-blue-600 dark:text-blue-300' };
}
