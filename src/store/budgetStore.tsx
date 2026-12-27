import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { commitMutations, readAllBudget } from '../api/sheetsClient';
import { computeBudget } from '../engine/calculator';
import { createDemoBudget } from '../engine/demoData';
import { buildSandboxDiff, type SandboxDiffResult } from '../engine/sandboxDiff';
import type { BudgetDocument, ComputedBudget, MutationOp, TabId, ThemeMode } from '../engine/types';

const CONFIG_KEY = 'sb_config_v1';
const CACHE_KEY = 'sb_cached_doc_v1';
const PREFS_KEY = 'sb_prefs_v1';

export interface ConnectionConfig {
  mode: 'live' | 'demo';
  url: string;
  pin: string;
}

export interface DevicePrefs {
  theme: ThemeMode;
  defaultTab: TabId;
}

interface BudgetContextValue {
  config: ConnectionConfig | null;
  setupPrefillUrl: string;
  prefs: DevicePrefs;
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  setTheme: (theme: ThemeMode) => void;
  setDefaultTab: (tab: TabId) => void;

  liveDoc: BudgetDocument | null;
  activeDoc: BudgetDocument | null;
  liveComputed: ComputedBudget | null;
  activeComputed: ComputedBudget | null;

  syncStatus: 'idle' | 'syncing' | 'saving' | 'error';
  syncError: string | null;
  lastSyncedAt: string | null;
  isOffline: boolean;

  sandboxActive: boolean;
  sandboxDiff: SandboxDiffResult;
  toggleSandbox: () => void;
  resetSandbox: () => void;
  updateSandboxDoc: (updater: (draft: BudgetDocument) => void) => void;
  commitSandbox: () => Promise<void>;

  connectLive: (url: string, pin: string) => Promise<void>;
  startDemo: () => void;
  disconnect: () => void;
  clearCache: () => void;
  refreshNow: () => Promise<void>;
  applyEdit: (updater: (draft: BudgetDocument) => void, ops: MutationOp[]) => Promise<void>;
  generateSetupLink: () => string | null;
}

const BudgetContext = createContext<BudgetContextValue | null>(null);

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function applyThemeToDom(theme: ThemeMode) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.classList.toggle('light', !isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDark ? '#090D16' : '#F3F6FB');
}

function parseSetupHash(): string {
  try {
    const hash = window.location.hash || '';
    const match = hash.match(/setup=([A-Za-z0-9\-_=]+)/);
    if (!match) return '';
    const b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(b64);
    if (decoded.startsWith('https://')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return decoded;
    }
  } catch {
    // ignore malformed hash
  }
  return '';
}

export const BudgetProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [setupPrefillUrl] = useState<string>(() => parseSetupHash());
  const [config, setConfig] = useState<ConnectionConfig | null>(() => loadJson<ConnectionConfig | null>(CONFIG_KEY, null));
  const [prefs, setPrefs] = useState<DevicePrefs>(() =>
    loadJson<DevicePrefs>(PREFS_KEY, { theme: 'dark', defaultTab: 'household' })
  );
  const [activeTab, setActiveTab] = useState<TabId>(() => prefs.defaultTab || 'household');

  const [liveDoc, setLiveDoc] = useState<BudgetDocument | null>(() => {
    const cached = loadJson<{ doc: BudgetDocument; fetchedAt: string } | null>(CACHE_KEY, null);
    if (cached?.doc) return cached.doc;
    return null;
  });
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => {
    const cached = loadJson<{ doc: BudgetDocument; fetchedAt: string } | null>(CACHE_KEY, null);
    return cached?.fetchedAt || null;
  });

  const [sandboxActive, setSandboxActive] = useState(false);
  const [sandboxDoc, setSandboxDoc] = useState<BudgetDocument | null>(null);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'saving' | 'error'>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);

  useEffect(() => {
    applyThemeToDom(prefs.theme);
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  }, [prefs]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshLive = useCallback(async (cfg: ConnectionConfig) => {
    if (cfg.mode !== 'live') return;
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const { data, fetchedAt } = await readAllBudget(cfg.url, cfg.pin);
      setLiveDoc(data);
      setLastSyncedAt(fetchedAt);
      localStorage.setItem(CACHE_KEY, JSON.stringify({ doc: data, fetchedAt }));
      setSyncStatus('idle');
    } catch (err) {
      setSyncStatus('error');
      setSyncError(err instanceof Error ? err.message : 'Unable to sync with Google Sheets.');
    }
  }, []);

  // Background refresh on boot when live config exists (instant cached boot!)
  useEffect(() => {
    if (config?.mode === 'live') {
      void refreshLive(config);
    } else if (config?.mode === 'demo' && !liveDoc) {
      setLiveDoc(createDemoBudget());
      setLastSyncedAt(new Date().toISOString());
    }
  }, [config, refreshLive]);

  const setTheme = useCallback((theme: ThemeMode) => {
    setPrefs((prev) => ({ ...prev, theme }));
  }, []);

  const setDefaultTab = useCallback((defaultTab: TabId) => {
    setPrefs((prev) => ({ ...prev, defaultTab }));
  }, []);

  const connectLive = useCallback(async (url: string, pin: string) => {
    setSyncStatus('syncing');
    setSyncError(null);
    const { data, fetchedAt } = await readAllBudget(url, pin);
    const nextCfg: ConnectionConfig = { mode: 'live', url: url.trim(), pin };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(nextCfg));
    localStorage.setItem(CACHE_KEY, JSON.stringify({ doc: data, fetchedAt }));
    setConfig(nextCfg);
    setLiveDoc(data);
    setLastSyncedAt(fetchedAt);
    setSandboxActive(false);
    setSandboxDoc(null);
    setSyncStatus('idle');
  }, []);

  const startDemo = useCallback(() => {
    const demo = createDemoBudget();
    const now = new Date().toISOString();
    const nextCfg: ConnectionConfig = { mode: 'demo', url: '', pin: '' };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(nextCfg));
    setConfig(nextCfg);
    setLiveDoc(demo);
    setLastSyncedAt(now);
    setSandboxActive(false);
    setSandboxDoc(null);
    setSyncStatus('idle');
    setSyncError(null);
  }, []);

  const disconnect = useCallback(() => {
    localStorage.removeItem(CONFIG_KEY);
    localStorage.removeItem(CACHE_KEY);
    setConfig(null);
    setLiveDoc(null);
    setSandboxActive(false);
    setSandboxDoc(null);
    setLastSyncedAt(null);
    setSyncStatus('idle');
    setSyncError(null);
  }, []);

  const clearCache = useCallback(() => {
    localStorage.removeItem(CACHE_KEY);
    if (config?.mode === 'live') {
      void refreshLive(config);
    }
  }, [config, refreshLive]);

  const refreshNow = useCallback(async () => {
    if (!config) return;
    if (config.mode === 'demo') {
      setLastSyncedAt(new Date().toISOString());
      return;
    }
    await refreshLive(config);
  }, [config, refreshLive]);

  const toggleSandbox = useCallback(() => {
    setSandboxActive((prev) => {
      if (!prev && liveDoc) {
        setSandboxDoc(structuredClone(liveDoc));
        return true;
      }
      setSandboxDoc(null);
      return false;
    });
  }, [liveDoc]);

  const resetSandbox = useCallback(() => {
    if (liveDoc) {
      setSandboxDoc(structuredClone(liveDoc));
    }
  }, [liveDoc]);

  const updateSandboxDoc = useCallback((updater: (draft: BudgetDocument) => void) => {
    setSandboxDoc((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      updater(next);
      return next;
    });
  }, []);

  const applyEdit = useCallback(
    async (updater: (draft: BudgetDocument) => void, ops: MutationOp[]) => {
      if (!liveDoc || !config) return;

      if (sandboxActive) {
        updateSandboxDoc(updater);
        return;
      }

      // Optimistic local update
      const prevDoc = liveDoc;
      const optimistic = structuredClone(liveDoc);
      updater(optimistic);
      setLiveDoc(optimistic);

      if (config.mode === 'demo') {
        setLastSyncedAt(new Date().toISOString());
        return;
      }

      setSyncStatus('saving');
      setSyncError(null);
      try {
        const { data, fetchedAt } = await commitMutations(config.url, config.pin, ops);
        setLiveDoc(data);
        setLastSyncedAt(fetchedAt);
        localStorage.setItem(CACHE_KEY, JSON.stringify({ doc: data, fetchedAt }));
        setSyncStatus('idle');
      } catch (err) {
        // Roll back on failure
        setLiveDoc(prevDoc);
        setSyncStatus('error');
        const msg = err instanceof Error ? err.message : 'Failed to save change.';
        setSyncError(msg);
        throw err;
      }
    },
    [liveDoc, config, sandboxActive, updateSandboxDoc]
  );

  const sandboxDiff = useMemo<SandboxDiffResult>(() => {
    if (!sandboxActive || !liveDoc || !sandboxDoc) {
      return { ops: [], summaries: [] };
    }
    return buildSandboxDiff(liveDoc, sandboxDoc);
  }, [sandboxActive, liveDoc, sandboxDoc]);

  const commitSandbox = useCallback(async () => {
    if (!config || !sandboxDoc || sandboxDiff.ops.length === 0) return;

    if (config.mode === 'demo') {
      setLiveDoc(structuredClone(sandboxDoc));
      setLastSyncedAt(new Date().toISOString());
      setSandboxActive(false);
      setSandboxDoc(null);
      return;
    }

    setSyncStatus('saving');
    setSyncError(null);
    try {
      const { data, fetchedAt } = await commitMutations(config.url, config.pin, sandboxDiff.ops);
      setLiveDoc(data);
      setLastSyncedAt(fetchedAt);
      localStorage.setItem(CACHE_KEY, JSON.stringify({ doc: data, fetchedAt }));
      setSandboxActive(false);
      setSandboxDoc(null);
      setSyncStatus('idle');
    } catch (err) {
      setSyncStatus('error');
      const msg = err instanceof Error ? err.message : 'Failed to commit sandbox changes.';
      setSyncError(msg);
      throw err;
    }
  }, [config, sandboxDoc, sandboxDiff.ops]);

  const generateSetupLink = useCallback((): string | null => {
    if (!config || config.mode !== 'live' || !config.url) return null;
    const encoded = btoa(config.url).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const base = window.location.origin + window.location.pathname;
    return `${base}#setup=${encoded}`;
  }, [config]);

  const activeDoc = sandboxActive && sandboxDoc ? sandboxDoc : liveDoc;
  const liveComputed = useMemo(() => (liveDoc ? computeBudget(liveDoc) : null), [liveDoc]);
  const activeComputed = useMemo(() => (activeDoc ? computeBudget(activeDoc) : null), [activeDoc]);

  const value: BudgetContextValue = {
    config,
    setupPrefillUrl,
    prefs,
    activeTab,
    setActiveTab,
    setTheme,
    setDefaultTab,
    liveDoc,
    activeDoc,
    liveComputed,
    activeComputed,
    syncStatus,
    syncError,
    lastSyncedAt,
    isOffline,
    sandboxActive,
    sandboxDiff,
    toggleSandbox,
    resetSandbox,
    updateSandboxDoc,
    commitSandbox,
    connectLive,
    startDemo,
    disconnect,
    clearCache,
    refreshNow,
    applyEdit,
    generateSetupLink,
  };

  return <BudgetContext.Provider value={value}>{children}</BudgetContext.Provider>;
};

export function useBudget(): BudgetContextValue {
  const ctx = useContext(BudgetContext);
  if (!ctx) throw new Error('useBudget must be used inside BudgetProvider');
  return ctx;
}
