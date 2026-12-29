import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { commitMutations, deploymentId, readAllBudget, reconcileMutation, SheetsError, validDeviceKey } from '../api/sheetsClient';
import { computeBudget } from '../engine/calculator';
import { createDemoBudget } from '../engine/demoData';
import { buildSandboxDiff, type SandboxDiffResult } from '../engine/sandboxDiff';
import type { BudgetDocument, ComputedBudget, MutationOp, TabId, ThemeMode } from '../engine/types';

const PREFS_KEY = 'sb_prefs_v1';
const PENDING_KEY = 'sb_pending_save_v2:';
const SAVED_URL_KEY = 'sb_bridge_url_v2';

interface Connection {
  mode: 'live' | 'demo';
  url: string;
  key: string;
}

interface Snapshot {
  data: BudgetDocument;
  fetchedAt: string;
}

type SaveResolution = 'committed' | 'cancelled' | 'expired' | undefined;

interface Sandbox {
  base: BudgetDocument;
  draft: BudgetDocument;
}

interface BudgetContextValue {
  config: Pick<Connection, 'mode'> | null;
  setupPrefillUrl: string;
  savedBridgeUrl: string;
  forgetSavedBridgeUrl: () => void;
  prefs: { theme: ThemeMode; defaultTab: TabId };
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  setTheme: (theme: ThemeMode) => void;
  setDefaultTab: (tab: TabId) => void;
  liveDoc: BudgetDocument | null;
  activeDoc: BudgetDocument | null;
  sandboxBaseComputed: ComputedBudget | null;
  activeComputed: ComputedBudget | null;
  syncStatus: 'idle' | 'syncing' | 'saving' | 'error' | 'unknown';
  syncError: string | null;
  syncNotice: string | null;
  lastSyncedAt: string | null;
  isOffline: boolean;
  canWrite: boolean;
  sandboxActive: boolean;
  sandboxConflict: boolean;
  sandboxDiff: SandboxDiffResult;
  toggleSandbox: () => void;
  resetSandbox: () => void;
  updateSandboxDoc: (updater: (draft: BudgetDocument) => void) => void;
  commitSandbox: (review: SandboxDiffResult) => Promise<void>;
  connectLive: (url: string, key: string) => Promise<void>;
  startDemo: () => void;
  disconnect: () => void;
  refreshNow: () => Promise<SaveResolution>;
  applyEdit: (updater: (draft: BudgetDocument) => void, openedFrom: BudgetDocument) => Promise<void>;
  generateSetupLink: () => string | null;
}

const BudgetContext = createContext<BudgetContextValue | null>(null);

function readPrefs(): BudgetContextValue['prefs'] {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
    if (saved && ['dark', 'light', 'system'].includes(saved.theme) &&
      ['household', '0', '1', '2'].includes(saved.defaultTab)) return saved;
  } catch { /* Preferences are optional. */ }
  return { theme: 'dark', defaultTab: 'household' };
}

export function readSavedBridgeUrl(): string {
  try {
    const saved = localStorage.getItem(SAVED_URL_KEY)?.trim() ?? '';
    return deploymentId(saved) ? saved : '';
  } catch {
    return '';
  }
}

export function writeSavedBridgeUrl(url: string): void {
  try {
    const trimmed = url.trim();
    if (deploymentId(trimmed)) localStorage.setItem(SAVED_URL_KEY, trimmed);
    else localStorage.removeItem(SAVED_URL_KEY);
  } catch { /* Storage may be disabled. */ }
}

function parseSetupHash(): string {
  try {
    const match = window.location.hash.match(/^#setup=([A-Za-z0-9_-]{1,512})$/);
    if (!match) return '';
    const decoded = atob(match[1].replace(/-/g, '+').replace(/_/g, '/'));
    return deploymentId(decoded) ? decoded : '';
  } catch {
    return '';
  }
}

function pendingSave(url: string): string | null {
  try {
    const id = sessionStorage.getItem(PENDING_KEY + url);
    return id && /^\d{13}-[0-9a-f-]{36}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function forgetPendingSave(url: string, id: string) {
  try {
    if (pendingSave(url) === id) sessionStorage.removeItem(PENDING_KEY + url);
  } catch { /* Rechecking an acknowledged receipt is safe. */ }
}

const definiteRejections = new Set(['CONFIGURATION', 'ACCESS_DENIED', 'THROTTLED', 'LAYOUT', 'AMBIGUOUS_PAYEE', 'CONFLICT',
  'NO_SPACE', 'INVALID_LABEL', 'INVALID_AMOUNT', 'INVALID_TARGET', 'INVALID_REQUEST',
  'PROTECTED_FORMULA', 'ID_REUSED', 'SAVE_CANCELLED']);

export const BudgetProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [setupPrefillUrl, setSetupPrefillUrl] = useState(parseSetupHash);
  const [savedBridgeUrl, setSavedBridgeUrl] = useState(readSavedBridgeUrl);
  const [prefs, setPrefs] = useState(readPrefs);
  const [activeTab, setActiveTab] = useState<TabId>(() => prefs.defaultTab);
  const [config, setConfig] = useState<Connection | null>(null);
  const [live, setLive] = useState<Snapshot | null>(null);
  const [sandbox, setSandbox] = useState<Sandbox | null>(null);
  const [syncStatus, setSyncStatus] = useState<BudgetContextValue['syncStatus']>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);
  const connection = useRef<Connection | null>(null);
  const request = useRef<AbortController | null>(null);
  const liveRef = useRef<Snapshot | null>(null);
  const activeSave = useRef<string | null>(null);
  const draftSave = useRef<string | null>(null);
  const writeBlocked = useRef(false);

  useEffect(() => {
    if (window.location.hash.startsWith('#setup=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    try {
      localStorage.removeItem('sb_config_v1');
      localStorage.removeItem('sb_cached_doc_v1');
    } catch { /* The app can run with local storage disabled. */ }
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    function applyTheme() {
      const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && query.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.classList.toggle('light', !dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#090D16' : '#F3F6FB');
    }
    applyTheme();
    query.addEventListener('change', applyTheme);
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* Optional. */ }
    return () => query.removeEventListener('change', applyTheme);
  }, [prefs]);

  function setSnapshot(snapshot: Snapshot | null) {
    liveRef.current = snapshot;
    setLive(snapshot);
  }

  function replaceConnection(next: Connection | null) {
    request.current?.abort();
    request.current = null;
    connection.current = next;
    activeSave.current = null;
    draftSave.current = null;
    writeBlocked.current = false;
    setConfig(next);
    setSnapshot(null);
    setSandbox(null);
    setActiveTab(prefs.defaultTab);
    setSyncStatus('idle');
    setSyncError(null);
    setSyncNotice(null);
  }

  async function run(cfg: Connection, action: (signal: AbortSignal, current: () => boolean) => Promise<void>) {
    if (request.current) throw new Error('Wait for the current sheet request to finish.');
    const controller = new AbortController();
    request.current = controller;
    const current = () => connection.current === cfg && request.current === controller;
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      await action(controller.signal, current);
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) request.current = null;
    }
  }

  async function refresh(cfg: Connection): Promise<SaveResolution> {
    if (cfg.mode !== 'live' || connection.current !== cfg || request.current || !navigator.onLine) return;
    let resolution: SaveResolution;
    await run(cfg, async (signal, current) => {
      setSyncStatus('syncing');
      setSyncError(null);
      const id = activeSave.current ?? pendingSave(cfg.url);
      try {
        let snapshot: Snapshot | null = null;
        let notice: string | null = null;
        if (id) {
          try {
            const result = await reconcileMutation(cfg.url, cfg.key, id, signal);
            snapshot = result.snapshot;
            notice = 'The previous save was confirmed.';
            if (!current()) return;
            resolution = 'committed';
            if (draftSave.current === id) setSandbox(null);
          } catch (err) {
            if (!(err instanceof SheetsError) || !['SAVE_CANCELLED', 'REQUEST_EXPIRED'].includes(err.code)) throw err;
            if (!current()) return;
            notice = err.message;
            resolution = err.code === 'SAVE_CANCELLED' ? 'cancelled' : 'expired';
          }
          if (!current()) return;
          setSyncNotice(notice);
          forgetPendingSave(cfg.url, id);
          activeSave.current = null;
          draftSave.current = null;
        }
        snapshot ??= await readAllBudget(cfg.url, cfg.key, signal);
        if (!current()) return;
        setSnapshot(snapshot);
        writeBlocked.current = false;
        setSyncNotice(notice);
        setSyncStatus('idle');
      } catch (err) {
        if (!current()) return;
        writeBlocked.current = true;
        setSyncStatus(activeSave.current || pendingSave(cfg.url) ? 'unknown' : 'error');
        setSyncError(err instanceof SheetsError ? err.message : 'Unable to refresh the sheet. Try again.');
      }
    });
    return resolution;
  }
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    const online = () => {
      setIsOffline(false);
      if (config && liveRef.current) void refreshRef.current(config);
    };
    const offline = () => setIsOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, [config]);

  async function connectLive(url: string, key: string) {
    const cleanUrl = url.trim();
    const cleanKey = key.trim();
    if (!deploymentId(cleanUrl) || !validDeviceKey(cleanKey)) throw new Error('Check the deployment URL and device key.');
    if (!navigator.onLine) throw new Error('Connect to the internet to unlock the workbook.');
    const cfg: Connection = { mode: 'live', url: cleanUrl, key: cleanKey };
    replaceConnection(cfg);
    await refresh(cfg);
    if (connection.current !== cfg) return;
    if (!liveRef.current) {
      // Keep the failed request out of the usable session. The setup form displays its error.
      connection.current = null;
      setConfig(null);
    } else {
      writeSavedBridgeUrl(cleanUrl);
      setSavedBridgeUrl(cleanUrl);
      setSetupPrefillUrl('');
    }
  }

  function forgetSavedBridgeUrl() {
    writeSavedBridgeUrl('');
    setSavedBridgeUrl('');
  }

  function startDemo() {
    replaceConnection({ mode: 'demo', url: '', key: '' });
    setSnapshot({ data: createDemoBudget(), fetchedAt: new Date().toISOString() });
  }

  function disconnect() {
    replaceConnection(null);
    setSetupPrefillUrl('');
  }

  async function save(cfg: Connection, ops: MutationOp[], base: BudgetDocument, isDraft = false): Promise<void> {
    if (!base.revision || liveRef.current?.data.revision !== base.revision) throw new SheetsError('CONFLICT');
    if (!navigator.onLine || writeBlocked.current || activeSave.current || pendingSave(cfg.url)) {
      throw new Error('Refresh the workbook and check any pending save before editing.');
    }
    if (request.current) throw new Error('Wait for the current sheet request to finish.');
    const id = Date.now() + '-' + crypto.randomUUID();
    try {
      sessionStorage.setItem(PENDING_KEY + cfg.url, id);
    } catch {
      throw new Error('Enable browser session storage so this device can recover an interrupted save.');
    }
    activeSave.current = id;
    if (isDraft) draftSave.current = id;
    await run(cfg, async (signal, current) => {
      setSyncStatus('saving');
      setSyncError(null);
      setSyncNotice(null);
      try {
        const result = await commitMutations(cfg.url, cfg.key, { requestId: id, baseRevision: base.revision!, ops }, signal);
        if (!current()) return;
        forgetPendingSave(cfg.url, id);
        activeSave.current = null;
        draftSave.current = null;
        if (result.snapshot) {
          setSnapshot(result.snapshot);
          setSyncStatus('idle');
          setSyncNotice('Saved to Google Sheets.');
        } else {
          writeBlocked.current = true;
          setSyncStatus('error');
          setSyncNotice('Saved to Google Sheets. Refresh to see the updated budget.');
        }
      } catch (err) {
        if (!current()) return;
        writeBlocked.current = true;
        if (err instanceof SheetsError && definiteRejections.has(err.code)) {
          forgetPendingSave(cfg.url, id);
          activeSave.current = null;
          draftSave.current = null;
          setSyncStatus('error');
          setSyncError(err.message);
          throw err;
        }
        setSyncStatus('unknown');
        const unknown = new SheetsError('OUTCOME_UNKNOWN');
        setSyncError(unknown.message);
        throw unknown;
      }
    });
  }

  const liveDoc = live?.data ?? null;
  const activeDoc = sandbox?.draft ?? liveDoc;
  const sandboxBase = sandbox?.base;
  const sandboxBaseComputed = useMemo(() => sandboxBase ? computeBudget(sandboxBase) : null, [sandboxBase]);
  const activeComputed = useMemo(() => activeDoc && computeBudget(activeDoc), [activeDoc]);
  const sandboxDiff = useMemo(() => sandbox ? buildSandboxDiff(sandbox.base, sandbox.draft) : { ops: [], summaries: [] }, [sandbox]);
  const sandboxConflict = !!sandbox && (sandbox.base.revision ?? sandbox.base) !== (liveDoc?.revision ?? liveDoc);
  const canWrite = syncStatus === 'idle' && (config?.mode === 'demo' || (!!config && !isOffline));

  function updateSandboxDoc(updater: (draft: BudgetDocument) => void) {
    if (activeSave.current) return;
    setSandbox((current) => {
      if (!current) return null;
      const draft = structuredClone(current.draft);
      updater(draft);
      return { base: current.base, draft };
    });
  }

  function resetSandbox() {
    if (activeSave.current) return;
    if (sandboxDiff.ops.length && !window.confirm('Discard the unsaved What-If changes?')) return;
    const base = liveRef.current?.data;
    if (base) setSandbox({ base, draft: structuredClone(base) });
  }

  function toggleSandbox() {
    if (activeSave.current) return;
    if (sandbox) {
      if (sandboxDiff.ops.length && !window.confirm('Discard the unsaved What-If changes?')) return;
      setSandbox(null);
    } else {
      const base = liveRef.current?.data;
      if (base) setSandbox({ base, draft: structuredClone(base) });
    }
  }

  async function applyEdit(updater: (draft: BudgetDocument) => void, openedFrom: BudgetDocument) {
    if (!config || connection.current !== config || !liveRef.current) throw new Error('Reconnect to the sheet.');
    if (sandbox) {
      if (openedFrom !== sandbox.draft || activeSave.current) throw new SheetsError('CONFLICT');
      updateSandboxDoc(updater);
    } else if (config.mode === 'demo') {
      const data = structuredClone(liveRef.current.data);
      updater(data);
      setSnapshot({ data, fetchedAt: new Date().toISOString() });
    } else {
      const proposal = structuredClone(openedFrom);
      updater(proposal);
      const { ops } = buildSandboxDiff(openedFrom, proposal);
      if (ops.length) await save(config, ops, openedFrom);
    }
  }

  async function commitSandbox(review: SandboxDiffResult) {
    if (!config || !sandbox || !review.ops.length) return;
    if (sandboxConflict || JSON.stringify(review.ops) !== JSON.stringify(sandboxDiff.ops)) throw new SheetsError('CONFLICT');
    if (config.mode === 'demo') setSnapshot({ data: sandbox.draft, fetchedAt: new Date().toISOString() });
    else await save(config, review.ops, sandbox.base, true);
    if (connection.current === config) setSandbox(null);
  }

  function generateSetupLink() {
    if (config?.mode !== 'live') return null;
    const encoded = btoa(config.url).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return window.location.origin + window.location.pathname + '#setup=' + encoded;
  }

  return <BudgetContext.Provider value={{
    config: config && { mode: config.mode }, setupPrefillUrl, savedBridgeUrl, forgetSavedBridgeUrl, prefs, activeTab, setActiveTab,
    setTheme: (theme) => setPrefs((current) => ({ ...current, theme })),
    setDefaultTab: (defaultTab) => setPrefs((current) => ({ ...current, defaultTab })),
    liveDoc, activeDoc, sandboxBaseComputed, activeComputed, syncStatus, syncError, syncNotice,
    lastSyncedAt: live?.fetchedAt ?? null, isOffline, canWrite, sandboxActive: !!sandbox,
    sandboxConflict, sandboxDiff, toggleSandbox, resetSandbox, updateSandboxDoc, commitSandbox,
    connectLive, startDemo, disconnect, refreshNow: async () => config ? refresh(config) : undefined,
    applyEdit, generateSetupLink,
  }}>{children}</BudgetContext.Provider>;
};

export function useBudget(): BudgetContextValue {
  const value = useContext(BudgetContext);
  if (!value) throw new Error('useBudget must be used inside BudgetProvider');
  return value;
}
