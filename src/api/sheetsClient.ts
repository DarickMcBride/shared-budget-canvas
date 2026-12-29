import { reimbursementProblem } from '../engine/payees';
import type { BudgetDocument, MutationOp } from '../engine/types';

const VERSION = '2.2.0';

const messages: Record<string, string> = {
  CONFIGURATION: 'The bridge needs a workbook ID, the Sheets service, and device keys.',
  ACCESS_DENIED: 'This device key could not be verified. Check it with the workbook owner.',
  THROTTLED: 'Too many unsuccessful key checks. Wait ten minutes or check your device key.',
  AMBIGUOUS_PAYEE: 'A monthly expense matches both payees. Check the full labels and overlapping names in the sheet.',
  LAYOUT: 'The workbook does not match the supported layout. Check the setup guide.',
  CONFLICT: 'The sheet changed since you opened this edit. Refresh and review the current values.',
  NO_SPACE: 'This section has no prepared empty rows. Ask the workbook owner to add capacity.',
  INVALID_LABEL: 'Enter a valid label and select at most one household payee.',
  INVALID_AMOUNT: 'Enter an explicit amount with at most two decimal places.',
  INVALID_TARGET: 'This entry cannot be edited in its current section.',
  INVALID_REQUEST: 'The bridge could not accept these changes. Check that the app and bridge are up to date.',
  PROTECTED_FORMULA: 'This amount belongs to a spreadsheet formula. Edit its inputs in the sheet.',
  VERSION: 'Update the Apps Script bridge to match this version of the app.',
  BUSY: 'The bridge is busy. Wait briefly and try again.',
  ID_REUSED: 'This save identifier could not be used. Refresh and review your edit.',
  SAVE_CANCELLED: 'The previous save was cancelled before any changes were applied.',
  REQUEST_EXPIRED: 'The save receipt has expired. Review the latest sheet before entering the change again.',
  OUTCOME_UNKNOWN: 'The save outcome is uncertain. Check the save before making another edit.',
  UNAVAILABLE: 'The bridge is unavailable. Check the deployment and try refreshing.',
};

export class SheetsError extends Error {
  constructor(readonly code: string) {
    super(Object.hasOwn(messages, code) ? messages[code] : messages.UNAVAILABLE);
  }
}

export function deploymentId(value: string): string | null {
  return /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]{8,256})\/exec$/.exec(value.trim())?.[1] ?? null;
}

export function validDeviceKey(value: string): boolean {
  return /^[A-Za-z0-9_-]{32,128}$/.test(value);
}

type RecordValue = Record<string, unknown>;
const object = (value: unknown): value is RecordValue => !!value && typeof value === 'object' && !Array.isArray(value);
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const moneyItem = (value: unknown): value is RecordValue => object(value) && typeof value.id === 'string' &&
  Number.isSafeInteger(value.row) && Number(value.row) > 0 && typeof value.name === 'string' && number(value.amount) &&
  (value.chargeDate === undefined || typeof value.chargeDate === 'string');

const validAccount = (value: unknown) => value === 'Tax' || value === 'Mortgage' || value === 'Savings';

function isBudget(value: unknown): value is BudgetDocument {
  if (!object(value) || typeof value.monthlyFirst !== 'boolean' || typeof value.title !== 'string' || typeof value.updatedAt !== 'string' ||
    typeof value.revision !== 'string' || !/^[a-f0-9]{64}$/.test(value.revision) ||
    !Array.isArray(value.people) || value.people.length !== 3 || !object(value.sharedBills)) return false;
  const shared = value.sharedBills;
  const fields = ['firstLoan', 'secondLoan', 'extraMortgage', 'p3MortgageBase', 'propertyTaxesMonthly',
    'homeInsuranceAnnual', 'trashWater', 'smud', 'pge', 'p3Smud', 'p3Pge'];
  return fields.every((field) => number(shared[field])) && value.people.every((person, index) =>
    object(person) && person.index === index && typeof person.name === 'string' &&
    person.layout === ['detailed', 'allowance', 'compact'][index] &&
    (index === 1 ? number(person.monthlySpendingAllowance)
      : index === 0 ? (person.monthlySpendingAllowance === null || number(person.monthlySpendingAllowance))
      : person.monthlySpendingAllowance === null) &&
    ['incomeItems', 'yearlySubscriptions', 'yearlyBills', 'insuranceItems'].every((key) =>
      Array.isArray(person[key]) && person[key].every(moneyItem)) &&
    Array.isArray(person.monthlySubscriptions) && person.monthlySubscriptions.every((item) =>
      moneyItem(item) && validAccount(item.account) && typeof item.excludedFromTransfers === 'boolean') &&
    Array.isArray(person.categories) && person.categories.every((category) => typeof category === 'string') &&
    Array.isArray(person.expenses) && person.expenses.every((expense) =>
      moneyItem(expense) && (expense.weeklyAmount === null || number(expense.weeklyAmount)) &&
      (expense.formula === null || typeof expense.formula === 'string') &&
      (expense.category === null || typeof expense.category === 'string') &&
      (expense.account === null || validAccount(expense.account)) &&
      typeof expense.linked === 'boolean' &&
      (expense.linkedTarget === null || ['mortgage', 'taxes', 'utilities', 'insurance', 'shared',
        'monthlySubscriptions', 'yearlySubscriptions', 'yearlyBills', 'homeInsuranceHalf'].includes(String(expense.linkedTarget)))
    )
  );
}

type Snapshot = { data: BudgetDocument; fetchedAt: string };
type SaveResult = { snapshot: Snapshot | null };
export type SaveRequest = { requestId: string; baseRevision: string; ops: MutationOp[] };

async function post(url: string, key: string, payload: RecordValue, signal?: AbortSignal): Promise<RecordValue> {
  if (!deploymentId(url) || !validDeviceKey(key)) throw new SheetsError('ACCESS_DENIED');
  const response = await fetch(url.trim(), {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, key, version: VERSION }),
    signal,
  });
  if (!response.ok) throw new SheetsError('UNAVAILABLE');
  const data: unknown = await response.json();
  if (!object(data) || data.version !== VERSION) throw new SheetsError('VERSION');
  if (data.ok !== true) throw new SheetsError(typeof data.error === 'string' ? data.error : 'UNAVAILABLE');
  return data;
}

function snapshot(response: RecordValue): Snapshot {
  if (!isBudget(response.data) || typeof response.fetchedAt !== 'string' || !Number.isFinite(Date.parse(response.fetchedAt))) {
    throw new SheetsError('UNAVAILABLE');
  }
  return { data: response.data, fetchedAt: response.fetchedAt };
}

export async function readAllBudget(url: string, key: string, signal?: AbortSignal): Promise<Snapshot> {
  const result = snapshot(await post(url, key, { action: 'readAll' }, signal));
  const problem = reimbursementProblem(result.data);
  if (problem) throw new SheetsError(problem);
  return result;
}

function savedSnapshot(response: RecordValue): SaveResult {
  if (response.refreshRequired === true) return { snapshot: null };
  const result = snapshot(response);
  // A bad readback must not turn an acknowledged write into a rejected save.
  return { snapshot: reimbursementProblem(result.data) ? null : result };
}

export async function commitMutations(url: string, key: string, request: SaveRequest, signal?: AbortSignal): Promise<SaveResult> {
  const response = await post(url, key, { action: 'batchMutate', ...request }, signal);
  if (response.requestId !== request.requestId || response.applied !== request.ops.length) throw new SheetsError('OUTCOME_UNKNOWN');
  return savedSnapshot(response);
}

export async function reconcileMutation(url: string, key: string, requestId: string, signal?: AbortSignal): Promise<SaveResult> {
  const response = await post(url, key, { action: 'reconcileMutation', requestId }, signal);
  if (response.requestId !== requestId || !Number.isSafeInteger(response.applied) || Number(response.applied) <= 0) {
    throw new SheetsError('OUTCOME_UNKNOWN');
  }
  return savedSnapshot(response);
}
