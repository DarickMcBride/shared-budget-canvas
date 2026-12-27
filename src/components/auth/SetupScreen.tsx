import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Link2, Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import { useBudget } from '../../store/budgetStore';

export const SetupScreen: React.FC = () => {
  const { connectLive, startDemo, setupPrefillUrl } = useBudget();
  const [url, setUrl] = useState(setupPrefillUrl);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim().startsWith('https://')) {
      setError('Enter your Apps Script Web App URL starting with https://');
      return;
    }
    if (!pin.trim()) {
      setError('Enter your household PIN.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await connectLive(url.trim(), pin.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to Google Sheets.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="canvas-backdrop min-h-dvh flex items-center justify-center px-4 py-10 pt-safe pb-safe">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-3">
          <div className="mx-auto w-16 h-16 rounded-2xl surface-card flex items-center justify-center shadow-lg shadow-sky-500/10">
            <img src="./icon.svg" alt="Shared Budget Canvas" className="w-12 h-12 rounded-xl" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Shared Budget Canvas</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Dynamic iPhone &amp; desktop canvas synced live with Google Sheets
            </p>
          </div>
        </div>

        <form onSubmit={handleConnect} className="surface-card rounded-3xl p-6 space-y-4 shadow-xl shadow-black/20">
          {setupPrefillUrl && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-600 dark:text-emerald-300 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Sheet endpoint pre-filled from setup link. Enter your PIN to unlock.</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5" />
              Apps Script Web App URL
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              autoComplete="off"
              className="w-full rounded-2xl surface-elevated px-4 py-3 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              Household PIN
            </label>
            <div className="relative">
              <input
                type={showPin ? 'text' : 'password'}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter shared PIN"
                autoComplete="current-password"
                className="w-full rounded-2xl surface-elevated px-4 py-3 pr-12 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
              />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-200"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-500/12 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-500 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-2xl bg-sky-500 hover:bg-sky-400 active:scale-[0.99] text-slate-950 font-semibold transition flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {loading ? 'Connecting to Sheet…' : 'Connect Live Sheet'}
          </button>

          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200 dark:border-slate-800" />
            </div>
            <div className="relative flex justify-center">
              <span className="px-3 text-xs text-slate-400 bg-[var(--bg-surface)]">or</span>
            </div>
          </div>

          <button
            type="button"
            onClick={startDemo}
            className="w-full min-h-[46px] rounded-2xl surface-elevated hover:border-sky-500/40 font-medium text-sm transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-400" />
            Try Interactive Demo
          </button>
        </form>

        <p className="text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed px-2">
          Your credentials stay on this device only. Zero personal budget data is stored in this web app.
        </p>
      </div>
    </div>
  );
};
