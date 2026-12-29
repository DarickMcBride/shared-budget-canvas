import React, { useEffect, useState } from 'react';
import {
  FlaskConical,
  Home,
  Loader2,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
  WifiOff,
} from 'lucide-react';
import type { TabId } from '../../engine/types';
import { useBudget } from '../../store/budgetStore';
import { fmtRelativeTime, PERSON_ACCENTS } from '../../utils/format';

interface AppShellProps {
  children: React.ReactNode;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

export const AppShell: React.FC<AppShellProps> = ({
  children,
  onOpenSearch,
  onOpenSettings,
}) => {
  const {
    config,
    activeDoc,
    activeTab,
    setActiveTab,
    prefs,
    setTheme,
    syncStatus,
    syncError,
    syncNotice,
    lastSyncedAt,
    isOffline,
    refreshNow,
    sandboxActive,
    toggleSandbox,
  } = useBudget();

  const [, setTime] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTime((last) => last + 1), 15000);
    return () => clearInterval(timer);
  }, []);

  // Desktop Cmd/Ctrl+K shortcut for search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!document.querySelector('dialog[open]') && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenSearch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpenSearch]);

  if (!activeDoc) return null;

  const tabs: { id: TabId; label: string; dotClass?: string }[] = [
    { id: 'household', label: 'Household' },
    ...activeDoc.people.map((p, idx) => ({
      id: String(idx) as TabId,
      label: p.name,
      dotClass: PERSON_ACCENTS[idx]?.dot || 'bg-sky-400',
    })),
  ];

  const isDarkActive =
    prefs.theme === 'dark' ||
    (prefs.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div
      className={`canvas-backdrop min-h-dvh flex flex-col ${
        sandboxActive ? 'ring-2 ring-inset ring-amber-500/50' : ''
      }`}
    >
      {/* Top Translucent Header */}
      <header className="sticky top-0 z-30 pt-safe bg-[var(--bg-canvas)]/80 backdrop-blur-xl border-b border-[var(--border-subtle)]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          {/* Brand + Sync Pill */}
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="./icon.svg" alt="" className="w-8 h-8 rounded-xl shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight truncate">
                {activeDoc.title.replace(' (Demo)', '')}
              </div>
              <button
                type="button"
                onClick={() => void refreshNow()}
                disabled={isOffline || syncStatus === 'syncing' || syncStatus === 'saving'}
                className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 hover:text-sky-400 cursor-pointer"
              >
                {syncStatus === 'syncing' || syncStatus === 'saving' ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                    <span>{syncStatus === 'saving' ? 'Saving…' : 'Syncing…'}</span>
                  </>
                ) : config?.mode !== 'demo' && (syncStatus === 'unknown' || syncStatus === 'error') ? (
                  <span className="text-amber-500">{syncStatus === 'unknown' ? 'Check previous save' : `Stale · ${fmtRelativeTime(lastSyncedAt)}`}</span>
                ) : isOffline && config?.mode !== 'demo' ? (
                  <>
                    <WifiOff className="w-3 h-3 text-amber-400" />
                    <span>Offline · Last confirmed</span>
                  </>
                ) : config?.mode === 'demo' ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    <span>Demo Mode</span>
                  </>
                ) : (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span>Synced {fmtRelativeTime(lastSyncedAt)}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Desktop Segmented Navigation */}
          <nav className="hidden md:flex items-center p-1 rounded-2xl surface-card" aria-label="Main views">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                    active
                      ? 'bg-sky-500 text-slate-950 shadow-sm'
                      : 'text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.dotClass ? (
                    <span className={`w-2 h-2 rounded-full ${active ? 'bg-slate-950' : tab.dotClass}`} />
                  ) : (
                    <Home className="w-3.5 h-3.5" />
                  )}
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Action Buttons */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search and filter expenses"
              className="h-9 px-2.5 sm:px-3 rounded-xl surface-card hover:border-sky-500/40 flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span className="hidden lg:inline">Search</span>
            </button>

            <button
              type="button"
              onClick={toggleSandbox}
              aria-label="Toggle What-If scenario"
              className={`h-9 px-2.5 sm:px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold transition cursor-pointer ${
                sandboxActive
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25'
                  : 'surface-card text-slate-600 dark:text-slate-300 hover:border-amber-500/40'
              }`}
            >
              <FlaskConical className="w-4 h-4" />
              <span className="hidden sm:inline">What-If</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme(isDarkActive ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="hidden sm:flex w-9 h-9 rounded-xl surface-card items-center justify-center text-slate-600 dark:text-slate-300 hover:border-sky-500/40 cursor-pointer"
            >
              {isDarkActive ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings"
              className="w-9 h-9 rounded-xl surface-card flex items-center justify-center text-slate-600 dark:text-slate-300 hover:border-sky-500/40 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Sync error toast banner */}
      {syncNotice && <p role="status" className="max-w-7xl mx-auto px-4 py-2 text-sm">{syncNotice}</p>}
      {syncError && (
        <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3">
          <div className="rounded-2xl bg-rose-500/12 border border-rose-500/25 px-4 py-2.5 text-xs text-rose-500 dark:text-rose-300 flex items-center justify-between gap-2">
            <span role="alert">{syncError}</span>
            <button
              type="button"
              onClick={() => void refreshNow()}
              className="inline-flex items-center gap-1 font-semibold underline cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" /> {syncStatus === 'unknown' ? 'Check save' : 'Refresh'}
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Canvas Content */}
      <main
        className="budget-content flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-6"
      >
        {children}
      </main>

      {/* Mobile Frosted Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 pb-safe bg-[var(--bg-surface)]/90 backdrop-blur-xl border-t border-[var(--border-subtle)]"
      >
        <div className="grid grid-cols-4 h-16 px-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl transition cursor-pointer ${
                  active
                    ? 'text-sky-500 dark:text-sky-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {tab.dotClass ? (
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-slate-950 ${
                      tab.dotClass
                    } ${active ? 'ring-2 ring-sky-400/50 scale-105' : 'opacity-75'}`}
                  >
                    {tab.label.charAt(0)}
                  </span>
                ) : (
                  <Home className={`w-5 h-5 ${active ? 'scale-105' : ''}`} />
                )}
                <span className="text-[11px] font-semibold truncate max-w-[72px]">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
