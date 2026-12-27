import type { BudgetDocument, MutationOp } from '../engine/types';

export interface SheetsApiResponse {
  ok: boolean;
  version?: string;
  fetchedAt?: string;
  applied?: number;
  data?: BudgetDocument;
  error?: string;
  message?: string;
}

export async function pingAppsScript(url: string): Promise<{ ok: boolean; configured?: boolean; message?: string }> {
  const res = await fetch(url.trim(), { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Endpoint returned HTTP ${res.status}`);
  }
  return res.json();
}

export async function readAllBudget(url: string, pin: string): Promise<{ data: BudgetDocument; fetchedAt: string }> {
  // Use text/plain to send a CORS "simple request" (no OPTIONS preflight on Apps Script / iOS Safari)
  const res = await fetch(url.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ pin, action: 'readAll' }),
  });
  if (!res.ok) {
    throw new Error(`Sync failed (HTTP ${res.status})`);
  }
  const json: SheetsApiResponse = await res.json();
  if (!json.ok || !json.data) {
    throw new Error(json.message || json.error || 'Failed to read spreadsheet data.');
  }
  return { data: json.data, fetchedAt: json.fetchedAt || new Date().toISOString() };
}

export async function commitMutations(
  url: string,
  pin: string,
  ops: MutationOp[]
): Promise<{ data: BudgetDocument; fetchedAt: string; applied: number }> {
  const res = await fetch(url.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ pin, action: 'batchMutate', ops }),
  });
  if (!res.ok) {
    throw new Error(`Save failed (HTTP ${res.status})`);
  }
  const json: SheetsApiResponse = await res.json();
  if (!json.ok || !json.data) {
    throw new Error(json.message || json.error || 'Failed to save changes to Google Sheets.');
  }
  return {
    data: json.data,
    fetchedAt: json.fetchedAt || new Date().toISOString(),
    applied: json.applied ?? ops.length,
  };
}
