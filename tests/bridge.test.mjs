import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { readAllBudget, commitMutations, reconcileMutation } from '../src/api/sheetsClient';
import { computeBudget } from '../src/engine/calculator';

const script = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
const deviceKey = 'a'.repeat(32); // Synthetic fixture only.

function coordinates(a1) {
  const [, letter, row] = /^([A-Z])(\d+)$/.exec(a1);
  return [Number(row), letter.charCodeAt(0) - 64];
}

function sheet(id, name, cells) {
  const grid = new Map();
  const get = (r, c) => {
    const cell = grid.get(`${r}/${c}`) ?? { value: '', formula: '' };
    if (cell.formula.startsWith('=IF(A') && grid.get(`${r}/1`)?.value && cell.value === '') {
      return { ...cell, value: 0 };
    }
    return cell;
  };
  function set(r, c, value, formula = '') {
    grid.set(`${r}/${c}`, { value, formula });
  }
  for (const [a1, cell] of Object.entries(cells)) {
    set(...coordinates(a1), ...(Array.isArray(cell) ? cell : [cell]));
  }
  const sh = {
    grid, set, get,
    getSheetId: () => id,
    getName: () => name,
    getLastRow: () => Math.max(...[...grid.keys()].map((key) => Number(key.split('/')[0]))),
    getRange(row, col, height = 1, width = 1) {
      if (typeof row === 'string') {
        const [from, to] = row.split(':');
        [row, col] = coordinates(from);
        if (to) {
          const [endRow, endCol] = coordinates(to);
          height = endRow - row + 1;
          width = endCol - col + 1;
        }
      }
      if (row < 1 || col < 1) throw Error('Invalid range');
      const matrix = (field) => Array.from({ length: height }, (_, r) =>
        Array.from({ length: width }, (_, c) => get(row + r, col + c)[field]));
      return {
        getValues: () => matrix('value'), getFormulas: () => matrix('formula'),
        getValue: () => get(row, col).value, getFormula: () => get(row, col).formula,
        getNumRows: () => height, getNumColumns: () => width, getRow: () => row, getColumn: () => col,
        getSheet: () => sh, getA1Notation: () => String.fromCharCode(64 + col) + row,
      };
    },
    getDataRange: () => sh.getRange(1, 1, sh.getLastRow(), 11),
  };
  return sh;
}

function owed(names, amounts, label, suffix = '') {
  return '=SUMIF(' + names + ',"* (Pay "&SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(' + label +
    ',"~","~~"),"*","~*"),"?","~?")&")",' + amounts + ')' + suffix;
}

function fixture(useNamedRanges = true) {
  const shared = sheet(1, 'Shared Expenses', {
    A3: 'Alex', A4: 'Morgan', A5: 'Taylor', I3: 1200, I4: 500, I5: 150, I6: 750, J11: 300,
    I12: 1200, I17: 120, I18: 90, I19: 30, J18: 20, J19: 10,
    B3: [525, '=INT((ROUNDUP(ROUND(SUM(SBC_firstLoan,SBC_secondLoan,SBC_extraMortgage),2),0)*100-ROUND(B5*100,0))/2)/100'],
    B4: [525, '=ROUNDUP(ROUND(SUM(SBC_firstLoan,SBC_secondLoan,SBC_extraMortgage),2),0)-B3-B5'],
    B5: [800, '=ROUND(SBC_p3MortgageBase+SBC_extraMortgage/3,2)'],
    C3: [100, '=INT(ROUND(SBC_propertyTaxesMonthly*100,0)/3)/100'],
    C4: [100, '=C3'], C5: [100, '=SBC_propertyTaxesMonthly-C3-C4'],
    D3: [80, '=ROUND(SUM(SBC_trashWater,SBC_smud,SBC_pge)/3,0)'], D4: [80, '=D3'],
    D5: [70, '=ROUND(SBC_trashWater/3,0)+SBC_p3Smud+SBC_p3Pge'],
  });
  const detailed = sheet(2, "Alex's Budget", {
    A1: 'Yearly Subscriptions', B2: 'Membership', C2: 120, B4: 'Total', C4: [120, '=SUM(C2:C3)'], C5: [10, '=C4/12'],
    A6: 'Yearly Bills', B7: 'Registration', C7: 60, B9: 'Total', C9: [60, '=SUM(C7:C8)'], C10: [5, '=C9/12'],
    A11: 'Insurance', B12: 'Policy', C12: 240,
    A14: 'Monthly Expenses', B15: 'Phone', C15: 50, D15: 'Bills', F15: 'Tax',
    B16: 'Total Insurance', C16: [240, '=SUM(C12:C13)'], D16: 'Insurance', F16: 'Mortgage',
    B17: 'Loan (Pay Taylor)', C17: [100, '=H2/30'], D17: 'Bills', F17: 'Mortgage',
    B20: 'Add to Mortgage Account', C20: [310, '=SUMIF(F15:F19,"Mortgage",C15:C19)-SBC_pge'],
    B21: 'Add to Tax Account', C21: [80, '=SUMIF(F15:F19,"Tax",C15:C19)+SBC_pge'],
    B22: 'Total Expenses', C22: [390, '=C20+C21'],
    A24: 'Spending by Category', A25: 'Bills', A26: 'Insurance', A28: 'Total',
    G1: 'Money In', G2: 'Paycheck', H2: 3000, G3: 'Total Income', H3: [3000, '=SUM(H2:H2)'],
    G4: 'Left Over', H4: [2610, '=H3-C22'],
    G7: 'Sub Totals Owed', G8: 'Morgan', G9: 'Taylor',
    H8: [0, owed('B15:B19', 'C15:C19', 'G8')], H9: [340, owed('B15:B19', 'C15:C19', 'G9', '+C16')],
    H15: 'Adjacent content', K2: [17, '=8+9'],
  });
  const allowance = sheet(3, "Morgan's Budget", {
    A1: 'Monthly Expenses', A2: 'Alpha', B2: 10, C2: 'Bills', A3: 'Beta', B3: 20, C3: 'Bills',
    A4: 'Gamma', B4: 30, C4: 'Bills', A7: 'Total Expenses', B7: [60, '=SUM(B2:B6)'],
    A9: 'Spending by Category', A10: 'Bills', A12: 'Total',
    F1: 'Money In', F2: 'Salary', G2: 1000, F3: 'Total Income', G3: [1000, '=SUM(G2:G2)'],
    F4: 'Income minus expenses', G4: [940, '=G3-B7'],
    F5: 'Monthly Spending Allowance', G5: 150, F6: 'Left Over After Spending Money', G6: [790, '=G4-G5'],
    F7: 'Sub Totals Owed', F8: 'Alex', F9: 'Taylor',
    G8: [0, owed('A2:A6', 'B2:B6', 'F8')], G9: [0, owed('A2:A6', 'B2:B6', 'F9')],
    J2: 'Adjacent content',
  });
  const compact = sheet(4, "Taylor's Budget", {
    A1: 'Expenses', A2: 'Insurance premium', B2: [25, '=SUM(J2:J4)'],
    A5: 'Total Expenses', B5: [25, '=SUM(B2:B4)'], D2: 'Morgan', D3: 'Alex',
    E2: [0, owed('A2:A4', 'B2:B4', 'D2')], E3: [0, owed('A2:A4', 'B2:B4', 'D3')],
  });
  for (let row = 25; row <= 27; row++) detailed.set(row, 2, '', `=IF(A${row}="","",SUMIF(D15:D19,A${row},C15:C19))`);
  for (let row = 10; row <= 11; row++) allowance.set(row, 2, '', `=IF(A${row}="","",SUMIF(C2:C6,A${row},B2:B6))`);
  const archive = sheet(5, "Alex's Budget Archive", { A1: 'Untouched' });
  const sheets = [shared, archive, detailed, allowance, compact];
  const named = {
    firstLoan: 'I3', secondLoan: 'I4', extraMortgage: 'I5', p3MortgageBase: 'I6', propertyTaxesMonthly: 'J11',
    homeInsuranceAnnual: 'I12', trashWater: 'I17', smud: 'I18', pge: 'I19', p3Smud: 'J18', p3Pge: 'J19',
  };
  const properties = new Map([['DEVICE_KEYS', JSON.stringify([deviceKey])], ['SPREADSHEET_ID', 'synthetic-workbook']]);
  const workbook = {
    getName: () => 'Fixture', getSheets: () => sheets, getSheetByName: (name) => sheets.find((sh) => sh.getName() === name),
    getRangeByName: (name) => named[name.slice(4)] ? shared.getRange(named[name.slice(4)]) : null,
  };
  const metadata = new Map();
  const calls = [];
  let failNext = false, failReadback = false, skipRead = false, defer = false, delayed;
  let allowanceAmountFormat, allowanceAmountRow;
  function applyRequests(requests) {
    for (const request of requests) {
      const create = request.createDeveloperMetadata;
      if (create && metadata.has(create.developerMetadata.metadataId)) throw Error('Duplicate ID');
    }
    for (const request of requests) {
      const { createDeveloperMetadata, updateDeveloperMetadata, deleteDeveloperMetadata, updateCells } = request;
      if (createDeveloperMetadata) metadata.set(createDeveloperMetadata.developerMetadata.metadataId, createDeveloperMetadata.developerMetadata);
      if (updateDeveloperMetadata) Object.assign(metadata.get(updateDeveloperMetadata.dataFilters[0].developerMetadataLookup.metadataId),
        updateDeveloperMetadata.developerMetadata);
      if (deleteDeveloperMetadata) metadata.delete(deleteDeveloperMetadata.dataFilter.developerMetadataLookup.metadataId);
      if (updateCells) {
        if (updateCells.fields !== 'userEnteredValue') throw Error('Unexpected write mask');
        const { sheetId, rowIndex, columnIndex } = updateCells.start;
        const value = updateCells.rows[0].values[0].userEnteredValue;
        const weekly = value?.formulaValue?.match(/^=([-\d.]+)\*52\/12$/);
        sheets.find((sh) => sh.getSheetId() === sheetId).set(rowIndex + 1, columnIndex + 1,
          value?.numberValue ?? value?.stringValue ?? (weekly ? Number(weekly[1]) * 52 / 12 : ''), value?.formulaValue);
      }
    }
  }
  const context = {
    SpreadsheetApp: { openById(id) {
      if (skipRead) throw Error('Synthetic read failure');
      if (id !== 'synthetic-workbook') throw Error('Unexpected workbook');
      return workbook;
    } },
    Sheets: { Spreadsheets: {
      get(id, { ranges }) {
        if (id !== 'synthetic-workbook' || ranges.length !== 4) throw Error('Wrong workbook');
        return {
          properties: { title: 'Fixture' },
          namedRanges: Object.entries(useNamedRanges ? named : {}).map(([name, address]) => {
            const [row, col] = coordinates(address);
            return { name: 'SBC_' + name, range: { sheetId: 1, startRowIndex: row - 1, startColumnIndex: col - 1,
              endRowIndex: row, endColumnIndex: col } };
          }),
          developerMetadata: [...metadata.values()],
          sheets: sheets.filter((sh) => ranges.includes("'" + sh.getName().replaceAll("'", "''") + "'")).map((sh) => ({
            properties: { sheetId: sh.getSheetId(), title: sh.getName() },
            data: [{ rowData: Array.from({ length: sh.getLastRow() }, (_, r) => ({
              values: Array.from({ length: 11 }, (_, c) => {
                const cell = sh.get(r + 1, c + 1);
                const value = typeof cell.value === 'number' ? { numberValue: cell.value } : { stringValue: cell.value };
                const format = sh.getSheetId() === 3 && r + 1 === allowanceAmountRow && c === 1 ? allowanceAmountFormat : null;
                return {
                  userEnteredValue: cell.formula ? { formulaValue: cell.formula } : value, effectiveValue: value,
                  effectiveFormat: format ? { numberFormat: { type: format } } : undefined,
                };
              }),
            })) }],
          })),
        };
      },
      DeveloperMetadata: { search(req) {
        return { matchedDeveloperMetadata: [...metadata.values()]
          .filter((item) => item.metadataKey === req.dataFilters[0].developerMetadataLookup.metadataKey)
          .map((developerMetadata) => ({ developerMetadata })) };
      } },
      batchUpdate({ requests }) {
        calls.push(requests);
        if (failNext) {
          failNext = false;
          throw Error('Synthetic failure');
        }
        if (defer) {
          defer = false;
          delayed = () => applyRequests(requests);
          throw Error('Uncertain delayed request');
        }
        applyRequests(requests);
        if (failReadback) skipRead = true;
      },
    } },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (key) => properties.get(key), setProperty: (key, value) => properties.set(key, value),
    }) },
    Utilities: { computeDigest: (_, value) => [...createHash('sha256').update(value).digest()], DigestAlgorithm: { SHA_256: 'sha256' } },
    ContentService: { createTextOutput: (value) => ({ setMimeType: () => JSON.parse(value) }), MimeType: { JSON: 'json' } },
  };
  runInNewContext(script, context);
  const post = (action, fields = {}) => context.doPost({ postData: { contents: JSON.stringify({
    key: deviceKey, version: '2.2.0', action, ...fields,
  }) } });
  const read = () => {
    const result = post('readAll');
    expect(result.ok, result.error).toBe(true);
    return result.data;
  };
  return { post, read, shared, detailed, allowance, compact, archive, calls, properties,
    failNext: () => { failNext = true; }, failReadback: () => { failReadback = true; },
    allowReadback: () => { skipRead = false; failReadback = false; },
    delayNext: () => { defer = true; }, applyDelayed: () => delayed(),
    formatAllowanceAmount: (format, row = 2) => { allowanceAmountFormat = format; allowanceAmountRow = row; } };
}

function batch(base, ops) {
  return { baseRevision: base.revision, requestId: Date.now() + '-' + randomUUID(), ops };
}
const del = (row) => ({ type: 'deleteExpense', personIndex: 1, row });
const add = (name, category = 'Bills') => ({ type: 'addExpense', personIndex: 1, name, weeklyAmount: -12.5, category });
const extra = (value) => ({ type: 'updateSharedBill', field: 'extraMortgage', value });

describe('Apps Script bridge against a synthetic workbook', () => {
  it.each(['DATE', 'TIME', 'DATE_TIME', 'PERCENT'])('skips a blank %s amount and reads back the next slot', (format) => {
    const book = fixture();
    expect(book.post('batchMutate', batch(book.read(), [del(2)])).ok).toBe(true);
    book.formatAllowanceAmount(format);
    const result = book.post('batchMutate', batch(book.read(), [
      { type: 'addExpense', personIndex: 1, name: 'Coffee', amount: 15, category: 'Bills' },
    ]));
    expect(result.data?.people[1].expenses.find(e => e.name === 'Coffee')).toMatchObject({ row: 5, amount: 15 });
    expect(book.allowance.get(2, 2).value).toBe('');
    expect(book.read().revision).toBe(result.data.revision);
  });

  it('opens the configured workbook, ignores prefix tabs, and keeps Insurance category separate', () => {
    const book = fixture();
    const doc = book.read();
    expect(doc.people.map((person) => person.layout)).toEqual(['detailed', 'allowance', 'compact']);
    expect(doc.people[0].insuranceItems[0].amount).toBe(240);
    expect(doc.people[2].expenses[0]).toMatchObject({ linked: false, amountReadOnly: true, amount: 25 });
    book.allowance.set(5, 6, 'Renamed allowance');
    expect(book.post('readAll').error).toBe('LAYOUT');
  });

  it('rejects stale and out-of-section edits, with an atomic revision that survives a return to the old amounts', () => {
    const book = fixture();
    const base = book.read();
    expect(book.post('batchMutate', batch(base, [del(2)])).ok).toBe(true);
    expect(book.post('batchMutate', batch(base, [del(3)])).error).toBe('CONFLICT');
    expect(book.allowance.get(3, 1).value).toBe('Beta');
    const newer = book.read();
    expect(book.post('batchMutate', batch(newer, [extra(200), del(7)])).error).toBe('INVALID_TARGET');
    expect(book.shared.get(5, 9).value).toBe(150);
    expect(book.calls).toHaveLength(1);
    expect(book.post('batchMutate', batch(newer, [extra(200)])).ok).toBe(true);
    expect(book.post('batchMutate', batch(book.read(), [extra(150)])).ok).toBe(true);
    expect(book.read().revision).not.toBe(newer.revision);
  });

  it('writes literal labels, preserves custom formulas, and leaves unrelated columns and summaries intact', () => {
    const book = fixture();
    const result = book.post('batchMutate', batch(book.read(), [
      add('=Example', 'New category'), del(2),
      { type: 'updateExpense', personIndex: 0, row: 17, name: 'Retitled (Pay Taylor)' },
    ]));
    expect(result.ok, result.error).toBe(true);
    expect(book.allowance.get(5, 1)).toEqual({ value: '=Example', formula: '' });
    expect(result.data.people[1].expenses.find((exp) => exp.name === '=Example').weeklyAmount).toBe(-12.5);
    expect(book.allowance.get(11, 1).value).toBe('New category');
    expect(book.allowance.get(7, 2).formula).toBe('=SUM(B2:B6)');
    expect(book.allowance.get(3, 1).value).toBe('Beta');
    expect(book.detailed.get(17, 3).formula).toBe('=H2/30');
    expect(book.detailed.get(2, 11).formula).toBe('=8+9');
    expect(book.detailed.get(15, 8).value).toBe('Adjacent content');
    expect(book.archive.get(1, 1).value).toBe('Untouched');
  });

  it('applies each request once even when committed readback fails', () => {
    const book = fixture();
    const command = batch(book.read(), [add('New expense')]);
    book.failReadback();
    const response = book.post('batchMutate', command);
    expect(response).toMatchObject({ ok: true, requestId: command.requestId, applied: 1, refreshRequired: true });
    book.allowReadback();
    expect(book.post('batchMutate', command).applied).toBe(1);
    expect(book.post('reconcileMutation', { requestId: command.requestId }).data.people[1].expenses
      .filter((expense) => expense.name === 'New expense')).toHaveLength(1);
    expect(book.calls).toHaveLength(1);
    expect(book.post('batchMutate', { ...command, ops: [del(2)] }).error).toBe('ID_REUSED');
  });

  it('fences a missing receipt before allowing another edit', () => {
    const book = fixture();
    const command = batch(book.read(), [del(2)]);
    book.failNext();
    expect(book.post('batchMutate', command).error).toBe('OUTCOME_UNKNOWN');
    expect(book.post('reconcileMutation', { requestId: command.requestId }).error).toBe('SAVE_CANCELLED');
    expect(book.post('batchMutate', command).error).toBe('SAVE_CANCELLED');
    expect(book.allowance.get(2, 1).value).toBe('Alpha');
  });

  it('fences two different requests for one revision even when an old write outlives the script lock', () => {
    const book = fixture();
    expect(book.post('batchMutate', batch(book.read(), [extra(160)])).ok).toBe(true);
    const base = book.read();
    book.delayNext();
    expect(book.post('batchMutate', batch(base, [extra(300)])).error).toBe('OUTCOME_UNKNOWN');
    book.detailed.set(2, 11, 0.25, '=RAND()');
    const current = book.read();
    expect(current.revision).not.toBe(base.revision);
    expect(book.post('batchMutate', batch(current, [extra(200)])).ok).toBe(true);
    expect(() => book.applyDelayed()).toThrow('Duplicate ID');
    expect(book.shared.get(5, 9).value).toBe(200);
  });

  it('rejects orphan amounts, invalid accounts, and weekly values outside the monthly range', () => {
    const book = fixture();
    const before = book.read();
    expect(book.post('batchMutate', batch(before, [{ ...add('Too high'), weeklyAmount: 500000000 }])).error)
      .toBe('INVALID_AMOUNT');
    book.detailed.set(12, 2, '');
    expect(book.post('readAll').error).toBe('LAYOUT');
    book.detailed.set(12, 2, 'Policy');
    book.detailed.set(15, 6, 'Tax ');
    expect(book.post('readAll').error).toBe('LAYOUT');
    expect(book.calls).toHaveLength(0);
  });

  it('rejects summary errors, empty categories, and no-op updates in a mixed batch', () => {
    const book = fixture();
    const base = book.read();
    expect(book.post('batchMutate', batch(base, [extra(300), { type: 'updateExpense', personIndex: 1, row: 2, account: 'Tax' }])).error)
      .toBe('INVALID_TARGET');
    expect(book.post('batchMutate', batch(base, [extra(300), { type: 'updateIncome', personIndex: 0, row: 2 }])).error)
      .toBe('INVALID_REQUEST');
    book.detailed.set(20, 3, '#REF!', '=SUMIF(F15:F19,"Mortgage",C15:C19)-SBC_pge');
    expect(book.post('readAll').error).toBe('LAYOUT');
    expect(book.calls).toHaveLength(0);
  });

  it('accepts Sheets normalization of a one-cell SUM after import', () => {
    const book = fixture();
    book.detailed.set(3, 8, 3000, '=SUM(H2)');
    book.allowance.set(3, 7, 1000, '=SUM(G2)');
    const result = book.read();
    expect(result.people[0].incomeItems[0].amount).toBe(3000);
    expect(result.people[1].incomeItems[0].amount).toBe(1000);

    // One-row insurance section (A12 header, B13/C13 single policy, A14 Monthly Expenses)
    book.detailed.set(11, 1, '');
    book.detailed.set(12, 1, 'Insurance');
    book.detailed.set(12, 2, '');
    book.detailed.set(12, 3, '');
    book.detailed.set(13, 2, 'Policy');
    book.detailed.set(13, 3, 240);
    for (const formula of ['=SUM(C13:C13)', '=SUM(C13)']) {
      book.detailed.set(16, 3, 240, formula);
      const singleIns = book.read();
      expect(singleIns.people[0].insuranceItems).toEqual([
        { id: 'ins-0-13', row: 13, name: 'Policy', amount: 240, amountReadOnly: false },
      ]);
      expect(singleIns.people[0].expenses.find((e) => e.name === 'Total Insurance')).toMatchObject({
        linked: true,
        linkedTarget: 'insurance',
        amount: 240,
      });
    }
  });

  it('rejects date, time, and percent serial values in currency inputs', () => {
    const book = fixture();
    for (const format of ['DATE', 'TIME', 'DATE_TIME', 'PERCENT']) {
      book.formatAllowanceAmount(format);
      expect(book.post('readAll').error).toBe('LAYOUT');
    }
    book.formatAllowanceAmount('CURRENCY');
    expect(book.read().people[1].expenses[0].amount).toBe(10);
  });

  it('enforces the failed-key cooldown before allowing additional checks', () => {
    const book = fixture();
    for (let i = 0; i < 10; i++) {
      expect(book.post('readAll', { key: 'Z'.repeat(32) }).error).toBe('ACCESS_DENIED');
    }
    expect(book.post('readAll').error).toBe('THROTTLED');
  });

  it('returns stable codes without private exception details', () => {
    const book = fixture();
    book.properties.delete('SPREADSHEET_ID');
    expect(book.post('readAll')).toEqual({ ok: false, version: '2.2.0', error: 'CONFIGURATION' });
  });
  it('supports optional allowance on the detailed tab in the earlier named-range template', () => {
    const book = fixture();
    const base = book.read();
    expect(base.people[0].monthlySpendingAllowance).toBeNull();
    expect(book.post('batchMutate', batch(base, [{ type: 'updateAllowance', personIndex: 0, amount: 500 }])).error)
      .toBe('INVALID_TARGET');

    book.detailed.set(5, 7, 'Monthly Spending Allowance');
    book.detailed.set(5, 8, 1000);
    book.detailed.set(6, 7, 'Left Over After Spending Money');
    book.detailed.set(6, 8, 1610, '=H4-H5');
    const withAllowance = book.read();
    expect(withAllowance.people[0].monthlySpendingAllowance).toBe(1000);
    const updated = book.post('batchMutate', batch(withAllowance, [{ type: 'updateAllowance', personIndex: 0, amount: 750 }]));
    expect(updated.ok, updated.error).toBe(true);
    expect(updated.data.people[0].monthlySpendingAllowance).toBe(750);
    expect(book.detailed.get(5, 8)).toEqual({ value: 750, formula: '' });
    expect(book.detailed.get(6, 8).formula).toBe('=H4-H5');
  });
});

// Synthetic monthly-first template. The last subscription is only in the expense
// total, as can happen when a row is added below the transfer SUMIF ranges.
function monthlyFixture({ detailedAllowance = true } = {}) {
  const book = fixture(false);
  const { shared, detailed, allowance, compact } = book;
  for (const sh of [shared, detailed, allowance, compact]) sh.grid.clear();
  function fill(sh, cells) {
    for (const [address, value] of Object.entries(cells)) {
      if (typeof value === 'string' && value.startsWith('=')) sh.set(...coordinates(address), 0, value);
      else sh.set(...coordinates(address), value);
    }
  }
  fill(shared, {
    A3: 'Alex', A4: 'Morgan', A5: 'Taylor', B3: '=(I$7-B5)/2', B4: '=(I$7-B5)/2', B5: '=750+(I5/3)',
    C3: '=$J$11/3', C4: '=$J$11/3', C5: '=$J$11/3', D3: '=ROUND(I$21/3, 0)', D4: '=ROUND(I$21/3, 0)',
    D5: '=J21', E4: '=E10', E5: '=E12', F3: '=B3+C3+D3', F4: '=CEILING(SUM(B4,C4,D4,E4),1)',
    F5: '=CEILING(SUM(B5:E5),1)', H3: 'First Loan', I3: 1200, H4: 'Second Loan', I4: 500,
    H5: 'Extra Mortgage', I5: 150, I7: '=CEILING(SUM(I3:I6),1)', H11: 'Property taxes', J11: 300,
    H12: 'Home insurance', I12: 1200, J12: '=I12/12', H17: 'Trash, Water, Sewer', I17: 120,
    J17: '=ROUND(I17/3,0)', H18: 'SMUD', I18: 90, J18: 20, H19: 'PGE', I19: 30, J19: 10,
    I21: '=SUM(I17:I20)', J21: '=SUM(J17:J20)',
    B10: "='Morgan’s Budget'!G13", B11: "='Morgan’s Budget'!G14",
    B12: "='Alex’s Budget'!I15", B13: "='Alex’s Budget'!I16",
    B14: "='Taylor’s Budget'!E2", B15: "='Taylor’s Budget'!E3",
    E10: '=B10-B12', E11: '=B11-B14', E12: '=B15-B13', E15: '=E10+E12', E16: '=-E10-E11',
    E17: '=E11-E12', E18: '=SUM(E15:E17)',
  });
  [detailed, allowance, compact].forEach((sh, i) => {
    const name = shared.get(i + 3, 1).value;
    sh.getName = () => name + '’s Budget';
    fill(sh, {
      A1: i ? 'Money Out' : 'Monthly Expenses',
      A2: 'Mortgage ', B2: "='Shared Expenses'!B" + (3 + i),
      A3: 'Taxes', B3: "='Shared Expenses'!C" + (3 + i),
      A4: 'Utilities', B4: "='Shared Expenses'!D" + (3 + i),
    });
    if (i < 2) fill(sh, { C2: 'Housing', C3: 'Housing', C4: 'Housing' });
  });
  fill(detailed, {
    E1: 'Account', F1: 'Charge Date', C26: 'Account', D26: 'Charge Date', D31: 'Charge Date', D34: 'Charge Date',
    E2: 'Mortgage', E3: 'Mortgage', E4: 'Mortgage',
    A5: 'Phone', B5: 20, C5: 'Housing', D5: '=IFERROR(B5/$I$4,0)', E5: 'Tax', F5: '3rd',
    A6: 'Total Insurance', B6: '=B25', C6: 'Housing', E6: 'Mortgage',
    A7: 'Total Monthly Subscriptions', B7: '=B30', C7: 'Housing', E7: 'Split (See Below)',
    A8: 'Yearly Subscriptions (Monthly Eq.)', B8: '=C33', C8: 'Housing', E8: 'Savings',
    A9: 'Yearly Bills (Monthly Eq.)', B9: '=C36', C9: 'Housing', E9: 'Savings',
    A10: 'Total Monthly Expenses', B10: '=SUM(B2:B9)',
    A12: 'Spending by Category', A13: 'Housing', B13: '=SUMIF($C$2:$C$9,A13,$B$2:$B$9)',
    A14: 'Total', B14: '=SUM(B13:B13)',
    A23: 'Insurance Breakdown (Monthly)', A24: 'Policy', B24: 240, A25: 'Total Insurance', B25: '=SUM(B24:B24)',
    A26: 'Monthly Subscriptions Breakdown', A27: 'Streaming', B27: 12, C27: 'Tax', D27: '13th',
    A28: 'Coffee', B28: '=12*13/12', C28: 'Savings', D28: 'Every 4 weeks',
    A29: 'Audio', B29: 9.99, C29: 'Savings', A30: 'Total Monthly Subscriptions', B30: '=SUM(B27:B29)',
    A31: 'Yearly Subscriptions', A32: 'Membership', B32: 120, C32: '=B32/12', D32: 'May 3',
    A33: 'Total Yearly Subscriptions', B33: '=SUM(B32:B32)', C33: '=B33/12',
    A34: 'Yearly Bills', A35: 'Registration ', B35: 60, C35: '=B35/12',
    A36: 'Total Yearly Bills', B36: '=SUM(B35:B35)', C36: '=B36/12',
    H1: 'Money In', H2: 'Salary', I2: 3000, H4: 'Total Income', I4: '=SUM(I2:I3)',
    H7: 'Left Over', I7: '=I4-B10',
    ...(detailedAllowance
      ? {
          H10: 'Monthly Spending Allowance', I10: 1000,
          H11: 'Left Over After Allowance', I11: '=I7-I10',
          H12: 'Combined Left Over', I12: "=I11+'Morgan’s Budget'!G10",
        }
      : { H10: 'Combined Left Over', I10: "=I7+'Morgan’s Budget'!G10" }),
    H15: 'Alex owed to Morgan', I15: '=SUMIF(A2:A9,"*Morgan*",B2:B9)',
    H16: 'Alex owed to Taylor', I16: '=SUMIF(A2:A9,"*Taylor*",B2:B9)+B6',
    H22: 'Total Transfers', I22: '=SUM(I19:I21)',
  });
  detailed.set(28, 2, 13, '=12*13/12');
  ['Mortgage', 'Tax', 'Savings'].forEach((account, i) => {
    const offset = ["-'Shared Expenses'!I19", "+'Shared Expenses'!I19", ''][i];
    detailed.set(19 + i, 8, 'Add to ' + account + ' Account');
    detailed.set(19 + i, 9, 0, `=ROUNDUP(ROUND(SUMIF($C$27:$C$28,"${account}",$B$27:$B$28)+SUMIF(E2:E9,"${account}",B2:B9)${offset},2),0)`);
  });
  fill(allowance, {
    A5: 'Food', B5: 20.5, C5: 'Housing', A6: 'Total Expenses', B6: '=SUM(B2:B5)',
    A7: 'Spending by Category', A8: 'Housing', B8: '=SUMIF(C2:C5,A8,B2:B5)', A9: 'Total', B9: '=SUM(B8:B8)',
    F1: 'Money In', F2: 'Salary', G2: 1100, F3: 'Total income', G3: '=SUM(G2)',
    F6: 'Income minus expenses', G6: '=G3-B6', F9: 'Monthly Spending Allowance', G9: 100,
    F10: 'Left over (Send to Alex)', G10: '=Roundup(G6-G9)',
    F13: 'Morgan owed to Alex', G13: '=SUMIF(A2:A5,"*Alex*",B2:B5)',
    F14: 'Morgan owed to Taylor', G14: '=SUMIF(A2:A5,"*Taylor*",B2:B5)',
  });
  fill(compact, {
    A5: 'Home Insurance (pay Alex)', B5: "='Shared Expenses'!J12/2", A6: 'Total Expenses', B6: '=SUM(B2:B5)',
    E2: '=SUMIF(A2:A5,"*Morgan*",B2:B5)', E3: '=SUMIF(A2:A5,"*Alex*",B2:B5)',
  });
  return book;
}

describe('monthly-first Sheets bridge', () => {
  it('withholds invalid snapshots from older bridges while preserving acknowledged saves', async () => {
    const book = monthlyFixture();
    const response = book.post('readAll');
    const url = 'https://script.google.com/macros/s/synthetic-deployment/exec';
    const request = batch(response.data, [extra(200)]);
    vi.stubGlobal('fetch', async () => ({ ok: true, json: () => ({
      ...response, requestId: request.requestId, applied: 1,
    }) }));
    try {
      const expense = response.data.people[1].expenses.at(-1);
      expense.name = 'Alex phone (Pay Taylor)';
      expect(() => computeBudget(response.data)).toThrow(/multiple payees/);
      await expect(readAllBudget(url, deviceKey)).rejects.toMatchObject({ code: 'AMBIGUOUS_PAYEE' });
      await expect(commitMutations(url, deviceKey, request)).resolves.toEqual({ snapshot: null });
      expense.name = 'Food';
      response.data.people[2].expenses.at(-1).name = 'Home Insurance (pay Morgan)';
      await expect(readAllBudget(url, deviceKey)).rejects.toMatchObject({ code: 'LAYOUT' });
      await expect(reconcileMutation(url, deviceKey, request.requestId)).resolves.toEqual({ snapshot: null });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([['Chris', 'Christine'], ['Christine', 'Chris']])('checks the complete label for %s and %s', (first, third) => {
    const book = monthlyFixture();
    for (const sh of [book.shared, book.detailed, book.allowance, book.compact]) {
      const rename = text => typeof text === 'string' ? text.replaceAll('Alex', first).replaceAll('Taylor', third) : text;
      const title = rename(sh.getName());
      sh.getName = () => title;
      for (const cell of sh.grid.values()) {
        cell.value = rename(cell.value);
        cell.formula = rename(cell.formula);
      }
    }
    const update = name => ({ type: 'updateExpense', personIndex: 1, row: 5, name, amount: 60 });
    const ambiguous = 'Internet (Pay Christine)';
    const doc = book.read();
    expect(book.post('batchMutate', batch(doc, [extra(200), update(ambiguous)])).error).toBe('INVALID_LABEL');
    expect(book.calls).toHaveLength(0);
    for (const [label, amount] of [['Internet (Pay Chris)', 60], ['Internet', 0]]) {
      const result = book.post('batchMutate', batch(book.read(), [update(label)]));
      const { people, settlements } = computeBudget(result.data);
      expect(people[1].owedByTarget).toEqual({ Chris: amount, Christine: 0 });
      expect(people[1].expenses.at(-1).payeeName).toBe(amount ? 'Chris' : null);
      expect(settlements.transfers.filter(t => t.fromIndex === 1).map(t => [t.toName, t.amount]))
        .toEqual(amount ? [['Chris', 60]] : []);
    }
    book.allowance.set(5, 1, ambiguous);
    expect(book.post('readAll').error).toBe('AMBIGUOUS_PAYEE');
  });

  it('checks untagged names on add and leaves the earlier suffix-only layout unchanged', () => {
    const book = monthlyFixture();
    const cleared = book.post('batchMutate', batch(book.read(), [del(5)]));
    const label = 'Internet for Alex and Taylor';
    expect(book.post('batchMutate', batch(cleared.data, [add(label, 'Housing')])).error).toBe('INVALID_LABEL');
    expect(book.read().people[1].openSlots.expenses).toBe(1);
    const legacy = fixture();
    const result = legacy.post('batchMutate', batch(legacy.read(), [add(label)]));
    expect(computeBudget(result.data).people[1].owedByTarget).toEqual({ Alex: 0, Taylor: 0 });
  });

  it.each(['cleared', 'literal', 'unrouted', 'wrong recipient', 'two recipients', 'duplicate'])(
    'rejects a compact insurance link that is %s', (problem) => {
      const book = monthlyFixture();
      const sh = book.compact;
      if (problem === 'cleared') { sh.set(5, 1, ''); sh.set(5, 2, ''); }
      if (problem === 'literal') sh.set(5, 2, 50);
      if (problem === 'unrouted') sh.set(5, 1, 'Home Insurance');
      if (problem === 'wrong recipient') sh.set(5, 1, 'Home Insurance (pay Morgan)');
      if (problem === 'two recipients') sh.set(5, 1, 'Morgan insurance (pay Alex)');
      if (problem === 'duplicate') {
        sh.set(7, 1, 'Total Expenses');
        sh.set(7, 2, 0, '=SUM(B2:B6)');
        for (const row of [2, 3]) sh.set(row, 5, 0, sh.get(row, 5).formula.replaceAll('5', '6'));
        sh.set(6, 1, 'Another (pay Alex)');
        sh.set(6, 2, 50, sh.get(5, 2).formula);
      }
      expect(book.post('readAll').error).toBe(problem === 'two recipients' ? 'AMBIGUOUS_PAYEE' : 'LAYOUT');
    });

  it('routes exactly half the monthly premium to the first person through a premium change', () => {
    const book = monthlyFixture();
    const base = book.read();
    const result = book.post('batchMutate', batch(base, [
      { type: 'updateSharedBill', field: 'homeInsuranceAnnual', value: 1440 },
    ]));
    for (const [doc, premium] of [[base, 50], [result.data, 60]]) {
      const { people, settlements, shared } = computeBudget(doc);
      expect(people[2].owedByTarget).toEqual({ Alex: premium, Morgan: 0 });
      expect(people[0].owedByTarget).toEqual({ Morgan: 0, Taylor: 240 });
      expect(settlements.transfers).toMatchObject([{ fromName: 'Alex', toName: 'Taylor', amount: 240 - premium }]);
      expect(shared.shares[2].total).toBe(730 + premium);
    }
  });

  it('excludes a misformatted last slot from capacity and rejects the entire batch', () => {
    const book = monthlyFixture();
    expect(book.post('batchMutate', batch(book.read(), [del(5)])).ok).toBe(true);
    book.formatAllowanceAmount('PERCENT', 5);
    const doc = book.read();
    expect(doc.people[1].openSlots.expenses).toBe(0);
    expect(book.post('batchMutate', batch(doc, [extra(200), add('Coffee', 'Housing')])).error).toBe('NO_SPACE');
    expect(book.calls).toHaveLength(1);
    expect(book.read().sharedBills.extraMortgage).toBe(150);
    book.formatAllowanceAmount('CURRENCY', 5);
    expect(book.read().people[1].openSlots.expenses).toBe(1);
  });

  it('round-trips the monthly layout through the client and reuses cleared input slots', async () => {
    const book = monthlyFixture();
    const url = 'https://script.google.com/macros/s/synthetic-deployment/exec';
    vi.stubGlobal('fetch', async (_, init) => {
      const request = JSON.parse(init.body);
      return { ok: true, json: () => book.post(request.action, request) };
    });
    try {
      const { data } = await readAllBudget(url, deviceKey);
      const cleared = await commitMutations(url, deviceKey, batch(data, [
        { type: 'deleteSubItem', personIndex: 0, section: 'monthlySubscriptions', row: 27 },
        { type: 'deleteSubItem', personIndex: 0, section: 'yearlySubscriptions', row: 32 },
        { type: 'deleteExpense', personIndex: 0, row: 5 },
      ]));
      const latest = cleared.snapshot.data;
      expect(latest.people[0].openSlots).toMatchObject({ monthlySubscriptions: 1, yearlySubscriptions: 1, expenses: 1 });
      expect(book.detailed.get(32, 3).formula).toBe('=B32/12');
      expect(book.detailed.get(5, 4).formula).toBe('=IFERROR(B5/$I$4,0)');
      expect(book.detailed.get(5, 6).value).toBe('');
      const added = await commitMutations(url, deviceKey, batch(latest, [
        { type: 'addSubItem', personIndex: 0, section: 'monthlySubscriptions', name: 'News', amount: 15, account: 'Savings' },
      ]));
      expect(added.snapshot.data.people[0].monthlySubscriptions[0]).toMatchObject({
        row: 27, name: 'News', amount: 15, account: 'Savings', excludedFromTransfers: false,
      });
      expect(book.detailed.get(27, 4).value).toBe('');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reads direct inputs and links, detects uncovered subscriptions and accepts a corrected range', () => {
    const book = monthlyFixture();
    const doc = book.read();
    expect(doc.monthlyFirst).toBe(true);
    expect(doc.sharedBills.p3MortgageBase).toBe(750);
    const [d, , c] = doc.people;
    expect(d.expenses.map((e) => e.linkedTarget)).toEqual([
      'mortgage', 'taxes', 'utilities', null, 'insurance', 'monthlySubscriptions', 'yearlySubscriptions', 'yearlyBills',
    ]);
    expect(c.expenses.at(-1).linkedTarget).toBe('homeInsuranceHalf');
    expect(d.monthlySubscriptions.map((s) => s.excludedFromTransfers)).toEqual([false, false, true]);
    expect(d.monthlySubscriptions[1]).toMatchObject({ amountReadOnly: true, amount: 13, chargeDate: 'Every 4 weeks' });
    expect(d.openSlots.monthlySubscriptions).toBe(0);
    for (const row of [19, 20, 21]) {
      book.detailed.set(row, 9, 0, book.detailed.get(row, 9).formula.replaceAll('$28', '$29'));
    }
    expect(book.read().people[0].monthlySubscriptions.at(-1).excludedFromTransfers).toBe(false);
  });

  it('writes only the new input columns across a full What-If transaction', async () => {
    const { buildSandboxDiff } = await import('../src/engine/sandboxDiff');
    const book = monthlyFixture();
    const original = book.read();
    const next = structuredClone(original);
    const d = next.people[0];
    d.incomeItems[0].amount = 3200;
    d.expenses[3].account = 'Savings';
    d.expenses[3].amount = 25;
    d.yearlySubscriptions[0].amount = 240;
    d.monthlySubscriptions[0].account = 'Mortgage';
    d.monthlySubscriptions[0].amount = 15;
    d.insuranceItems[0].amount = 220;
    next.sharedBills.extraMortgage = 210;
    const diff = buildSandboxDiff(original, next);
    expect(diff.summaries.join(' ')).toContain('Account Tax → Mortgage');
    const result = book.post('batchMutate', batch(original, diff.ops));
    expect(result.data.people[0].monthlySubscriptions[0]).toMatchObject({ amount: 15, account: 'Mortgage', chargeDate: '13th' });
    const read = (addr) => book.detailed.get(...coordinates(addr));
    expect(['I2','B5','E5','F5','B24','B32','D32'].map((a) => read(a).value)).toEqual([3200,25,'Savings','3rd',220,240,'May 3']);
    expect(read('C32').formula).toBe('=B32/12');
    expect(read('D5').formula).toBe('=IFERROR(B5/$I$4,0)');
    expect(book.shared.get(5, 9).value).toBe(210);
    expect(book.calls).toHaveLength(1);
  });

  it('rejects edits to linked totals and formula amounts, full sections and inconsistent formulas', () => {
    const book = monthlyFixture();
    const doc = book.read();
    for (const op of [
      { type: 'updateExpense', row: 7, amount: 200 },
      { type: 'deleteExpense', row: 8 },
      { type: 'updateSubItem', section: 'monthlySubscriptions', row: 28, amount: 100 },
      { type: 'deleteSubItem', section: 'monthlySubscriptions', row: 28 },
    ]) {
      expect(book.post('batchMutate', batch(doc, [{ ...op, personIndex: 0 }])).error).toBe('PROTECTED_FORMULA');
    }
    expect(book.post('batchMutate', batch(doc, [add('New expense')])).error).toBe('NO_SPACE');
    expect(book.calls).toHaveLength(0);
    book.detailed.set(20, 9, 0, book.detailed.get(20, 9).formula.replaceAll('$28', '$29'));
    expect(book.post('readAll').error).toBe('LAYOUT');
  });

  it('reads, validates, and updates an optional spending allowance on the monthly-first detailed tab', async () => {
    const book = monthlyFixture({ detailedAllowance: true });
    const url = 'https://script.google.com/macros/s/synthetic-deployment/exec';
    vi.stubGlobal('fetch', async (_, init) => {
      const request = JSON.parse(init.body);
      return { ok: true, json: () => book.post(request.action, request) };
    });
    try {
      const { data } = await readAllBudget(url, deviceKey);
      expect(data.people[0].monthlySpendingAllowance).toBe(1000);
      const updated = await commitMutations(url, deviceKey, batch(data, [
        { type: 'updateAllowance', personIndex: 0, amount: 750 },
      ]));
      expect(updated.snapshot.data.people[0].monthlySpendingAllowance).toBe(750);
      expect(book.detailed.get(10, 9)).toEqual({ value: 750, formula: '' });
      expect(book.detailed.get(11, 9).formula).toBe('=I7-I10');
      expect(book.detailed.get(12, 9).formula).toBe("=I11+'Morgan’s Budget'!G10");

      // Accepts the alternate label "Left Over After Spending Money".
      book.detailed.set(11, 8, 'Left Over After Spending Money');
      expect(book.read().people[0].monthlySpendingAllowance).toBe(750);

      // Rejects negative allowance.
      expect(book.post('batchMutate', batch(book.read(), [
        { type: 'updateAllowance', personIndex: 0, amount: -50 },
      ])).error).toBe('INVALID_AMOUNT');

      // Rejects formula in allowance input cell.
      book.detailed.set(10, 9, 750, '=700+50');
      expect(book.post('readAll').error).toBe('LAYOUT');
      book.detailed.set(10, 9, 750);

      // Rejects Combined Left Over referencing pre-allowance Left Over when allowance exists.
      book.detailed.set(12, 9, 0, "=I7+'Morgan’s Budget'!G10");
      expect(book.post('readAll').error).toBe('LAYOUT');
      book.detailed.set(12, 9, 0, "=I11+'Morgan’s Budget'!G10");

      // Rejects Monthly Spending Allowance without its after-allowance row.
      book.detailed.set(11, 8, '');
      expect(book.post('readAll').error).toBe('LAYOUT');
    } finally {
      vi.unstubAllGlobals();
    }

    // Backwards compatibility: monthly-first detailed tab without allowance still works.
    const legacyMonthly = monthlyFixture({ detailedAllowance: false });
    const noAllowanceDoc = legacyMonthly.read();
    expect(noAllowanceDoc.people[0].monthlySpendingAllowance).toBeNull();
    expect(legacyMonthly.post('batchMutate', batch(noAllowanceDoc, [
      { type: 'updateAllowance', personIndex: 0, amount: 500 },
    ])).error).toBe('INVALID_TARGET');
  });

  it('keeps the original $20 Phone amount on a Weekly/Monthly round-trip rename', async () => {
    const { buildSandboxDiff } = await import('../src/engine/sandboxDiff');
    const {
      applyExpenseAmountUpdate,
      createExpenseAmountState,
      switchExpenseUnitState,
    } = await import('../src/components/editors/EditBottomSheet');
    const book = monthlyFixture();
    const original = book.read();
    const phone = original.people[0].expenses.find((e) => e.name === 'Phone');
    let amountState = createExpenseAmountState(String(Number(phone.amount.toFixed(2))), false, true);
    amountState = switchExpenseUnitState(amountState, true);
    amountState = switchExpenseUnitState(amountState, false);

    const draft = structuredClone(original);
    const draftPhone = draft.people[0].expenses.find((e) => e.id === phone.id);
    draftPhone.name = 'Phone plan';
    applyExpenseAmountUpdate(draftPhone, amountState, false);

    const diff = buildSandboxDiff(original, draft);
    expect(diff.ops).toEqual([{ type: 'updateExpense', personIndex: 0, row: 5, name: 'Phone plan' }]);
    const saved = book.post('batchMutate', batch(original, diff.ops));
    expect(saved.ok, saved.error).toBe(true);
    expect(book.detailed.get(5, 1).value).toBe('Phone plan');
    expect(book.detailed.get(5, 2).value).toBe(20);
  });

  it('flags frozen formulas in monthly subscriptions for What-If and distinguishes duplicate-named deletions', async () => {
    const { buildSandboxDiff } = await import('../src/engine/sandboxDiff');
    const { hasReadOnlyFormulas } = await import('../src/components/sandbox/WhatIfBar');
    const book = monthlyFixture();
    book.detailed.set(28, 2, 30, '=I2/100');
    book.detailed.set(29, 1, 'Streaming');
    const doc = book.read();

    expect(doc.people[0].monthlySubscriptions[1]).toMatchObject({ name: 'Coffee', amount: 30, amountReadOnly: true });
    expect(hasReadOnlyFormulas(doc)).toBe(true);

    const delRow27 = structuredClone(doc);
    delRow27.people[0].monthlySubscriptions = delRow27.people[0].monthlySubscriptions.filter((s) => s.row !== 27);
    const delRow29 = structuredClone(doc);
    delRow29.people[0].monthlySubscriptions = delRow29.people[0].monthlySubscriptions.filter((s) => s.row !== 29);

    const diff27 = buildSandboxDiff(doc, delRow27);
    const diff29 = buildSandboxDiff(doc, delRow29);
    expect(diff27.summaries[0]).toBe('Alex (Monthly Subscription): Delete "Streaming" ($12.00/mo, Tax, clears date 13th, row 27)');
    expect(diff29.summaries[0]).toBe('Alex (Monthly Subscription): Delete "Streaming" ($9.99/mo, Savings, row 29)');
    expect(diff27.summaries[0]).not.toBe(diff29.summaries[0]);
  });

  it('reads, protects, and clears insurance charge dates only when the Charge Date header is present', () => {
    // 1. Header present with literal date
    const book = monthlyFixture();
    book.detailed.set(23, 4, 'Charge Date');
    book.detailed.set(24, 4, '15th');
    const initial = book.read();
    expect(initial.people[0].insuranceItems[0]).toMatchObject({ name: 'Policy', amount: 240, chargeDate: '15th' });

    const updated = book.post('batchMutate', batch(initial, [
      { type: 'updateSubItem', personIndex: 0, section: 'insurance', row: 24, amount: 250 },
    ]));
    expect(updated.ok, updated.error).toBe(true);
    expect(book.detailed.get(24, 4).value).toBe('15th');

    const deleted = book.post('batchMutate', batch(updated.data, [
      { type: 'deleteSubItem', personIndex: 0, section: 'insurance', row: 24 },
    ]));
    expect(deleted.ok, deleted.error).toBe(true);
    expect(book.detailed.get(24, 1).value).toBe('');
    expect(book.detailed.get(24, 2).value).toBe('');
    expect(book.detailed.get(24, 4).value).toBe('');
    expect(deleted.data.people[0].openSlots.insurance).toBe(1);

    const added = book.post('batchMutate', batch(deleted.data, [
      { type: 'addSubItem', personIndex: 0, section: 'insurance', name: 'New Plan', amount: 210 },
    ]));
    expect(added.ok, added.error).toBe(true);
    expect(added.data.people[0].insuranceItems[0]).toMatchObject({ row: 24, name: 'New Plan', amount: 210 });
    expect(added.data.people[0].insuranceItems[0].chargeDate).toBeUndefined();
    expect(book.detailed.get(24, 4).value).toBe('');

    // 2. Header present with formula in D24 -> deletion rejected with PROTECTED_FORMULA
    book.detailed.set(24, 4, '15th', '="15th"');
    const withFormulaDate = book.read();
    expect(withFormulaDate.people[0].insuranceItems[0].chargeDate).toBe('15th');
    expect(book.post('batchMutate', batch(withFormulaDate, [
      { type: 'deleteSubItem', personIndex: 0, section: 'insurance', row: 24 },
    ])).error).toBe('PROTECTED_FORMULA');
    expect(book.detailed.get(24, 1).value).toBe('New Plan');
    expect(book.detailed.get(24, 4).formula).toBe('="15th"');

    // 3. Header present with blank A24/B24 and orphan date in D24 -> slot unavailable
    book.detailed.set(24, 1, '');
    book.detailed.set(24, 2, '');
    book.detailed.set(24, 4, '15th');
    const orphanDate = book.read();
    expect(orphanDate.people[0].openSlots.insurance).toBe(0);
    expect(book.post('batchMutate', batch(orphanDate, [
      { type: 'addSubItem', personIndex: 0, section: 'insurance', name: 'Blocked Plan', amount: 180 },
    ])).error).toBe('NO_SPACE');

    // 4. Header absent -> unrelated D24 content (literal and formula) is untouched
    const noHeader = monthlyFixture();
    noHeader.detailed.set(24, 4, 'Unrelated note', '=1+1');
    const noHeaderDoc = noHeader.read();
    expect(noHeaderDoc.people[0].insuranceItems[0].chargeDate).toBeUndefined();
    const delNoHeader = noHeader.post('batchMutate', batch(noHeaderDoc, [
      { type: 'deleteSubItem', personIndex: 0, section: 'insurance', row: 24 },
    ]));
    expect(delNoHeader.ok, delNoHeader.error).toBe(true);
    expect(noHeader.detailed.get(24, 4)).toEqual({ value: 'Unrelated note', formula: '=1+1' });
    expect(delNoHeader.data.people[0].openSlots.insurance).toBe(1);
    const addNoHeader = noHeader.post('batchMutate', batch(delNoHeader.data, [
      { type: 'addSubItem', personIndex: 0, section: 'insurance', name: 'Replacement', amount: 190 },
    ]));
    expect(addNoHeader.ok, addNoHeader.error).toBe(true);
    expect(noHeader.detailed.get(24, 4)).toEqual({ value: 'Unrelated note', formula: '=1+1' });
  });

  it('edits a second income source on the allowance tab without modifying the first', async () => {
    const { buildSandboxDiff } = await import('../src/engine/sandboxDiff');
    const book = monthlyFixture();
    book.allowance.set(3, 6, 'Side job');
    book.allowance.set(3, 7, 125);
    book.allowance.set(4, 6, 'Total income');
    book.allowance.set(4, 7, 1225, '=SUM(G2:G3)');
    book.allowance.set(6, 7, 0, '=G4-B6');

    const doc = book.read();
    expect(doc.people[1].incomeItems).toEqual([
      { id: 'inc-1-2', row: 2, name: 'Salary', amount: 1100, amountReadOnly: false },
      { id: 'inc-1-3', row: 3, name: 'Side job', amount: 125, amountReadOnly: false },
    ]);

    const draft = structuredClone(doc);
    draft.people[1].incomeItems[1].amount = 175;
    const diff = buildSandboxDiff(doc, draft);
    expect(diff.ops).toEqual([{ type: 'updateIncome', personIndex: 1, row: 3, amount: 175 }]);

    const saved = book.post('batchMutate', batch(doc, diff.ops));
    expect(saved.ok, saved.error).toBe(true);
    expect(book.allowance.get(2, 7).value).toBe(1100);
    expect(book.allowance.get(3, 7).value).toBe(175);
  });

  it('tracks category slot exhaustion, allows reusing a newly created category, and rejects exceeding capacity with NO_SPACE', () => {
    const book = monthlyFixture();
    // Configure Morgan's allowance tab with two editable expense rows (5 and 6) and one empty category slot (row 10).
    book.allowance.set(5, 1, 'Groceries');
    book.allowance.set(5, 2, 20.5);
    book.allowance.set(5, 3, 'Housing');
    book.allowance.set(6, 1, 'Internet');
    book.allowance.set(6, 2, 50);
    book.allowance.set(6, 3, 'Housing');
    book.allowance.set(7, 1, 'Total Expenses');
    book.allowance.set(7, 2, 0, '=SUM(B2:B6)');
    book.allowance.set(8, 1, 'Spending by Category');
    book.allowance.set(8, 2, '');
    book.allowance.set(9, 1, 'Housing');
    book.allowance.set(9, 2, 0, '=SUMIF(C2:C6,A9,B2:B6)');
    book.allowance.set(10, 1, '');
    book.allowance.set(10, 2, 0, '=SUMIF(C2:C6,A10,B2:B6)');
    book.allowance.set(11, 1, 'Total');
    book.allowance.set(11, 2, 0, '=SUM(B9:B10)');
    book.allowance.set(6, 7, 0, '=G3-B7');
    book.allowance.set(13, 7, 0, '=SUMIF(A2:A6,"*Alex*",B2:B6)');
    book.allowance.set(14, 7, 0, '=SUMIF(A2:A6,"*Taylor*",B2:B6)');

    const initial = book.read();
    expect(initial.people[1].categories).toEqual(['Housing']);
    expect(initial.people[1].openSlots.categories).toBe(1);

    // Assigning two distinct new categories in one batch exceeds the 1-slot capacity and writes nothing.
    expect(book.post('batchMutate', batch(initial, [
      { type: 'updateExpense', personIndex: 1, row: 5, category: 'Food' },
      { type: 'updateExpense', personIndex: 1, row: 6, category: 'Debt' },
    ])).error).toBe('NO_SPACE');
    expect(book.calls).toHaveLength(0);

    // Assigning Food consumes the single open category slot.
    const assignedFood = book.post('batchMutate', batch(initial, [
      { type: 'updateExpense', personIndex: 1, row: 5, category: 'Food' },
    ]));
    expect(assignedFood.ok, assignedFood.error).toBe(true);
    expect(assignedFood.data.people[1].categories).toEqual(['Housing', 'Food']);
    expect(assignedFood.data.people[1].openSlots.categories).toBe(0);

    // Reusing Food on another expense succeeds with 0 open category slots.
    const reusedFood = book.post('batchMutate', batch(assignedFood.data, [
      { type: 'updateExpense', personIndex: 1, row: 6, category: 'Food' },
    ]));
    expect(reusedFood.ok, reusedFood.error).toBe(true);
    expect(book.allowance.get(6, 3).value).toBe('Food');

    // Assigning a second new category (Debt) fails with NO_SPACE and leaves row 6 unchanged.
    expect(book.post('batchMutate', batch(reusedFood.data, [
      { type: 'updateExpense', personIndex: 1, row: 6, category: 'Debt' },
    ])).error).toBe('NO_SPACE');
    expect(book.allowance.get(6, 3).value).toBe('Food');
  });

  it('allows an amount-only update on an existing monthly-first payee label without rewriting the name', () => {
    const book = monthlyFixture();
    book.allowance.set(5, 1, 'Phone for Taylor');
    book.allowance.set(5, 2, 20.5);

    const doc = book.read();
    expect(computeBudget(doc).people[1].owedByTarget.Taylor).toBe(20.5);

    const saved = book.post('batchMutate', batch(doc, [
      { type: 'updateExpense', personIndex: 1, row: 5, amount: 35, weeklyAmount: null },
    ]));
    expect(saved.ok, saved.error).toBe(true);
    expect(book.allowance.get(5, 1).value).toBe('Phone for Taylor');
    expect(book.allowance.get(5, 2).value).toBe(35);
    expect(computeBudget(saved.data).people[1].owedByTarget.Taylor).toBe(35);
  });
});
