import React, { useState } from 'react';
import { Check, Copy, LogOut, Monitor, Moon, RefreshCw, Sun, X } from 'lucide-react';
import type { TabId, ThemeMode } from '../../engine/types';
import { useBudget } from '../../store/budgetStore';
import { ModalSheet } from '../layout/ModalSheet';
import { fmtRelativeTime } from '../../utils/format';

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({ open, onClose }) => {
  const {
    config,
    prefs,
    activeDoc,
    setTheme,
    setDefaultTab,
    lastSyncedAt,
    refreshNow,
    syncStatus,
    sandboxHasChanges,
    disconnect,
    generateSetupLink,
  } = useBudget();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  if (!open || !activeDoc) return null;

  const setupLink = generateSetupLink();

  const handleCopyLink = async () => {
    if (!setupLink) return;
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(setupLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError(true);
    }
  };

  return (
    <ModalSheet titleId="settings-title" onClose={onClose}
      className="sheet-panel surface-card rounded-t-3xl md:rounded-3xl p-5 space-y-5 shadow-2xl">
        <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto md:hidden" />

        <div className="flex items-center justify-between">
          <h2 id="settings-title" className="text-base font-bold tracking-tight">Settings &amp; Sync</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 rounded-full surface-elevated flex items-center justify-center text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Theme Selector */}
        <div className="space-y-2">
          <label className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Appearance
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'dark', label: 'Dark', icon: Moon },
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'system', label: 'System', icon: Monitor },
              ] as { id: ThemeMode; label: string; icon: React.FC<{ className?: string }> }[]
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTheme(id)}
                className={`min-h-[44px] rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  prefs.theme === id
                    ? 'bg-sky-500 text-slate-950'
                    : 'surface-elevated text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Default Starting Tab on This iPhone */}
        <div className="space-y-2">
          <label className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Default Tab on This Device
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'household' as TabId, label: 'Household' },
                ...activeDoc.people.map((p) => ({
                  id: String(p.index) as TabId,
                  label: p.name,
                })),
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDefaultTab(opt.id)}
                className={`min-h-[42px] rounded-2xl text-xs font-semibold transition cursor-pointer ${
                  prefs.defaultTab === opt.id
                    ? 'bg-sky-500 text-slate-950'
                    : 'surface-elevated text-slate-600 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Sync Info & Share Setup Link */}
        <div className="rounded-2xl surface-elevated p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Connection</span>
            <span className="font-semibold">
              {config?.mode === 'live' ? 'Live Google Sheet' : 'Interactive Demo'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Last synced</span>
            <span className="font-medium tabular-nums">{fmtRelativeTime(lastSyncedAt)}</span>
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => void refreshNow()}
              disabled={syncStatus === 'syncing' || syncStatus === 'saving'}
              className="flex-1 min-h-[40px] rounded-xl surface-card text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {syncStatus === 'unknown' ? 'Check previous save' : 'Refresh now'}
            </button>
          </div>
          {copyError && setupLink && <label className="block text-sm">Copy setup URL<input readOnly value={setupLink} className="w-full surface-card px-2 py-1" /></label>}
          {setupLink && (
            <button
              type="button"
              onClick={handleCopyLink}
              className="w-full min-h-[42px] rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Setup Link Copied!' : 'Copy iPhone setup link'}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            if (sandboxHasChanges && !window.confirm('Disconnect and clear the temporary What-If scenario?')) return;
            disconnect();
            onClose();
          }}
          className="w-full min-h-[46px] rounded-2xl bg-rose-500/12 border border-rose-500/25 text-rose-500 dark:text-rose-400 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          {config?.mode === 'live' ? 'Disconnect & Lock' : 'Exit Demo / Connect Live Sheet'}
        </button>
    </ModalSheet>
  );
};
