import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({}));
vi.mock('../src/store/budgetStore', async () => {
  const actual = await vi.importActual('../src/store/budgetStore');
  return { ...actual, useBudget: () => state };
});

import { readSavedBridgeUrl, writeSavedBridgeUrl } from '../src/store/budgetStore';
import { validDeviceKey } from '../src/api/sheetsClient';
import { createInitialSetupState, SetupScreen, setupFormReducer } from '../src/components/auth/SetupScreen';

const SYNTHETIC_URL = 'https://script.google.com/macros/s/synthetic-deployment/exec';
const OTHER_URL = 'https://script.google.com/macros/s/other-synthetic-deployment/exec';
const SYNTHETIC_KEY = 'k'.repeat(32);

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

describe('saved bridge URL storage helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists valid Apps Script URLs, rejects non-Apps-Script URLs, and clears on empty', () => {
    vi.stubGlobal('localStorage', createMemoryStorage());

    writeSavedBridgeUrl(SYNTHETIC_URL);
    expect(readSavedBridgeUrl()).toBe(SYNTHETIC_URL);

    writeSavedBridgeUrl('https://docs.google.com/spreadsheets/d/fake-sheet-id/edit');
    expect(readSavedBridgeUrl()).toBe('');

    writeSavedBridgeUrl(SYNTHETIC_URL);
    expect(readSavedBridgeUrl()).toBe(SYNTHETIC_URL);

    writeSavedBridgeUrl('');
    expect(readSavedBridgeUrl()).toBe('');
  });
});

describe('SetupScreen', () => {
  beforeEach(() => {
    Object.assign(state, {
      connectLive: vi.fn(),
      startDemo: vi.fn(),
      forgetSavedBridgeUrl: vi.fn(),
      setupPrefillUrl: '',
      savedBridgeUrl: '',
      syncError: null,
    });
  });

  const renderSetup = () => renderToStaticMarkup(createElement(SetupScreen));

  it('renders first-time verification with username/password autofill attributes and disabled key input', () => {
    const html = renderSetup();
    expect(html).toContain('name="username"');
    expect(html).toContain('autoComplete="username"');
    expect(html).toContain('I copied this deployment URL');
    expect(html).toContain('name="password"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toMatch(/id="device-key"[^>]*disabled=""/);
  });

  it('renders returning visit with saved URL readOnly, no trust checkbox, and enabled key input', () => {
    state.savedBridgeUrl = SYNTHETIC_URL;
    const html = renderSetup();
    expect(html).toContain(SYNTHETIC_URL);
    expect(html).toContain('Saved on this device');
    expect(html).toContain('Change');
    expect(html).toMatch(/id="bridge-url"[^>]*readOnly=""/i);
    expect(html).not.toContain('I copied this deployment URL');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).not.toMatch(/id="device-key"[^>]*disabled=""/);
  });

  it('requires workbook owner deployment ID when an incoming #setup link differs from saved URL', () => {
    state.savedBridgeUrl = SYNTHETIC_URL;
    state.setupPrefillUrl = OTHER_URL;
    const html = renderSetup();
    expect(html).toContain(OTHER_URL);
    expect(html).toContain('Deployment ID from your workbook owner');
    expect(html).toMatch(/id="device-key"[^>]*disabled=""/);
  });

  it('treats an incoming #setup link matching the saved URL as already verified', () => {
    state.savedBridgeUrl = SYNTHETIC_URL;
    state.setupPrefillUrl = SYNTHETIC_URL;
    const html = renderSetup();
    expect(html).toContain('Saved on this device');
    expect(html).not.toContain('Deployment ID from your workbook owner');
    expect(html).not.toMatch(/id="device-key"[^>]*disabled=""/);
  });

  it('clears the device key and visibility when forgetting or changing deployments', () => {
    // 1. Returning visit -> fill synthetic key + show -> Change -> Forget -> enter new URL -> trust
    let form = createInitialSetupState(SYNTHETIC_URL, '');
    form = setupFormReducer(form, { type: 'setKey', key: SYNTHETIC_KEY });
    form = setupFormReducer(form, { type: 'toggleShowKey' });
    expect(form.key).toBe(SYNTHETIC_KEY);
    expect(form.showKey).toBe(true);

    form = setupFormReducer(form, { type: 'startEditingUrl' });
    form = setupFormReducer(form, { type: 'forgetUrl' });
    expect(form.url).toBe('');
    expect(form.key).toBe('');
    expect(form.showKey).toBe(false);

    form = setupFormReducer(form, { type: 'setUrl', url: OTHER_URL });
    form = setupFormReducer(form, { type: 'setTrusted', trusted: true });
    expect(form.url).toBe(OTHER_URL);
    expect(form.trusted).toBe(true);
    expect(form.key).toBe('');
    expect(form.showKey).toBe(false);
    expect(validDeviceKey(form.key.trim())).toBe(false);

    // 2. Direct URL change without Forget clears key, visibility, and verification state
    form = setupFormReducer(form, { type: 'setKey', key: SYNTHETIC_KEY });
    form = setupFormReducer(form, { type: 'toggleShowKey' });
    form = setupFormReducer(form, { type: 'setOwnerDeployment', ownerDeployment: 'other-synthetic-deployment' });
    form = setupFormReducer(form, { type: 'setUrl', url: SYNTHETIC_URL });
    expect(form.key).toBe('');
    expect(form.showKey).toBe(false);
    expect(form.trusted).toBe(false);
    expect(form.ownerDeployment).toBe('');

    // 3. Cancel after editing to another deployment clears the temporary key and visibility
    form = createInitialSetupState(SYNTHETIC_URL, '');
    form = setupFormReducer(form, { type: 'startEditingUrl' });
    form = setupFormReducer(form, { type: 'setUrl', url: OTHER_URL });
    form = setupFormReducer(form, { type: 'setTrusted', trusted: true });
    form = setupFormReducer(form, { type: 'setKey', key: SYNTHETIC_KEY });
    form = setupFormReducer(form, { type: 'toggleShowKey' });
    form = setupFormReducer(form, { type: 'cancelEditingUrl', savedBridgeUrl: SYNTHETIC_URL });
    expect(form.url).toBe(SYNTHETIC_URL);
    expect(form.editingUrl).toBe(false);
    expect(form.key).toBe('');
    expect(form.showKey).toBe(false);
  });
});
