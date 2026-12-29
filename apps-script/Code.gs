/** Shared Budget Canvas bridge. See APPS_SCRIPT_SETUP.md for the workbook contract. */
var API_VERSION = '2.2.0';
var SHARED_FIELDS = ['firstLoan', 'secondLoan', 'extraMortgage', 'propertyTaxesMonthly',
  'homeInsuranceAnnual', 'trashWater', 'smud', 'pge', 'p3Smud', 'p3Pge'];
var RECEIPTS = 'SBC_MUTATION_V2';
var REVISION_KEY = 'SBC_REVISION_V2';
var REVISION_CLAIMS = 'SBC_REVISION_CLAIM_V2';
var REQUEST_LIFETIME = 24 * 60 * 60 * 1000;
var RESERVED_LABELS = [
  'total monthly expenses', 'total monthly subscriptions', 'total yearly subscriptions', 'total yearly bills',
  'monthly subscriptions breakdown', 'insurance breakdown (monthly)', 'yearly subscriptions', 'yearly bills', 'insurance', 'monthly expenses',
  'add to mortgage account', 'add to tax account', 'total expenses', 'spending by category',
  'total', 'money in', 'total income', 'monthly spending allowance',
  'left over after spending money', 'left over after allowance'
];

function doGet() {
  return jsonOut_({ ok: true, service: 'shared-budget-canvas', version: API_VERSION });
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents;
    require_(typeof raw === 'string' && raw.length <= 64000, 'INVALID_REQUEST');
    var body;
    try { body = JSON.parse(raw); } catch (_) { fail_('INVALID_REQUEST'); }
    require_(body && typeof body === 'object' && body.version === API_VERSION, 'VERSION');
    var lock = LockService.getScriptLock();
    require_(lock.tryLock(10000), 'BUSY');
    try {
      var properties = PropertiesService.getScriptProperties();
      authenticate_(properties, body.key);
      var id = properties.getProperty('SPREADSHEET_ID');
      require_(id && typeof Sheets !== 'undefined', 'CONFIGURATION');
      if (body.action === 'readAll') return jsonOut_(snapshotResponse_(id));
      if (body.action === 'batchMutate') return jsonOut_(mutate_(id, body));
      if (body.action === 'reconcileMutation') return jsonOut_(reconcile_(id, body.requestId));
      fail_('INVALID_REQUEST');
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return jsonOut_({ ok: false, version: API_VERSION, error: err && err.budgetCode || 'UNAVAILABLE' });
  }
}

function require_(condition, code) {
  if (!condition) fail_(code);
}

function fail_(code) {
  var error = new Error(code);
  error.budgetCode = code;
  throw error;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function authenticate_(properties, input) {
  var keys;
  try { keys = JSON.parse(properties.getProperty('DEVICE_KEYS') || '[]'); } catch (_) { fail_('CONFIGURATION'); }
  var validKey = function (key) { return typeof key === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(key); };
  require_(Array.isArray(keys) && keys.length > 0 && keys.length <= 20 && keys.every(validKey), 'CONFIGURATION');
  var now = Date.now();
  var failures;
  try { failures = JSON.parse(properties.getProperty('SBC_AUTH_FAILURES') || 'null'); } catch (_) { failures = null; }
  if (!failures || failures.until <= now) failures = { count: 0, until: now + 600000 };
  require_(failures.count < 10, 'THROTTLED');
  var match = validKey(input) && keys.reduce(function (matched, key) {
    var result = verifyKey_(input, key);
    return matched || result;
  }, false);
  if (!match) {
    failures.count++;
    properties.setProperty('SBC_AUTH_FAILURES', JSON.stringify(failures));
    fail_('ACCESS_DENIED');
  }

}

function verifyKey_(input, expected) {
  if (input.length !== expected.length) return false;
  var diff = 0;
  for (var i = 0; i < expected.length; i++) diff |= input.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function digest_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(value))
    .map(function (n) { return ('0' + ((n + 256) % 256).toString(16)).slice(-2); }).join('');
}

function normStr_(value) {
  return String(value == null ? '' : value).replace(/[\u2018\u2019'`]/g, "'").trim().toLowerCase();
}

function slotLabel_(label, labelFormula, amount, amountFormula) {
  require_(!labelFormula, 'LAYOUT');
  if (label === '') {
    require_(amount === '' && !amountFormula, 'LAYOUT');
    return '';
  }
  require_(typeof label === 'string' && label.trim() && label === label.trim(), 'LAYOUT');
  return label;
}

function toNum_(value) {
  require_(typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1000000000, 'LAYOUT');
  return value;
}

function money_(value) {
  require_(typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1000000000 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 0.00002, 'INVALID_AMOUNT');
  return value;
}

function parseWeeklyFormula_(formula) {
  var match = String(formula).match(/^=\s*([+-]?\d+(?:\.\d+)?)\s*\*\s*52\s*\/\s*12\s*$/i);
  if (!match) return null;
  var amount = Number(match[1]);
  return Number.isFinite(amount) && Math.abs(amount) <= 1000000000 &&
    Math.abs(amount * 100 - Math.round(amount * 100)) < 0.00002 ? amount : null;
}

function plainText_(value, allowInsurance) {
  require_(typeof value === 'string' && value.trim() === value && value.length > 0 &&
    value.length <= 150 && !/[\x00-\x1f]/.test(value), 'INVALID_LABEL');
  var normalized = normStr_(value);
  require_((allowInsurance && normalized === 'insurance') ||
    (RESERVED_LABELS.indexOf(normalized) < 0 && normalized.indexOf('sub totals owed') !== 0 &&
      normalized !== 'total insurance'), 'INVALID_LABEL');
  return value;
}

function detectLinkedTarget_(formula, anchors, personIndex, row) {
  if (!formula) return { linked: false, linkedTarget: null };
  var normalized = canonicalFormula_(formula);
  if (anchors && anchors.monthlyFirst) {
    if (anchors.links && anchors.links[row]) return { linked: true, linkedTarget: anchors.links[row].target };
    if (personIndex === 2 && normalized === "='SHARED EXPENSES'!J12/2") return { linked: true, linkedTarget: 'homeInsuranceHalf' };
  }
  var match = String(formula).trim().match(/^=\s*'Shared Expenses'!\$?([BCD])\$?([345])\s*$/i);
  if (match && Number(match[2]) === personIndex + 3) {
    return { linked: true, linkedTarget: { B: 'mortgage', C: 'taxes', D: 'utilities' }[match[1].toUpperCase()] };
  }
  if (anchors && row === anchors.insTotalMonthlyRow &&
      normalized === canonicalFormula_('=SUM(C' + anchors.insStart + ':C' + anchors.insEnd + ')')) {
    return { linked: true, linkedTarget: 'insurance' };
  }
  return { linked: false, linkedTarget: null, amountReadOnly: parseWeeklyFormula_(formula) === null };
}

function canonicalFormula_(formula) {
  // Callers use this only for comparisons of known references and numeric formulas.
  return String(formula || '').split(/("(?:[^"]|"")*"|'(?:[^']|'')*')/).map(function (part, index) {
    return index % 2 ? part.toUpperCase() : part.replace(/[\s$]/g, '').toUpperCase();
  }).join('').replace(/^=SUM\(([A-Z]+\d+):\1\)$/, '=SUM($1)');
}

function discoverContext_(ss) {
  var sharedSheet = ss.getSheetByName('Shared Expenses');
  require_(sharedSheet, 'LAYOUT');
  var labels = sharedSheet.getRange('A3:A5');
  var formulas = labels.getFormulas();
  var names = labels.getValues().map(function (row, index) {
    require_(!formulas[index][0] && typeof row[0] === 'string' && row[0].trim() === row[0] && row[0], 'LAYOUT');
    return row[0];
  });
  var seen = Object.create(null);
  var monthlyFirst;
  var people = names.map(function (name, index) {
    var key = normStr_(name);
    require_(!seen[key] && !/[()\x00-\x1f]/.test(name), 'LAYOUT');
    seen[key] = true;
    var title = normStr_(name + "'s Budget");
    var matches = ss.getSheets().filter(function (candidate) { return normStr_(candidate.getName()) === title; });
    require_(matches.length === 1, 'LAYOUT');
    var sheet = matches[0];
    if (index === 0) monthlyFirst = normStr_(sheet.getRange(1, 1).getValue()) === 'monthly expenses';
    if (monthlyFirst) {
      return { index: index, name: name, sheet: sheet, layout: ['detailed', 'allowance', 'compact'][index],
        anchors: monthlyAnchors_(sheet, index, names) };
    }
    var layout = detectLayout_(sheet);
    require_(layout === ['detailed', 'allowance', 'compact'][index], 'LAYOUT');
    var a = layout === 'detailed' ? scanDetailedAnchors_(sheet) :
      layout === 'allowance' ? scanAllowanceAnchors_(sheet) : scanCompactAnchors_(sheet);
    validateLayout_(sheet, layout, a);
    return { index: index, name: name, sheet: sheet, layout: layout, anchors: a };
  });
  return { sharedSheet: sharedSheet, people: people, monthlyFirst: monthlyFirst };
}

function detectLayout_(sheet) {
  var vals = sheet.getRange(1, 1, sheet.getLastRow(), 7).getValues();
  var row = function (col, label) { return vals.some(function (v) { return normStr_(v[col]) === label; }); };
  if (row(0, 'yearly subscriptions') && row(0, 'monthly expenses') && row(1, 'add to mortgage account')) return 'detailed';
  if (row(5, 'monthly spending allowance') && row(5, 'money in') && row(0, 'total expenses')) return 'allowance';
  // Compact tabs identify themselves explicitly in A1.
  if (normStr_(vals[0][0]) === 'expenses' && row(0, 'total expenses') &&
      !row(5, 'money in') && !row(0, 'spending by category')) return 'compact';
  fail_('LAYOUT');
}

function validateLayout_(sheet, layout, a) {
  var vals = sheet.getRange(1, 1, sheet.getLastRow(), 7).getValues();
  function unique(col, text, start, end) {
    return vals.slice(start - 1, end).filter(function (v) { return normStr_(v[col - 1]) === text; }).length === 1;
  }
  require_(a.mStart > 0 && a.mEnd >= a.mStart && a.totExpRow > a.mEnd, 'LAYOUT');
  if (layout !== 'compact') {
    require_(a.incStart > 0 && a.incEnd >= a.incStart && a.catStart > a.totExpRow &&
      a.catEnd >= a.catStart, 'LAYOUT');
  }
  if (layout === 'detailed') {
    require_(a.ysHeader > 0 && a.ysEnd > a.ysHeader && a.ysMonthly < a.ybHeader &&
      a.ybEnd > a.ybHeader && a.ybMonthly < a.insHeader && a.insEnd >= a.insStart &&
      a.insTotalMonthlyRow >= a.mStart && a.insTotalMonthlyRow <= a.mEnd &&
      a.mortAcctRow < a.taxAcctRow && a.taxAcctRow < a.totExpRow, 'LAYOUT');
    require_(unique(1, 'insurance', a.ybMonthly + 1, a.mHeader - 1) &&
      unique(1, 'monthly expenses', 1, vals.length) &&
      unique(2, 'total insurance', a.mStart, a.mEnd) &&
      unique(2, 'add to mortgage account', a.mStart, a.totExpRow) &&
      unique(2, 'add to tax account', a.mStart, a.totExpRow) &&
      unique(2, 'total expenses', a.mStart, vals.length), 'LAYOUT');
    require_(detectLinkedTarget_(sheet.getRange(a.insTotalMonthlyRow, 3).getFormula(), a, 0,
      a.insTotalMonthlyRow).linkedTarget === 'insurance', 'LAYOUT');
    if (a.allowanceRow > 0 || a.afterAllowanceRow > 0) {
      require_(a.allowanceRow > 0 && a.afterAllowanceRow > 0 &&
        a.leftOverRow < a.allowanceRow && a.allowanceRow < a.afterAllowanceRow &&
        unique(7, 'monthly spending allowance', 1, vals.length) &&
        vals.filter(function (v) {
          var t = normStr_(v[6]);
          return t === 'left over after spending money' || t === 'left over after allowance';
        }).length === 1, 'LAYOUT');
    }
  } else {
    require_(unique(1, 'total expenses', 2, vals.length), 'LAYOUT');
    if (layout === 'allowance') require_(a.allowanceRow > 0 && unique(6, 'monthly spending allowance', 1, vals.length), 'LAYOUT');
  }
}

function scanDetailedAnchors_(sheet) {
  var maxR = sheet.getLastRow();
  var vals = sheet.getRange(1, 1, maxR, 11).getValues();
  var a = {
    ysHeader: -1, ysEnd: -1, ysTotal: -1, ysMonthly: -1,
    ybHeader: -1, ybEnd: -1, ybTotal: -1, ybMonthly: -1,
    insHeader: -1, insStart: -1, insEnd: -1,
    mHeader: -1, mStart: -1, mEnd: -1,
    mortAcctRow: -1, taxAcctRow: -1, totExpRow: -1,
    insTotalMonthlyRow: -1,
    catHeader: -1, catStart: -1, catEnd: -1, catTotal: -1,
    incHeader: -1, incStart: -1, incEnd: -1, incTotal: -1,
    leftOverRow: -1, allowanceRow: -1, afterAllowanceRow: -1,
    owedHeader: -1, owedToP2Row: -1, owedToP3Row: -1
  };

  for (var r = 0; r < vals.length; r++) {
    var rowNum = r + 1;
    var cA = normStr_(vals[r][0]);
    var cB = normStr_(vals[r][1]);
    var cG = normStr_(vals[r][6]);

    if (cA === 'yearly subscriptions') a.ysHeader = rowNum;
    if (cA === 'yearly bills') a.ybHeader = rowNum;
    if (cA === 'insurance' && a.ybMonthly > 0 && rowNum > a.ybMonthly && a.mHeader < 0) a.insHeader = rowNum;
    if (cA === 'monthly expenses') a.mHeader = rowNum;
    if (cA === 'spending by category') a.catHeader = rowNum;

    if (a.ysHeader > 0 && a.ysTotal < 0 && rowNum > a.ysHeader && cB === 'total') {
      a.ysTotal = rowNum;
      a.ysEnd = rowNum - 1;
      a.ysMonthly = rowNum + 1;
    }
    if (a.ybHeader > 0 && a.ybTotal < 0 && rowNum > a.ybHeader && cB === 'total') {
      a.ybTotal = rowNum;
      a.ybEnd = rowNum - 1;
      a.ybMonthly = rowNum + 1;
    }
    if (cB === 'add to mortgage account') a.mortAcctRow = rowNum;
    if (cB === 'add to tax account') a.taxAcctRow = rowNum;
    if (cB === 'total expenses' && a.mHeader > 0 && rowNum > a.mHeader) a.totExpRow = rowNum;
    if (cB === 'total insurance' && a.mHeader > 0 && rowNum > a.mHeader) a.insTotalMonthlyRow = rowNum;
    if (a.catHeader > 0 && a.catTotal < 0 && rowNum > a.catHeader && cA === 'total') {
      a.catStart = a.catHeader + 1;
      a.catEnd = rowNum - 1;
      a.catTotal = rowNum;
    }

    if (cG === 'money in') a.incHeader = rowNum;
    if (a.incHeader > 0 && a.incTotal < 0 && rowNum > a.incHeader && cG === 'total income') {
      a.incStart = a.incHeader + 1;
      a.incEnd = rowNum - 1;
      a.incTotal = rowNum;
    }
    if (cG === 'left over') a.leftOverRow = rowNum;
    if (cG === 'monthly spending allowance') a.allowanceRow = rowNum;
    if (cG === 'left over after spending money' || cG === 'left over after allowance') a.afterAllowanceRow = rowNum;
    if (cG.indexOf('sub totals owed') === 0) {
      a.owedHeader = rowNum;
      a.owedToP2Row = rowNum + 1;
      a.owedToP3Row = rowNum + 2;
    }
  }

  if (a.insHeader > 0 && a.mHeader > 0) {
    a.insStart = a.insHeader + 1;
    a.insEnd = a.mHeader - 1;
  }
  if (a.mHeader > 0 && a.mortAcctRow > 0) {
    a.mStart = a.mHeader + 1;
    a.mEnd = a.mortAcctRow - 1;
  }
  return a;
}

function scanAllowanceAnchors_(sheet) {
  var maxR = sheet.getLastRow();
  var vals = sheet.getRange(1, 1, maxR, 10).getValues();
  var a = {
    mStart: 2, mEnd: -1, totExpRow: -1,
    catHeader: -1, catStart: -1, catEnd: -1, catTotal: -1,
    incHeader: -1, incStart: -1, incEnd: -1, incTotal: -1,
    leftOverRow: -1, allowanceRow: -1, afterAllowanceRow: -1,
    owedHeader: -1, owedToP1Row: -1, owedToP3Row: -1
  };
  for (var r = 0; r < vals.length; r++) {
    var rowNum = r + 1;
    var cA = normStr_(vals[r][0]);
    var cF = normStr_(vals[r][5]);
    if (a.totExpRow < 0 && cA === 'total expenses') {
      a.totExpRow = rowNum;
      a.mEnd = rowNum - 1;
    }
    if (cA === 'spending by category') a.catHeader = rowNum;
    if (a.catHeader > 0 && a.catTotal < 0 && rowNum > a.catHeader && cA === 'total') {
      a.catStart = a.catHeader + 1;
      a.catEnd = rowNum - 1;
      a.catTotal = rowNum;
    }
    if (cF === 'money in') a.incHeader = rowNum;
    if (a.incHeader > 0 && a.incTotal < 0 && rowNum > a.incHeader && cF === 'total income') {
      a.incStart = a.incHeader + 1;
      a.incEnd = rowNum - 1;
      a.incTotal = rowNum;
    }
    if (cF === 'income minus expenses') a.leftOverRow = rowNum;
    if (cF === 'monthly spending allowance') a.allowanceRow = rowNum;
    if (cF === 'left over after spending money') a.afterAllowanceRow = rowNum;
    if (cF.indexOf('sub totals owed') === 0) {
      a.owedHeader = rowNum;
      a.owedToP1Row = rowNum + 1;
      a.owedToP3Row = rowNum + 2;
    }
  }
  return a;
}

function scanCompactAnchors_(sheet) {
  var maxR = sheet.getLastRow();
  var vals = sheet.getRange(1, 1, maxR, 5).getValues();
  var a = { mStart: 2, mEnd: -1, totExpRow: -1, owedToP2Row: 2, owedToP1Row: 3 };
  for (var r = 0; r < vals.length; r++) {
    var rowNum = r + 1;
    var cA = normStr_(vals[r][0]);
    if (a.totExpRow < 0 && cA === 'total expenses') {
      a.totExpRow = rowNum;
      a.mEnd = rowNum - 1;
    }
  }
  return a;
}

// The monthly-first workbook uses the same A/B expense columns on all three tabs.
// Locate section boundaries by label. Formulas below must cover those exact rows.
function monthlyAnchors_(sh, index, names) {
  var grid = sh.getRange(1, 1, sh.getLastRow(), 9).getValues();
  function find(col, label, start, end) {
    var match = 0;
    for (var r = start || 1; r <= (end || grid.length); r++) {
      if (normStr_(grid[r - 1][col - 1]) !== normStr_(label)) continue;
      require_(!match && !sh.getRange(r, col).getFormula(), 'LAYOUT');
      match = r;
    }
    require_(match, 'LAYOUT');
    return match;
  }
  function findOptional(col, labels, start, end) {
    var normalized = labels.map(normStr_);
    var match = 0;
    for (var r = start || 1; r <= (end || grid.length); r++) {
      if (normalized.indexOf(normStr_(grid[r - 1][col - 1])) < 0) continue;
      require_(!match && !sh.getRange(r, col).getFormula(), 'LAYOUT');
      match = r;
    }
    return match;
  }
  var detailed = index === 0, side = detailed ? 8 : 6;
  require_(normStr_(grid[0][0]) === (detailed ? 'monthly expenses' : 'money out'), 'LAYOUT');
  var total = find(1, detailed ? 'Total Monthly Expenses' : 'Total Expenses');
  var a = { monthlyFirst: true, mStart: 2, mEnd: total - 1, totExpRow: total };
  require_(total > 2, 'LAYOUT');
  if (index === 2) {
    a.owedToP2Row = 2;
    a.owedToP1Row = 3;
    return a;
  }
  a.catStart = find(1, 'Spending by Category', total + 1) + 1;
  a.catTotal = find(1, 'Total', a.catStart);
  a.catEnd = a.catTotal - 1;
  a.incStart = find(side, 'Money In') + 1;
  a.incTotal = find(side, 'Total Income');
  a.incEnd = a.incTotal - 1;
  a.leftOverRow = find(side, detailed ? 'Left Over' : 'Income minus expenses');
  require_(a.catEnd >= a.catStart && a.incEnd >= a.incStart && a.leftOverRow > a.incTotal, 'LAYOUT');
  a.owedToP3Row = find(side, names[index] + ' owed to ' + names[2]);
  if (!detailed) {
    a.allowanceRow = find(side, 'Monthly Spending Allowance');
    a.afterAllowanceRow = find(side, 'Left over (Send to ' + names[0] + ')');
    a.owedToP1Row = find(side, names[1] + ' owed to ' + names[0]);
    require_(a.leftOverRow < a.allowanceRow && a.allowanceRow < a.afterAllowanceRow, 'LAYOUT');
    return a;
  }
  a.owedToP2Row = find(side, names[0] + ' owed to ' + names[1]);
  a.allowanceRow = findOptional(side, ['Monthly Spending Allowance']);
  a.afterAllowanceRow = findOptional(side, ['Left Over After Allowance', 'Left Over After Spending Money']);
  a.combinedRow = find(side, 'Combined Left Over');
  if (a.allowanceRow || a.afterAllowanceRow) {
    require_(a.allowanceRow > 0 && a.afterAllowanceRow > 0 &&
      a.leftOverRow < a.allowanceRow && a.allowanceRow < a.afterAllowanceRow &&
      a.afterAllowanceRow < a.combinedRow, 'LAYOUT');
  }
  a.mortAcctRow = find(side, 'Add to Mortgage Account');
  a.taxAcctRow = find(side, 'Add to Tax Account');
  a.savingsRow = find(side, 'Add to Savings Account');
  a.transferRow = find(side, 'Total Transfers');
  require_(a.taxAcctRow === a.mortAcctRow + 1 && a.savingsRow === a.taxAcctRow + 1, 'LAYOUT');
  require_(normStr_(grid[0][4]) === 'account' && normStr_(grid[0][5]) === 'charge date', 'LAYOUT');
  var prev = a.catTotal;
  a.links = {};
  function section(prefix, header, label, target, summary) {
    var start = find(1, header, prev + 1) + 1;
    var end = find(1, label, start) - 1;
    require_(end >= start, 'LAYOUT');
    if (prefix === 'ins') {
      a.insHasChargeDate = normStr_(grid[start - 2][3]) === 'charge date';
      if (a.insHasChargeDate) require_(!sh.getRange(start - 1, 4).getFormula(), 'LAYOUT');
    } else {
      require_(normStr_(grid[start - 2][3]) === 'charge date', 'LAYOUT');
    }
    if (prefix === 'sub') require_(normStr_(grid[start - 2][2]) === 'account', 'LAYOUT');
    a[prefix + 'Start'] = start;
    a[prefix + 'End'] = end;
    var row = find(1, summary || label, a.mStart, a.mEnd);
    a.links[row] = { target: target, ref: (summary ? '=C' : '=B') + (end + 1) };
    prev = end + 1;
    return row;
  }
  a.insTotalMonthlyRow = section('ins', 'Insurance Breakdown (Monthly)', 'Total Insurance', 'insurance');
  a.subRow = section('sub', 'Monthly Subscriptions Breakdown', 'Total Monthly Subscriptions', 'monthlySubscriptions');
  section('ys', 'Yearly Subscriptions', 'Total Yearly Subscriptions', 'yearlySubscriptions', 'Yearly Subscriptions (Monthly Eq.)');
  section('yb', 'Yearly Bills', 'Total Yearly Bills', 'yearlyBills', 'Yearly Bills (Monthly Eq.)');
  return a;
}

function currentSharedInputs_(sh) {
  var cells = {}, values = {};
  function input(field, row, col, label) {
    var cell = sh.getRange(row, col);
    require_(normStr_(sh.getRange(row, 8).getValue()) === label && !cell.getFormula(), 'LAYOUT');
    var value = toNum_(cell.getValue());
    require_(value >= 0 && Math.abs(value * 100 - Math.round(value * 100)) < 0.00002, 'LAYOUT');
    cells[field] = [row, col];
    values[field] = value;
  }
  input('firstLoan', 3, 9, 'first loan');
  input('secondLoan', 4, 9, 'second loan');
  input('extraMortgage', 5, 9, 'extra mortgage');
  input('propertyTaxesMonthly', 11, 10, 'property taxes');
  input('homeInsuranceAnnual', 12, 9, 'home insurance');
  input('trashWater', 17, 9, 'trash, water, sewer');
  input('smud', 18, 9, 'smud');
  input('pge', 19, 9, 'pge');
  input('p3Smud', 18, 10, 'smud');
  input('p3Pge', 19, 10, 'pge');
  var base = canonicalFormula_(sh.getRange(5, 2).getFormula()).match(/^=(\d+(?:\.\d{1,2})?)\+\(I5\/3\)$/);
  require_(base && Number.isFinite(sh.getRange(5, 2).getValue()), 'LAYOUT');
  values.p3MortgageBase = toNum_(Number(base[1]));
  require_(blankSlot_(readSlot_(sh, 6, [9])) && blankSlot_(readSlot_(sh, 20, [9, 10])), 'LAYOUT');
  return { cells: cells, values: values };
}

function validateMonthlyFormulas_(ctx, verify, sumRange) {
  var people = ctx.people, shared = ctx.sharedSheet;
  function ref(index, col, row) {
    return "'" + people[index].sheet.getName().replace(/'/g, "''") + "'!" + col + row;
  }
  function check(row, col, formula) { verify(shared, row, col, '=' + formula); }
  check(7, 9, 'CEILING(SUM(I3:I6),1)');
  check(12, 10, 'I12/12');
  check(17, 10, 'ROUND(I17/3,0)');
  check(21, 9, 'SUM(I17:I20)');
  check(21, 10, 'SUM(J17:J20)');
  [3, 4, 5].forEach(function (r) {
    if (r < 5) check(r, 2, '(I7-B5)/2');
    check(r, 3, 'J11/3');
    check(r, 4, r === 5 ? 'J21' : 'ROUND(I21/3,0)');
  });
  check(4, 5, 'E10');
  check(5, 5, 'E12');
  check(3, 6, 'B3+C3+D3');
  check(4, 6, 'CEILING(SUM(B4,C4,D4,E4),1)');
  check(5, 6, 'CEILING(SUM(B5:E5),1)');
  check(10, 5, 'B10-B12');
  check(11, 5, 'B11-B14');
  check(12, 5, 'B15-B13');
  check(15, 5, 'E10+E12');
  check(16, 5, '-E10-E11');
  check(17, 5, 'E11-E12');
  check(18, 5, 'SUM(E15:E17)');
  people.forEach(function (p, index) {
    var a = p.anchors, sh = p.sheet;
    var col = [9, 7, 5][index], letter = columnName_(col);
    var end = a.mEnd;
    verify(sh, a.totExpRow, 2, sumRange('B', 2, end));
    function owed(row, target, sharedRow, suffix) {
      var name = people[target].name;
      require_(!/[*?~"]/.test(name), 'LAYOUT');
      verify(sh, row, col, '=SUMIF(A2:A' + end + ',"*' + name + '*",B2:B' + end + ')' + (suffix || ''));
      check(sharedRow, 2, ref(index, letter, row));
    }
    if (index === 2) {
      owed(a.owedToP2Row, 1, 14);
      owed(a.owedToP1Row, 0, 15);
      return;
    }
    verify(sh, a.incTotal, col, sumRange(letter, a.incStart, a.incEnd));
    verify(sh, a.leftOverRow, col, '=' + letter + a.incTotal + '-B' + a.totExpRow);
    for (var r = a.catStart; r <= a.catEnd; r++) {
      verify(sh, r, 2, '=SUMIF(C2:C' + end + ',A' + r + ',B2:B' + end + ')');
    }
    verify(sh, a.catTotal, 2, sumRange('B', a.catStart, a.catEnd));
    if (index === 1) {
      owed(a.owedToP1Row, 0, 10);
      owed(a.owedToP3Row, 2, 11);
      verify(sh, a.afterAllowanceRow, 7, '=ROUNDUP(G' + a.leftOverRow + '-G' + a.allowanceRow + ')');
      return;
    }
    owed(a.owedToP2Row, 1, 12);
    owed(a.owedToP3Row, 2, 13, '+B' + a.insTotalMonthlyRow);
    if (a.allowanceRow > 0) {
      verify(sh, a.afterAllowanceRow, 9, '=I' + a.leftOverRow + '-I' + a.allowanceRow);
      verify(sh, a.combinedRow, 9, '=I' + a.afterAllowanceRow + '+' + ref(1, 'G', people[1].anchors.afterAllowanceRow));
    } else {
      verify(sh, a.combinedRow, 9, '=I' + a.leftOverRow + '+' + ref(1, 'G', people[1].anchors.afterAllowanceRow));
    }
    Object.keys(a.links).forEach(function (row) { verify(sh, Number(row), 2, a.links[row].ref); });
    ['ins', 'sub', 'ys', 'yb'].forEach(function (key) {
      var start = a[key + 'Start'], last = a[key + 'End'];
      verify(sh, last + 1, 2, sumRange('B', start, last));
      if (key === 'ys' || key === 'yb') {
        for (var row = start; row <= last + 1; row++) verify(sh, row, 3, '=B' + row + '/12');
      }
    });
    // The transfer SUMIFs may cover fewer rows than the subscription total.
    // Require the same contiguous range on all accounts and expose any omissions.
    var range = canonicalFormula_(sh.getRange(a.mortAcctRow, 9).getFormula()).match(/SUMIF\(C\d+:C(\d+),/);
    require_(range && rowIn_(Number(range[1]), a.subStart, a.subEnd), 'LAYOUT');
    a.transferEnd = Number(range[1]);
    ['Mortgage', 'Tax', 'Savings'].forEach(function (account, i) {
      var offset = ["-'Shared Expenses'!I19", "+'Shared Expenses'!I19", ''][i];
      verify(sh, a.mortAcctRow + i, 9, '=ROUNDUP(ROUND(SUMIF(C' + a.subStart + ':C' + a.transferEnd +
        ',"' + account + '",B' + a.subStart + ':B' + a.transferEnd + ')+SUMIF(E2:E' + end +
        ',"' + account + '",B2:B' + end + ')' + offset + ',2),0)');
    });
    verify(sh, a.transferRow, 9, sumRange('I', a.mortAcctRow, a.savingsRow));
  });
}

function subItemCols_(a, section) {
  if (!a.monthlyFirst) return [2, 3];
  if (section === 'monthlySubscriptions') return [1, 2, 3, 4];
  if (section === 'insurance') return a.insHasChargeDate ? [1, 2, 4] : [1, 2];
  return [1, 2, 4];
}

function validAccount_(value, monthlyFirst) {
  return value === 'Tax' || value === 'Mortgage' || (monthlyFirst && value === 'Savings');
}

function readPerson_(p) {
  var sh = p.sheet, a = p.anchors;
  var detailed = p.layout === 'detailed', compact = p.layout === 'compact';
  var first = detailed && !a.monthlyFirst ? 2 : 1;
  var person = {
    index: p.index, name: p.name, layout: p.layout, incomeItems: [], monthlySpendingAllowance: null,
    yearlySubscriptions: [], yearlyBills: [], insuranceItems: [], monthlySubscriptions: [], expenses: [], categories: []
  };
  function items(key, start, end, col, extra) {
    var list = [];
    for (var r = start; r <= end; r++) {
      var label = sh.getRange(r, col), amount = sh.getRange(r, col + 1);
      var formula = amount.getFormula();
      var raw = label.getValue();
      if (a.monthlyFirst && typeof raw === 'string' && raw.trim()) raw = raw.trim();
      var name = slotLabel_(raw, label.getFormula(), amount.getValue(), formula);
      if (!name) continue;
      var item = { id: key + '-' + p.index + '-' + r, row: r, name: name,
        amount: toNum_(amount.getValue()), amountReadOnly: !!formula };
      if (extra) extra(item, r, formula);
      list.push(item);
    }
    return list;
  }
  function text(row, col) {
    var cell = sh.getRange(row, col), value = cell.getValue();
    require_(!cell.getFormula() && typeof value === 'string' && value === value.trim(), 'LAYOUT');
    return value;
  }
  function date(item, row, col) {
    var value = sh.getRange(row, col).getDisplayValue();
    if (value) item.chargeDate = value;
  }
  if (!compact) {
    person.incomeItems = items('inc', a.incStart, a.incEnd, detailed ? (a.monthlyFirst ? 8 : 7) : 6);
    for (var r = a.catStart; r <= a.catEnd; r++) {
      var category = text(r, 1);
      if (category) person.categories.push(category);
    }
    if (a.allowanceRow > 0) {
      var allowanceCol = detailed ? (a.monthlyFirst ? 9 : 8) : 7;
      var allowance = sh.getRange(a.allowanceRow, allowanceCol);
      person.monthlySpendingAllowance = toNum_(allowance.getValue());
      require_(person.monthlySpendingAllowance >= 0 && !allowance.getFormula(), 'LAYOUT');
    }
  }
  if (detailed) {
    function annual(item, row) { if (a.monthlyFirst) date(item, row, 4); }
    person.yearlySubscriptions = items('ys', a.ysStart || a.ysHeader + 1, a.ysEnd, first, annual);
    person.yearlyBills = items('yb', a.ybStart || a.ybHeader + 1, a.ybEnd, first, annual);
    person.insuranceItems = items('ins', a.insStart, a.insEnd, first, function (item, row) {
      if (a.monthlyFirst && a.insHasChargeDate) date(item, row, 4);
    });
    if (a.monthlyFirst) {
      person.monthlySubscriptions = items('sub', a.subStart, a.subEnd, 1, function (item, row) {
        item.account = text(row, 3);
        require_(validAccount_(item.account, true), 'LAYOUT');
        item.excludedFromTransfers = row > a.transferEnd;
        date(item, row, 4);
      });
    }
  }
  person.expenses = items('exp', a.mStart, a.mEnd, first, function (item, row, formula) {
    var link = detectLinkedTarget_(formula, a, p.index, row);
    item.formula = formula || null;
    item.weeklyAmount = parseWeeklyFormula_(formula);
    item.linked = link.linked;
    item.linkedTarget = link.linkedTarget;
    item.amountReadOnly = !!link.amountReadOnly;
    item.category = compact ? null : text(row, first + 2);
    item.account = null;
    if (detailed) {
      var account = text(row, first + 4);
      if (row === a.subRow) require_(account === 'Split (See Below)', 'LAYOUT');
      else {
        require_(validAccount_(account, a.monthlyFirst), 'LAYOUT');
        item.account = account;
      }
      if (a.monthlyFirst) date(item, row, 6);
    }
  });
  if (a.monthlyFirst) {
    // Only offer empty slots covered by the workbook's formulas.
    function count(start, end, cols) {
      var n = 0;
      for (var r = start; r <= end; r++) if (availableSlot_(sh, r, cols)) n++;
      return n;
    }
    person.openSlots = { expenses: count(a.mStart, a.mEnd, detailed ? [1,2,3,5,6] : compact ? [1,2] : [1,2,3]) };
    if (!compact) person.openSlots.categories = count(a.catStart, a.catEnd, [1]);
    if (detailed) {
      person.openSlots.insurance = count(a.insStart, a.insEnd, subItemCols_(a, 'insurance'));
      person.openSlots.monthlySubscriptions = count(a.subStart, a.transferEnd, subItemCols_(a, 'monthlySubscriptions'));
      person.openSlots.yearlySubscriptions = count(a.ysStart, a.ysEnd, subItemCols_(a, 'yearlySubscriptions'));
      person.openSlots.yearlyBills = count(a.ybStart, a.ybEnd, subItemCols_(a, 'yearlyBills'));
    }
  }
  return person;
}

function sharedInputs_(ss, ctx) {
  if (ctx.monthlyFirst) return currentSharedInputs_(ctx.sharedSheet);
  var cells = {};
  var values = {};
  var used = Object.create(null);
  SHARED_FIELDS.concat(['p3MortgageBase']).forEach(function (field) {
    var range = ss.getRangeByName('SBC_' + field);
    require_(range && range.getSheet().getSheetId() === ctx.sharedSheet.getSheetId() &&
      range.getNumRows() === 1 && range.getNumColumns() === 1 && !range.getFormula(), 'LAYOUT');
    var address = range.getA1Notation();
    require_(!used[address] && !(range.getRow() >= 3 && range.getRow() <= 5 && range.getColumn() <= 4), 'LAYOUT');
    used[address] = true;
    cells[field] = [range.getRow(), range.getColumn()];
    values[field] = toNum_(range.getValue());
    require_(values[field] >= 0, 'LAYOUT');
    require_(Math.abs(values[field] * 100 - Math.round(values[field] * 100)) < 0.00002, 'LAYOUT');
  });
  return { cells: cells, values: values };
}

function metadata_(id, key) {
  var result = Sheets.Spreadsheets.DeveloperMetadata.search({
    dataFilters: [{ developerMetadataLookup: { metadataKey: key, locationType: 'SPREADSHEET' } }]
  }, id);
  return (result.matchedDeveloperMetadata || []).map(function (entry) { return entry.developerMetadata; });
}

function columnName_(column) {
  var out = '';
  while (column) {
    var x = (column - 1) % 26;
    out = String.fromCharCode(65 + x) + out;
    column = Math.floor((column - 1) / 26);
  }
  return out;
}

function cellContents_(entry) {
  if (!entry) return ['', ''];
  var entered = entry.userEnteredValue || {};
  var effective = entry.effectiveValue || entered;
  var format = entry.effectiveFormat && entry.effectiveFormat.numberFormat;
  var unsupportedMoney = !!format && ['DATE', 'TIME', 'DATE_TIME', 'PERCENT'].indexOf(format.type) !== -1;
  var value = '';
  if (effective.errorValue) value = '#SHEET_ERROR';
  else if ('stringValue' in effective) value = effective.stringValue;
  else if ('numberValue' in effective) {
    value = unsupportedMoney ? '#UNSUPPORTED_MONEY_FORMAT' : effective.numberValue;
  }
  else if ('boolValue' in effective) value = effective.boolValue;
  // A populated cell without its own entered value may belong to an array formula.
  return [value, entered.formulaValue || (!entry.userEnteredValue && value !== '' ? '#SPILL' : ''),
    entry.formattedValue || String(value), unsupportedMoney];
}

function snapshotSheet_(sheet) {
  var rows = [];
  var endRow = 0, endColumn = 0;
  (sheet.data || []).forEach(function (part) {
    (part.rowData || []).forEach(function (row, y) {
      var rowIndex = (part.startRow || 0) + y;
      (row.values || []).forEach(function (cell, x) {
        var colIndex = (part.startColumn || 0) + x;
        var contents = cellContents_(cell);
        var populated = contents[0] !== '' || contents[1];
        // Preserve incompatible formats without extending the data range for empty cells.
        if (populated || contents[3]) {
          if (!rows[rowIndex]) rows[rowIndex] = [];
          rows[rowIndex][colIndex] = contents;
        }
        if (populated) {
          endRow = Math.max(endRow, rowIndex + 1);
          endColumn = Math.max(endColumn, colIndex + 1);
        }
      });
    });
  });

  function range(row, col, height, width) {
    if (typeof row === 'string') {
      require_(row === 'A3:A5', 'LAYOUT');
      row = 3;
      col = 1;
      height = 3;
    }
    height = height || 1;
    width = width || 1;
    require_(row > 0 && col > 0 && height > 0 && width > 0, 'LAYOUT');
    function content(y, x) { return (rows[row - 1 + y] || [])[col - 1 + x] || ['', '']; }
    function matrix(field) {
      return Array.from({ length: height }, function (_, y) {
        return Array.from({ length: width }, function (_, x) { return content(y, x)[field]; });
      });
    }
    return {
      getRow: function () { return row; }, getColumn: function () { return col; },
      getNumRows: function () { return height; }, getNumColumns: function () { return width; },
      getA1Notation: function () { return columnName_(col) + row; },
      getSheet: function () { return api; },
      getDisplayValue: function () { return content(0, 0)[2] || ''; },
      supportsMoney: function () { return !content(0, 0)[3]; },
      getValue: function () { return content(0, 0)[0]; },
      getValues: function () { return matrix(0); },
      getFormula: function () { return content(0, 0)[1]; },
      getFormulas: function () { return matrix(1); },
      getDisplayValues: function () { return matrix(2); }
    };
  }

  var api = {
    getSheetId: function () { return sheet.properties.sheetId; },
    getName: function () { return sheet.properties.title; },
    getLastRow: function () { return endRow; },
    getRange: range,
    getDataRange: function () { return range(1, 1, endRow, endColumn); }
  };
  return api;
}

function readWorkbookGrid_(id) {
  // Use the explicit workbook for discovery. Read the data and revision marker
  // in one Sheets API response to avoid reusing SpreadsheetApp read caches.
  var book = SpreadsheetApp.openById(id);
  var shared = book.getSheetByName('Shared Expenses');
  require_(shared, 'LAYOUT');
  var initialPeople = shared.getRange('A3:A5').getValues().map(function (row) { return normStr_(row[0] + "'s Budget"); });
  var titles = ['Shared Expenses'].concat(book.getSheets().map(function (sh) { return sh.getName(); }).filter(function (name) {
    return initialPeople.indexOf(normStr_(name)) !== -1;
  }));
  require_(titles.length === 4, 'LAYOUT');
  var response = Sheets.Spreadsheets.get(id, {
    ranges: titles.map(function (title) { return "'" + title.replace(/'/g, "''") + "'"; }),
    fields: 'properties(title),namedRanges(name,range),developerMetadata(metadataId,metadataKey,metadataValue),' +
      'sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,formattedValue,effectiveFormat(numberFormat(type)))))'
      + ')'
  });
  var sheets = (response.sheets || []).filter(function (entry) {
    return titles.indexOf(entry.properties.title) !== -1;
  }).map(snapshotSheet_);
  require_(sheets.length === 4, 'LAYOUT');

  return {
    revisions: (response.developerMetadata || []).filter(function (entry) { return entry.metadataKey === REVISION_KEY; }),
    ss: {
      getName: function () { return response.properties.title; },
      getSheetByName: function (name) { return sheets.find(function (sh) { return sh.getName() === name; }); },
      getSheets: function () { return sheets; },
      getRangeByName: function (name) {
        var item = (response.namedRanges || []).find(function (candidate) { return candidate.name === name; });
        if (!item || !item.range) return null;
        var r = item.range, row = r.startRowIndex || 0, col = r.startColumnIndex || 0;
        var sh = sheets.find(function (candidate) { return candidate.getSheetId() === r.sheetId; });
        if (!sh || r.endRowIndex !== row + 1 || r.endColumnIndex !== col + 1) return null;
        return sh.getRange(row + 1, col + 1);
      }
    }
  };
}

function loadWorkbook_(id) {
  var workbook = readWorkbookGrid_(id);
  var ss = workbook.ss;
  var ctx = discoverContext_(ss);
  var inputs = sharedInputs_(ss, ctx);
  var revisions = workbook.revisions;
  require_(revisions.length <= 1, 'CONFIGURATION');
  var marker = revisions[0];
  validateBudgetFormulas_(ctx);
  var snapshot = [ctx.sharedSheet].concat(ctx.people.map(function (p) { return p.sheet; })).map(function (sh) {
    var range = sh.getDataRange();
    return [sh.getSheetId(), sh.getName(), range.getValues(), range.getFormulas(), range.getDisplayValues()];
  });
  return { ss: ss, ctx: ctx, inputs: inputs, marker: marker,
    revision: digest_([id, marker && marker.metadataValue, inputs.cells, snapshot]) };
}

function budgetSnapshot_(book) {
  var ctx = book.ctx;
  var data = {
    title: book.ss.getName(),
    updatedAt: new Date().toISOString(),
    revision: book.revision,
    sharedBills: book.inputs.values,
    monthlyFirst: ctx.monthlyFirst,
    people: ctx.people.map(readPerson_)
  };
  data.people.forEach(function (person) {
    var categoryKeys = Object.create(null);
    person.categories.forEach(function (name) {
      var key = name.toLowerCase();
      require_(!categoryKeys[key] && !/[*?~]/.test(name), 'LAYOUT');
      categoryKeys[key] = name;
    });
    if (ctx.monthlyFirst) {
      var requiredLinks = ['mortgage', 'taxes', 'utilities'];
      if (person.layout === 'compact') requiredLinks.push('homeInsuranceHalf');
      requiredLinks.forEach(function (target) {
        require_(person.expenses.filter(function (e) { return e.linkedTarget === target; }).length === 1, 'LAYOUT');
      });
    }
    person.expenses.forEach(function (item) {
      if (ctx.monthlyFirst) {
        var payee = monthlyPayee_(item.name, data.people, person.index, 'AMBIGUOUS_PAYEE');
        if (item.linkedTarget === 'homeInsuranceHalf') require_(payee === 0, 'LAYOUT');
      }
      if (person.layout !== 'compact') {
        require_(typeof item.category === 'string' && categoryKeys[item.category.toLowerCase()], 'LAYOUT');
        item.category = categoryKeys[item.category.toLowerCase()];
      }
      if (item.linkedTarget === 'insurance') {
        require_(normStr_(item.name) === 'total insurance', 'LAYOUT');
      } else if (item.linkedTarget !== 'monthlySubscriptions') {
        try { settleLabel_(item.name, data.people, person.index); } catch (_) { fail_('LAYOUT'); }
      }
    });
  });
  return { ok: true, version: API_VERSION, fetchedAt: data.updatedAt, data: data };
}

function snapshotResponse_(id) {
  return budgetSnapshot_(loadWorkbook_(id));
}

function transactionSlot_(value) {
  return (parseInt(digest_(value).slice(0, 8), 16) % 1073741822) + 1;
}

function receiptId_(requestId) {
  return transactionSlot_(requestId) * 2 + 1;
}


function committed_(id, requestId, count) {
  try {
    var result = snapshotResponse_(id);
    result.requestId = requestId;
    result.applied = count;
    return result;
  } catch (_) {
    return { ok: true, version: API_VERSION, requestId: requestId, applied: count, refreshRequired: true };
  }
}

function reconcile_(id, requestId) {
  require_(typeof requestId === 'string' && /^\d{13}-[0-9a-f-]{36}$/.test(requestId), 'INVALID_REQUEST');
  var now = Date.now();
  var receipts = metadata_(id, RECEIPTS);
  for (var i = 0; i < receipts.length; i++) {
    var receipt = JSON.parse(receipts[i].metadataValue);
    if (receipt.id === requestId) {
      if (receipt.cancelled) fail_('SAVE_CANCELLED');
      return committed_(id, requestId, receipt.count);
    }
  }
  require_(Number(requestId.slice(0, 13)) >= now - REQUEST_LIFETIME, 'REQUEST_EXPIRED');
  // Resolve an absent receipt by fencing the old ID. An in-flight batch can only win
  // if it creates the same unique metadata ID first. In that case query again.
  try {
    Sheets.Spreadsheets.batchUpdate({ requests: [{ createDeveloperMetadata: { developerMetadata: {
      metadataId: receiptId_(requestId), metadataKey: RECEIPTS, visibility: 'PROJECT',
      location: { spreadsheet: true },
      metadataValue: JSON.stringify({ id: requestId, cancelled: true, at: now })
    } } }] }, id);
  } catch (_) {
    fail_('OUTCOME_UNKNOWN');
  }
  fail_('SAVE_CANCELLED');
}

function mutate_(id, body) {
  var requestId = body.requestId;
  var now = Date.now();
  require_(typeof requestId === 'string' && /^\d{13}-[0-9a-f-]{36}$/.test(requestId), 'INVALID_REQUEST');
  var requestedAt = Number(requestId.slice(0, 13));
  require_(requestedAt <= now + 60000, 'INVALID_REQUEST');
  require_(typeof body.baseRevision === 'string' && /^[a-f0-9]{64}$/.test(body.baseRevision) &&
    Array.isArray(body.ops) && body.ops.length > 0 && body.ops.length <= 150, 'INVALID_REQUEST');
  var fingerprint = digest_([body.baseRevision, body.ops]);
  var metadataId = receiptId_(requestId);
  var receipts = metadata_(id, RECEIPTS);
  var cleanup = [];
  for (var i = 0; i < receipts.length; i++) {
    var entry = receipts[i];
    var receipt;
    try { receipt = JSON.parse(entry.metadataValue); } catch (_) { fail_('CONFIGURATION'); }
    if (receipt.id === requestId) {
      require_(!receipt.cancelled, 'SAVE_CANCELLED');
      require_(receipt.fingerprint === fingerprint && receipt.count === body.ops.length, 'ID_REUSED');
      return committed_(id, requestId, receipt.count);
    }
    if (receipt.at < now - 2 * REQUEST_LIFETIME && cleanup.length < 100) {
      cleanup.push({ deleteDeveloperMetadata: { dataFilter: { developerMetadataLookup: { metadataId: entry.metadataId } } } });
    } else {
      require_(entry.metadataId !== metadataId, 'ID_REUSED');
    }
  }
  require_(requestedAt >= now - REQUEST_LIFETIME, 'REQUEST_EXPIRED');
  var book = loadWorkbook_(id);
  require_(book.revision === body.baseRevision, 'CONFLICT');
  budgetSnapshot_(book);
  var requests = planMutations_(book, body.ops).concat(cleanup);
  var generation = book.marker ? book.marker.metadataValue : 'initial';
  var claimId = transactionSlot_(generation) * 2;
  metadata_(id, REVISION_CLAIMS).forEach(function (entry) {
    var claim = JSON.parse(entry.metadataValue);
    if (claim.at < now - 2 * REQUEST_LIFETIME && requests.length < 200) {
      requests.push({ deleteDeveloperMetadata: { dataFilter: { developerMetadataLookup: { metadataId: entry.metadataId } } } });
    } else {
      require_(entry.metadataId !== claimId, 'CONFLICT');
    }
  });
  // A timed-out Sheets call can outlive the script lock. Competing batches within
  // the same committed generation cannot both create this unique metadata entry.
  requests.push({ createDeveloperMetadata: { developerMetadata: {
    metadataId: claimId, metadataKey: REVISION_CLAIMS, visibility: 'PROJECT', location: { spreadsheet: true },
    metadataValue: JSON.stringify({ at: now })
  } } });
  if (book.marker) {
    requests.push({ updateDeveloperMetadata: {
      dataFilters: [{ developerMetadataLookup: { metadataId: book.marker.metadataId } }],
      developerMetadata: { metadataValue: requestId }, fields: 'metadataValue'
    } });
  } else {
    requests.push({ createDeveloperMetadata: { developerMetadata: {
      metadataId: 2147483647, metadataKey: REVISION_KEY, metadataValue: requestId,
      visibility: 'PROJECT', location: { spreadsheet: true }
    } } });
  }
  requests.push({ createDeveloperMetadata: { developerMetadata: {
    metadataId: metadataId, metadataKey: RECEIPTS, visibility: 'PROJECT', location: { spreadsheet: true },
    metadataValue: JSON.stringify({ id: requestId, fingerprint: fingerprint, count: body.ops.length, at: now })
  } } });
  // The lock serializes this script. Recheck just before submitting for edits made through Sheets.
  require_(loadWorkbook_(id).revision === book.revision, 'CONFLICT');
  try {
    Sheets.Spreadsheets.batchUpdate({ requests: requests }, id);
  } catch (_) {
    fail_('OUTCOME_UNKNOWN');
  }
  return committed_(id, requestId, body.ops.length);
}

function readSlot_(sheet, row, columns) {
  return columns.map(function (col) {
    var cell = sheet.getRange(row, col);
    return { value: cell.getValue(), formula: cell.getFormula() };
  });
}

function blankSlot_(cells) {
  return cells.every(function (cell) { return cell.value === '' && !cell.formula; });
}

function availableSlot_(sheet, row, columns) {
  // Category slots have only a label. All other add operations write the amount second.
  return blankSlot_(readSlot_(sheet, row, columns)) &&
    (columns.length === 1 || sheet.getRange(row, columns[1]).supportsMoney());
}

function rowIn_(row, start, end) {
  return Number.isInteger(row) && row >= start && row <= end;
}

// The two monthly SUMIFs independently search the entire label, including the pay tag.
function monthlyPayee_(name, people, index, errorCode) {
  var lower = name.toLowerCase();
  var matches = people.filter(function (person) {
    return person.index !== index && lower.indexOf(person.name.toLowerCase()) !== -1;
  });
  require_(matches.length <= 1, errorCode);
  return matches.length ? matches[0].index : null;
}

function settleLabel_(name, people, index) {
  var label = plainText_(name, false);
  if (!/\(pay\b/i.test(label)) return label;
  var tagged = label.match(/^(.+) \(Pay ([^()]+)\)$/i);
  require_(tagged && !/\(pay\b/i.test(tagged[1]) && people.some(function (person) {
    return person.index !== index && person.name.toLowerCase() === tagged[2].toLowerCase();
  }), 'INVALID_LABEL');
  return label;
}

function planMutations_(book, ops) {
  var ctx = book.ctx;
  var requests = [];
  var changedCells = Object.create(null);
  var targetedSlots = Object.create(null);
  var knownCats = ctx.people.map(function () { return Object.create(null); });

  function key(sh, row, col) {
    return [sh.getSheetId(), row, col].join(':');
  }

  function cell(sh, row, col, value, formula) {
    var address = key(sh, row, col);
    require_(!changedCells[address], 'INVALID_REQUEST');
    changedCells[address] = true;
    var next = {};
    if (formula) next.userEnteredValue = { formulaValue: formula };
    else if (typeof value === 'number') next.userEnteredValue = { numberValue: value };
    else if (typeof value === 'string') next.userEnteredValue = { stringValue: value };
    requests.push({ updateCells: {
      start: { sheetId: sh.getSheetId(), rowIndex: row - 1, columnIndex: col - 1 },
      rows: [{ values: [next] }], fields: 'userEnteredValue'
    } });
  }

  function target(sh, start, end, columns, adding, row) {
    if (adding) {
      for (row = start; row <= end; row++) {
        if (!targetedSlots[key(sh, row, columns[0])] && availableSlot_(sh, row, columns)) break;
      }
      require_(row <= end, 'NO_SPACE');
    }
    require_(rowIn_(row, start, end), 'INVALID_TARGET');
    var address = key(sh, row, columns[0]);
    require_(!targetedSlots[address], 'INVALID_TARGET');
    targetedSlots[address] = true;
    if (!adding) {
      var label = readSlot_(sh, row, [columns[0]])[0];
      require_(typeof label.value === 'string' && label.value.trim() && !label.formula, 'INVALID_TARGET');
    }
    return row;
  }

  // A new label cannot shadow a heading that discovery needs on the next read.
  function checkLabel(p, col, name) {
    if (!ctx.monthlyFirst) return name;
    var reserved = col === 1 ? ['yearly bills (monthly eq.)', 'yearly subscriptions (monthly eq.)'] :
      ['left over', 'combined left over', 'add to savings account', 'total transfers', 'income minus expenses',
        'monthly spending allowance', 'left over after allowance', 'left over after spending money',
        'left over (send to ' + normStr_(ctx.people[0].name) + ')'];
    if (col !== 1) ctx.people.forEach(function (other) {
      reserved.push(normStr_(p.name + ' owed to ' + other.name));
    });
    require_(reserved.indexOf(normStr_(name)) < 0, 'INVALID_LABEL');
    return name;
  }

  function setLiteralAmount(sh, row, col, amount) {
    require_(!sh.getRange(row, col).getFormula(), 'PROTECTED_FORMULA');
    cell(sh, row, col, money_(amount));
  }

  function category(p, value) {
    var label = plainText_(value, true);
    require_(!/[*?~]/.test(label), 'INVALID_LABEL');
    var normalized = label.toLowerCase();
    if (knownCats[p.index][normalized]) return knownCats[p.index][normalized];
    var sh = p.sheet, a = p.anchors;
    for (var row = a.catStart; row <= a.catEnd; row++) {
      var c = readSlot_(sh, row, [1])[0];
      require_(!c.formula, 'LAYOUT');
      if (String(c.value).toLowerCase() === normalized) {
        knownCats[p.index][normalized] = c.value;
        return c.value;
      }
    }
    var slot = target(sh, a.catStart, a.catEnd, [1], true);
    // These cells must be prepared to calculate the category when its label is populated.
    require_(sh.getRange(slot, 2).getFormula(), 'LAYOUT');
    cell(sh, slot, 1, label);
    knownCats[p.index][normalized] = label;
    return label;
  }

  ops.forEach(function (op) {
    var prior = requests.length;
    require_(op && typeof op.type === 'string', 'INVALID_REQUEST');
    if (op.type === 'updateSharedBill') {
      require_(SHARED_FIELDS.indexOf(op.field) !== -1, 'INVALID_TARGET');
      var location = book.inputs.cells[op.field];
      require_(op.value >= 0, 'INVALID_AMOUNT');
      setLiteralAmount(ctx.sharedSheet, location[0], location[1], op.value);
      return;
    }
    require_(Number.isInteger(op.personIndex) && ctx.people[op.personIndex], 'INVALID_TARGET');
    var p = ctx.people[op.personIndex], sh = p.sheet, a = p.anchors;
    var detailed = p.layout === 'detailed', compact = p.layout === 'compact';
    var row, nameCol, amountCol, cols;
    if (op.type === 'updateIncome' && !compact) {
      nameCol = detailed ? (a.monthlyFirst ? 8 : 7) : 6;
      row = target(sh, a.incStart, a.incEnd, [nameCol], false, op.row);
      if (op.name !== undefined) cell(sh, row, nameCol, checkLabel(p, nameCol, plainText_(op.name, false)));
      if (op.amount !== undefined) setLiteralAmount(sh, row, nameCol + 1, op.amount);
    } else if (op.type === 'updateAllowance' && !compact && a.allowanceRow > 0) {
      require_(op.amount >= 0, 'INVALID_AMOUNT');
      setLiteralAmount(sh, a.allowanceRow, detailed ? (a.monthlyFirst ? 9 : 8) : 7, op.amount);
    } else if (['updateExpense', 'addExpense', 'deleteExpense'].indexOf(op.type) >= 0) {
      var add = op.type === 'addExpense', remove = op.type === 'deleteExpense';
      require_((detailed || op.account == null) && (!compact || op.category == null), 'INVALID_TARGET');
      nameCol = detailed && !a.monthlyFirst ? 2 : 1;
      amountCol = nameCol + 1;
      cols = detailed ? (a.monthlyFirst ? [1, 2, 3, 5, 6] : [2, 3, 4, 6]) : compact ? [1, 2] : [1, 2, 3];
      row = target(sh, a.mStart, a.mEnd, cols, add, op.row);
      var f = sh.getRange(row, amountCol).getFormula();
      var linked = detectLinkedTarget_(f, a, p.index, row);
      require_(!linked.linked, 'PROTECTED_FORMULA');
      if (remove) {
        require_(!linked.amountReadOnly, 'PROTECTED_FORMULA');
        require_(readSlot_(sh, row, cols).every(function (c, index) { return index === 1 || !c.formula; }), 'PROTECTED_FORMULA');
        cols.forEach(function (col) { cell(sh, row, col); });
        return;
      }
      if (add || op.name !== undefined) {
        var expenseName = checkLabel(p, nameCol, settleLabel_(op.name, ctx.people, p.index));
        if (ctx.monthlyFirst) monthlyPayee_(expenseName, ctx.people, p.index, 'INVALID_LABEL');
        cell(sh, row, nameCol, expenseName);
      }
      if (add || op.amount !== undefined || op.weeklyAmount !== undefined) {
        require_(!linked.amountReadOnly, 'PROTECTED_FORMULA');
        if (op.weeklyAmount != null) {
          var weekly = money_(op.weeklyAmount);
          var monthly = weekly * 52 / 12;
          require_(Math.abs(monthly) <= 1000000000 && (op.amount === undefined ||
            typeof op.amount === 'number' && Math.abs(op.amount - monthly) < 0.0001), 'INVALID_AMOUNT');
          cell(sh, row, amountCol, null, '=' + weekly + '*52/12');
        } else {
          cell(sh, row, amountCol, money_(op.amount));
        }
      }
      if (!compact && (add || op.category !== undefined)) {
        require_(!sh.getRange(row, amountCol + 1).getFormula(), 'PROTECTED_FORMULA');
        cell(sh, row, amountCol + 1, category(p, op.category));
      }
      if (detailed && (add || op.account !== undefined)) {
        require_(validAccount_(op.account, a.monthlyFirst), 'INVALID_TARGET');
        require_(!sh.getRange(row, nameCol + 4).getFormula(), 'PROTECTED_FORMULA');
        cell(sh, row, nameCol + 4, op.account);
      }
    } else if (detailed && ['updateSubItem', 'addSubItem', 'deleteSubItem'].indexOf(op.type) >= 0) {
      var ranges = {
        yearlySubscriptions: [a.ysStart || a.ysHeader + 1, a.ysEnd],
        yearlyBills: [a.ybStart || a.ybHeader + 1, a.ybEnd],
        insurance: [a.insStart, a.insEnd]
      };
      var isAdd = op.type === 'addSubItem';
      if (a.monthlyFirst) ranges.monthlySubscriptions = [a.subStart, isAdd ? a.transferEnd : a.subEnd];
      var subscription = op.section === 'monthlySubscriptions';
      require_(Object.prototype.hasOwnProperty.call(ranges, op.section) && (subscription || op.account === undefined), 'INVALID_TARGET');
      var range = ranges[op.section];
      nameCol = a.monthlyFirst ? 1 : 2;
      amountCol = nameCol + 1;
      cols = subItemCols_(a, op.section);
      row = target(sh, range[0], range[1], cols, isAdd, op.row);
      if (op.type === 'deleteSubItem') {
        require_(readSlot_(sh, row, cols).every(function (c) { return !c.formula; }), 'PROTECTED_FORMULA');
        cols.forEach(function (col) { cell(sh, row, col); });
      } else {
        if (isAdd || op.name !== undefined) cell(sh, row, nameCol, checkLabel(p, nameCol, plainText_(op.name, false)));
        if (isAdd || op.amount !== undefined) setLiteralAmount(sh, row, amountCol, op.amount);
        if (subscription && (isAdd || op.account !== undefined)) {
          require_(validAccount_(op.account, true), 'INVALID_TARGET');
          require_(!sh.getRange(row, 3).getFormula(), 'PROTECTED_FORMULA');
          cell(sh, row, 3, op.account);
        }
      }
    } else {
      fail_('INVALID_TARGET');
    }
    require_(requests.length > prior, 'INVALID_REQUEST');
  });

  require_(requests.length > 0, 'INVALID_REQUEST');
  return requests;
}

function validateBudgetFormulas_(ctx) {
  function verify(sh, row, col, expected, allowBlank) {
    require_(row > 0, 'LAYOUT');
    var range = sh.getRange(row, col);
    require_(canonicalFormula_(range.getFormula()) === canonicalFormula_(expected), 'LAYOUT');
    var value = range.getValue();
    require_(Number.isFinite(value) || (allowBlank && value === ''), 'LAYOUT');
  }
  function sumRange(c, start, end) {
    return '=SUM(' + c + start + ':' + c + end + ')';
  }
  if (ctx.monthlyFirst) return validateMonthlyFormulas_(ctx, verify, sumRange);
  var shared = ctx.sharedSheet;
  var mortgage = 'ROUNDUP(ROUND(SUM(SBC_firstLoan,SBC_secondLoan,SBC_extraMortgage),2),0)';
  verify(shared, 3, 2, '=INT((' + mortgage + '*100-ROUND(B5*100,0))/2)/100');
  verify(shared, 4, 2, '=' + mortgage + '-B3-B5');
  verify(shared, 5, 2, '=ROUND(SBC_p3MortgageBase+SBC_extraMortgage/3,2)');
  verify(shared, 3, 3, '=INT(ROUND(SBC_propertyTaxesMonthly*100,0)/3)/100');
  verify(shared, 4, 3, '=C3');
  verify(shared, 5, 3, '=SBC_propertyTaxesMonthly-C3-C4');
  verify(shared, 3, 4, '=ROUND(SUM(SBC_trashWater,SBC_smud,SBC_pge)/3,0)');
  verify(shared, 4, 4, '=D3');
  verify(shared, 5, 4, '=ROUND(SBC_trashWater/3,0)+SBC_p3Smud+SBC_p3Pge');

  function verifyOwed(p, row, col, otherIndex, suffix) {
    require_(row > 0 && p.sheet.getRange(row, col - 1).getValue() === ctx.people[otherIndex].name, 'LAYOUT');
    var nameCol = p.layout === 'detailed' ? 'B' : 'A';
    var amountCol = p.layout === 'detailed' ? 'C' : 'B';
    var label = String.fromCharCode(64 + col - 1) + row;
    // Match a literal payee label at the end of the entry, including punctuation.
    var escaped = 'SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(' + label + ',"~","~~"),"*","~*"),"?","~?")';
    var first = p.anchors.mStart, last = p.anchors.mEnd;
    verify(p.sheet, row, col, '=SUMIF(' + nameCol + first + ':' + nameCol + last +
      ',"* (Pay "&' + escaped + '&")",' + amountCol + first + ':' + amountCol + last + ')' + suffix);
  }
  ctx.people.forEach(function (p) {
    var a = p.anchors, sh = p.sheet;
    var detailed = p.layout === 'detailed';
    if (detailed) {
      verify(sh, a.ysTotal, 3, sumRange('C', a.ysHeader + 1, a.ysEnd));
      verify(sh, a.ybTotal, 3, sumRange('C', a.ybHeader + 1, a.ybEnd));
      verify(sh, a.ysMonthly, 3, '=C' + a.ysTotal + '/12');
      verify(sh, a.ybMonthly, 3, '=C' + a.ybTotal + '/12');
      verify(sh, a.mortAcctRow, 3, '=SUMIF(F' + a.mStart + ':F' + a.mEnd + ',"Mortgage",C' +
        a.mStart + ':C' + a.mEnd + ')-SBC_pge');
      verify(sh, a.taxAcctRow, 3, '=SUMIF(F' + a.mStart + ':F' + a.mEnd + ',"Tax",C' +
        a.mStart + ':C' + a.mEnd + ')+SBC_pge');
      verify(sh, a.totExpRow, 3, '=C' + a.mortAcctRow + '+C' + a.taxAcctRow);
      verify(sh, a.incTotal, 8, sumRange('H', a.incStart, a.incEnd));
      verify(sh, a.leftOverRow, 8, '=H' + a.incTotal + '-C' + a.totExpRow);
      if (a.allowanceRow > 0) {
        verify(sh, a.afterAllowanceRow, 8, '=H' + a.leftOverRow + '-H' + a.allowanceRow);
      }
    } else {
      verify(sh, a.totExpRow, 2, sumRange('B', a.mStart, a.mEnd));
      if (p.layout === 'allowance') {
        verify(sh, a.incTotal, 7, sumRange('G', a.incStart, a.incEnd));
        verify(sh, a.leftOverRow, 7, '=G' + a.incTotal + '-B' + a.totExpRow);
        verify(sh, a.afterAllowanceRow, 7, '=G' + a.leftOverRow + '-G' + a.allowanceRow);
      }
    }
    if (detailed) {
      verifyOwed(p, a.owedToP2Row, 8, 1, '');
      verifyOwed(p, a.owedToP3Row, 8, 2, '+C' + a.insTotalMonthlyRow);
    } else if (p.layout === 'allowance') {
      verifyOwed(p, a.owedToP1Row, 7, 0, '');
      verifyOwed(p, a.owedToP3Row, 7, 2, '');
    } else {
      verifyOwed(p, a.owedToP2Row, 5, 1, '');
      verifyOwed(p, a.owedToP1Row, 5, 0, '');
    }
    if (p.layout !== 'compact') {
      var catCol = detailed ? 'D' : 'C', amountCol = detailed ? 'C' : 'B';
      for (var row = a.catStart; row <= a.catEnd; row++) {
        verify(sh, row, 2, '=IF(A' + row + '="","",SUMIF(' + catCol + a.mStart + ':' + catCol + a.mEnd +
          ',A' + row + ',' + amountCol + a.mStart + ':' + amountCol + a.mEnd + '))', sh.getRange(row, 1).getValue() === '');
      }
    }
  });
}
