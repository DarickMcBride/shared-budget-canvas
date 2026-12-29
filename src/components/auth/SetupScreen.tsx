import React, { useReducer, useState } from 'react';
import { Eye, EyeOff, KeyRound, Link2, Loader2, Sparkles } from 'lucide-react';
import { deploymentId, validDeviceKey } from '../../api/sheetsClient';
import { useBudget } from '../../store/budgetStore';

export interface SetupFormState {
  url: string;
  editingUrl: boolean;
  key: string;
  showKey: boolean;
  trusted: boolean;
  ownerDeployment: string;
  error: string | null;
}

export type SetupFormAction =
  | { type: 'startEditingUrl' }
  | { type: 'cancelEditingUrl'; savedBridgeUrl: string }
  | { type: 'forgetUrl' }
  | { type: 'setUrl'; url: string }
  | { type: 'setKey'; key: string }
  | { type: 'toggleShowKey' }
  | { type: 'setTrusted'; trusted: boolean }
  | { type: 'setOwnerDeployment'; ownerDeployment: string }
  | { type: 'setError'; error: string | null };

export function createInitialSetupState(savedBridgeUrl: string, incomingSetupUrl: string): SetupFormState {
  return {
    url: incomingSetupUrl || savedBridgeUrl,
    editingUrl: !savedBridgeUrl || !!incomingSetupUrl,
    key: '',
    showKey: false,
    trusted: false,
    ownerDeployment: '',
    error: null,
  };
}

export function setupFormReducer(state: SetupFormState, action: SetupFormAction): SetupFormState {
  switch (action.type) {
    case 'startEditingUrl':
      return { ...state, editingUrl: true };
    case 'cancelEditingUrl': {
      const destinationChanged = state.url.trim() !== action.savedBridgeUrl.trim();
      return {
        ...state,
        url: action.savedBridgeUrl,
        editingUrl: false,
        trusted: false,
        ownerDeployment: '',
        error: null,
        ...(destinationChanged ? { key: '', showKey: false } : {}),
      };
    }
    case 'forgetUrl':
      return {
        ...state,
        url: '',
        editingUrl: true,
        key: '',
        showKey: false,
        trusted: false,
        ownerDeployment: '',
        error: null,
      };
    case 'setUrl': {
      if (action.url === state.url) return state;
      return {
        ...state,
        url: action.url,
        trusted: false,
        ownerDeployment: '',
        key: '',
        showKey: false,
        error: null,
      };
    }
    case 'setKey':
      return { ...state, key: action.key };
    case 'toggleShowKey':
      return { ...state, showKey: !state.showKey };
    case 'setTrusted':
      return { ...state, trusted: action.trusted };
    case 'setOwnerDeployment':
      return { ...state, ownerDeployment: action.ownerDeployment };
    case 'setError':
      return { ...state, error: action.error };
  }
}

export const SetupScreen: React.FC = () => {
  const { connectLive, startDemo, setupPrefillUrl, savedBridgeUrl, forgetSavedBridgeUrl, syncError } = useBudget();
  const incomingSetupUrl = setupPrefillUrl && setupPrefillUrl !== savedBridgeUrl ? setupPrefillUrl : '';
  const [state, dispatch] = useReducer(
    setupFormReducer,
    { savedBridgeUrl, incomingSetupUrl },
    ({ savedBridgeUrl: saved, incomingSetupUrl: incoming }) => createInitialSetupState(saved, incoming)
  );
  const trimmedUrl = state.url.trim();
  const destination = deploymentId(trimmedUrl);
  const usingSavedUrl = !!savedBridgeUrl && !incomingSetupUrl && trimmedUrl === savedBridgeUrl;
  const needsOwnerId = !!incomingSetupUrl && trimmedUrl === incomingSetupUrl;
  const deploymentVerified = !!destination && (
    usingSavedUrl ? true : needsOwnerId ? state.ownerDeployment.trim() === destination : state.trusted
  );
  const looksLikeSheetUrl = /^https?:\/\/docs\.google\.com\/spreadsheets\//i.test(trimmedUrl);
  const [loading, setLoading] = useState(false);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deploymentVerified) {
      dispatch({ type: 'setError', error: 'Verify the Apps Script deployment with your workbook owner first.' });
      return;
    }
    if (!validDeviceKey(state.key.trim())) {
      dispatch({ type: 'setError', error: 'Enter the device key provided by your workbook owner.' });
      return;
    }
    setLoading(true);
    dispatch({ type: 'setError', error: null });
    try {
      await connectLive(trimmedUrl, state.key.trim());
    } catch (err) {
      dispatch({ type: 'setError', error: err instanceof Error ? err.message : 'Unable to connect to Google Sheets.' });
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

        <form onSubmit={handleConnect} autoComplete="on" className="surface-card rounded-3xl p-6 space-y-4 shadow-xl shadow-black/20">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="bridge-url" className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                Apps Script Web App URL
              </label>
              {savedBridgeUrl && !incomingSetupUrl && (
                state.editingUrl ? (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'cancelEditingUrl', savedBridgeUrl })}
                      className="text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        forgetSavedBridgeUrl();
                        dispatch({ type: 'forgetUrl' });
                      }}
                      className="text-rose-500 hover:text-rose-400 font-medium cursor-pointer"
                    >
                      Forget
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">Saved on this device</span>
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'startEditingUrl' })}
                      className="text-sky-600 dark:text-sky-400 hover:underline font-medium cursor-pointer"
                    >
                      Change
                    </button>
                  </div>
                )
              )}
            </div>
            <input
              id="bridge-url"
              name="username"
              type="url"
              value={state.url}
              readOnly={!state.editingUrl}
              onChange={(e) => dispatch({ type: 'setUrl', url: e.target.value })}
              placeholder="https://script.google.com/macros/s/.../exec"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              className={`w-full rounded-2xl surface-elevated px-4 py-3 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50 ${
                !state.editingUrl ? 'opacity-80 text-xs truncate' : ''
              }`}
            />
            {looksLikeSheetUrl && (
              <p className="text-xs text-amber-600 dark:text-amber-300 leading-relaxed">
                Use the Apps Script Web App URL (https://script.google.com/macros/s/.../exec) from Extensions → Apps Script → Deploy, not the Google Sheets link.
              </p>
            )}
          </div>

          {!usingSavedUrl && (needsOwnerId ? (
            <label className="block text-sm">
              Deployment ID from your workbook owner
              <input className="mt-1 w-full rounded-xl surface-elevated px-3 py-2" value={state.ownerDeployment}
                onChange={(event) => dispatch({ type: 'setOwnerDeployment', ownerDeployment: event.target.value })} autoCapitalize="none" spellCheck={false} />
            </label>
          ) : (
            <label className="flex gap-2 text-sm">
              <input type="checkbox" checked={state.trusted} onChange={(event) => dispatch({ type: 'setTrusted', trusted: event.target.checked })} />
              I copied this deployment URL from my workbook owner or Apps Script.
            </label>
          ))}

          <div className="space-y-1.5">
            <label htmlFor="device-key" className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              Device key
            </label>
            <div className="relative">
              <input
                key={destination || 'none'}
                id="device-key"
                name="password"
                type={state.showKey ? 'text' : 'password'}
                value={state.key}
                onChange={(e) => dispatch({ type: 'setKey', key: e.target.value })}
                placeholder="Enter device key"
                autoComplete="current-password"
                autoCapitalize="none"
                spellCheck={false}
                disabled={!deploymentVerified}
                className="w-full rounded-2xl surface-elevated px-4 py-3 pr-12 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
              />
              <button
                type="button"
                disabled={!deploymentVerified}
                onClick={() => dispatch({ type: 'toggleShowKey' })}
                aria-label={state.showKey ? 'Hide device key' : 'Show device key'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-200 disabled:opacity-40"
              >
                {state.showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {(state.error || syncError) && (
            <div role="alert" className="rounded-2xl bg-rose-500/12 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-500 dark:text-rose-300">
              {state.error || syncError}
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
          After you connect, this browser remembers only the verified deployment URL. Your device key and budget stay in memory until you close or disconnect, and your password manager (such as iCloud Keychain) can save and autofill the key. An interrupted save leaves only its recovery ID and deployment URL in this tab’s session storage.
        </p>
      </div>
    </div>
  );
};
