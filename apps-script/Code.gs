/** Shared Budget Canvas bridge. See APPS_SCRIPT_SETUP.md for the workbook contract. */
var API_VERSION = '2.0.0';
var SHARED_FIELDS = ['firstLoan', 'secondLoan', 'extraMortgage', 'propertyTaxesMonthly',
  'homeInsuranceAnnual', 'trashWater', 'smud', 'pge', 'p3Smud', 'p3Pge'];
var RECEIPTS = 'SBC_MUTATION_V2';
var REVISION_KEY = 'SBC_REVISION_V2';
var REVISION_CLAIMS = 'SBC_REVISION_CLAIM_V2';
var REQUEST_LIFETIME = 24 * 60 * 60 * 1000;
var RESERVED_LABELS = [
  'yearly subscriptions', 'yearly bills', 'insurance', 'monthly expenses',
  'add to mortgage account', 'add to tax account', 'total expenses', 'spending by category',
  'total', 'money in', 'total income', 'monthly spending allowance'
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
  var match = String(formula).trim().match(/^=\s*'Shared Expenses'!\$?([BCD])\$?([345])\s*$/i);
  if (match && Number(match[2]) === personIndex + 3) {
    return { linked: true, linkedTarget: { B: 'mortgage', C: 'taxes', D: 'utilities' }[match[1].toUpperCase()] };
  }
  if (anchors && row === anchors.insTotalMonthlyRow &&
      normalized === '=SUM(C' + anchors.insStart + ':C' + anchors.insEnd + ')') {
    return { linked: true, linkedTarget: 'insurance' };
  }
  return { linked: false, linkedTarget: null, amountReadOnly: parseWeeklyFormula_(formula) === null };
}

function canonicalFormula_(formula) {
  // Callers use this only for comparisons of known references and numeric formulas.
  return String(formula || '').split(/("(?:[^"]|"")*")/).map(function (part, index) {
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
  var people = names.map(function (name, index) {
    var key = normStr_(name);
    require_(!seen[key] && !/[()\x00-\x1f]/.test(name), 'LAYOUT');
    seen[key] = true;
    var title = normStr_(name + "'s Budget");
    var matches = ss.getSheets().filter(function (candidate) { return normStr_(candidate.getName()) === title; });
    require_(matches.length === 1, 'LAYOUT');
    var sheet = matches[0];
    var layout = detectLayout_(sheet);
    require_(layout === ['detailed', 'allowance', 'compact'][index], 'LAYOUT');
    var a = layout === 'detailed' ? scanDetailedAnchors_(sheet) :
      layout === 'allowance' ? scanAllowanceAnchors_(sheet) : scanCompactAnchors_(sheet);
    validateLayout_(sheet, layout, a);
    return { index: index, name: name, sheet: sheet, layout: layout, anchors: a };
  });
  return { sharedSheet: sharedSheet, people: people };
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
    leftOverRow: -1,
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

function readDetailedPerson_(p) {
  var sh = p.sheet;
  var a = p.anchors;
  var maxR = sh.getLastRow();
  var vals = sh.getRange(1, 1, maxR, 11).getValues();
  var forms = sh.getRange(1, 1, maxR, 11).getFormulas();

  var incomeItems = [];
  for (var r = a.incStart; r <= a.incEnd; r++) {
    var nm = slotLabel_(vals[r - 1][6], forms[r - 1][6], vals[r - 1][7], forms[r - 1][7]);
    if (!nm) continue;
    incomeItems.push({ id: 'inc-' + p.index + '-' + r, row: r, name: nm, amount: toNum_(vals[r - 1][7]), amountReadOnly: !!forms[r - 1][7] });
  }

  var yearlySubscriptions = [];
  for (var r2 = a.ysHeader + 1; r2 <= a.ysEnd; r2++) {
    var nm2 = slotLabel_(vals[r2 - 1][1], forms[r2 - 1][1], vals[r2 - 1][2], forms[r2 - 1][2]);
    if (!nm2) continue;
    yearlySubscriptions.push({ id: 'ys-' + p.index + '-' + r2, row: r2, name: nm2, amount: toNum_(vals[r2 - 1][2]), amountReadOnly: !!forms[r2 - 1][2] });
  }

  var yearlyBills = [];
  for (var r3 = a.ybHeader + 1; r3 <= a.ybEnd; r3++) {
    var nm3 = slotLabel_(vals[r3 - 1][1], forms[r3 - 1][1], vals[r3 - 1][2], forms[r3 - 1][2]);
    if (!nm3) continue;
    yearlyBills.push({ id: 'yb-' + p.index + '-' + r3, row: r3, name: nm3, amount: toNum_(vals[r3 - 1][2]), amountReadOnly: !!forms[r3 - 1][2] });
  }

  var insuranceItems = [];
  for (var r4 = a.insStart; r4 <= a.insEnd; r4++) {
    var nm4 = slotLabel_(vals[r4 - 1][1], forms[r4 - 1][1], vals[r4 - 1][2], forms[r4 - 1][2]);
    if (!nm4) continue;
    insuranceItems.push({ id: 'ins-' + p.index + '-' + r4, row: r4, name: nm4, amount: toNum_(vals[r4 - 1][2]), amountReadOnly: !!forms[r4 - 1][2] });
  }

  var expenses = [];
  for (var r5 = a.mStart; r5 <= a.mEnd; r5++) {
    var nm5 = slotLabel_(vals[r5 - 1][1], forms[r5 - 1][1], vals[r5 - 1][2], forms[r5 - 1][2]);
    if (!nm5) continue;
    require_(!forms[r5 - 1][3] && typeof vals[r5 - 1][3] === 'string' &&
      vals[r5 - 1][3] && vals[r5 - 1][3].trim() === vals[r5 - 1][3], 'LAYOUT');
    require_(!forms[r5 - 1][5], 'LAYOUT');
    var formula5 = forms[r5 - 1][2] || '';
    var linkInfo = detectLinkedTarget_(formula5, a, p.index, r5);
    var acctRaw = vals[r5 - 1][5];
    require_(acctRaw === 'Tax' || acctRaw === 'Mortgage', 'LAYOUT');
    var account = acctRaw;
    expenses.push({
      id: 'exp-' + p.index + '-' + r5,
      row: r5,
      name: nm5,
      amount: toNum_(vals[r5 - 1][2]),
      formula: formula5 || null,
      weeklyAmount: parseWeeklyFormula_(formula5),
      category: vals[r5 - 1][3],
      account: account,
      amountReadOnly: !!linkInfo.amountReadOnly,
      linked: linkInfo.linked,
      linkedTarget: linkInfo.linkedTarget
    });
  }

  var categories = [];
  if (a.catStart > 0 && a.catEnd >= a.catStart) {
    for (var rc = a.catStart; rc <= a.catEnd; rc++) {
      var catName = String(vals[rc - 1][0] || '').trim();
      if (catName) {
        require_(!forms[rc - 1][0] && catName === vals[rc - 1][0], 'LAYOUT');
        categories.push(catName);
      }
    }
  }

  return {
    index: p.index,
    name: p.name,
    layout: 'detailed',
    incomeItems: incomeItems,
    monthlySpendingAllowance: null,
    yearlySubscriptions: yearlySubscriptions,
    yearlyBills: yearlyBills,
    insuranceItems: insuranceItems,
    expenses: expenses,
    categories: categories
  };
}

function readAllowancePerson_(p) {
  var sh = p.sheet;
  var a = p.anchors;
  var maxR = sh.getLastRow();
  var vals = sh.getRange(1, 1, maxR, 10).getValues();
  var forms = sh.getRange(1, 1, maxR, 10).getFormulas();

  var incomeItems = [];
  for (var r = a.incStart; r <= a.incEnd; r++) {
    var nm = slotLabel_(vals[r - 1][5], forms[r - 1][5], vals[r - 1][6], forms[r - 1][6]);
    if (!nm) continue;
    incomeItems.push({ id: 'inc-' + p.index + '-' + r, row: r, name: nm, amount: toNum_(vals[r - 1][6]), amountReadOnly: !!forms[r - 1][6] });
  }

  var allowance = toNum_(vals[a.allowanceRow - 1][6]);
  require_(allowance >= 0 && !forms[a.allowanceRow - 1][6], 'LAYOUT');

  var expenses = [];
  for (var r2 = a.mStart; r2 <= a.mEnd; r2++) {
    var nm2 = slotLabel_(vals[r2 - 1][0], forms[r2 - 1][0], vals[r2 - 1][1], forms[r2 - 1][1]);
    if (!nm2) continue;
    require_(!forms[r2 - 1][2] && typeof vals[r2 - 1][2] === 'string' &&
      vals[r2 - 1][2] && vals[r2 - 1][2].trim() === vals[r2 - 1][2], 'LAYOUT');
    var formula2 = forms[r2 - 1][1] || '';
    var linkInfo = detectLinkedTarget_(formula2, null, p.index, r2);
    expenses.push({
      id: 'exp-' + p.index + '-' + r2,
      row: r2,
      name: nm2,
      amount: toNum_(vals[r2 - 1][1]),
      formula: formula2 || null,
      weeklyAmount: parseWeeklyFormula_(formula2),
      category: vals[r2 - 1][2],
      account: null,
      amountReadOnly: !!linkInfo.amountReadOnly,
      linked: linkInfo.linked,
      linkedTarget: linkInfo.linkedTarget
    });
  }

  var categories = [];
  if (a.catStart > 0 && a.catEnd >= a.catStart) {
    for (var rc = a.catStart; rc <= a.catEnd; rc++) {
      var catName = String(vals[rc - 1][0] || '').trim();
      if (catName) {
        require_(!forms[rc - 1][0] && catName === vals[rc - 1][0], 'LAYOUT');
        categories.push(catName);
      }
    }
  }

  return {
    index: p.index,
    name: p.name,
    layout: 'allowance',
    incomeItems: incomeItems,
    monthlySpendingAllowance: allowance,
    yearlySubscriptions: [],
    yearlyBills: [],
    insuranceItems: [],
    expenses: expenses,
    categories: categories
  };
}

function readCompactPerson_(p) {
  var sh = p.sheet;
  var a = p.anchors;
  var maxR = sh.getLastRow();
  var vals = sh.getRange(1, 1, maxR, 5).getValues();
  var forms = sh.getRange(1, 1, maxR, 5).getFormulas();

  var expenses = [];
  for (var r = a.mStart; r <= a.mEnd; r++) {
    var nm = slotLabel_(vals[r - 1][0], forms[r - 1][0], vals[r - 1][1], forms[r - 1][1]);
    if (!nm) continue;
    var formula = forms[r - 1][1] || '';
    var linkInfo = detectLinkedTarget_(formula, null, p.index, r);
    expenses.push({
      id: 'exp-' + p.index + '-' + r,
      row: r,
      name: nm,
      amount: toNum_(vals[r - 1][1]),
      formula: formula || null,
      weeklyAmount: parseWeeklyFormula_(formula),
      category: null,
      account: null,
      amountReadOnly: !!linkInfo.amountReadOnly,
      linked: linkInfo.linked,
      linkedTarget: linkInfo.linkedTarget
    });
  }

  return {
    index: p.index,
    name: p.name,
    layout: 'compact',
    incomeItems: [],
    monthlySpendingAllowance: null,
    yearlySubscriptions: [],
    yearlyBills: [],
    insuranceItems: [],
    expenses: expenses,
    categories: []
  };
}


function sharedInputs_(ss, ctx) {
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
  var value = '';
  if (effective.errorValue) value = '#SHEET_ERROR';
  else if ('stringValue' in effective) value = effective.stringValue;
  else if ('numberValue' in effective) {
    var format = entry.effectiveFormat && entry.effectiveFormat.numberFormat;
    value = format && ['DATE', 'TIME', 'DATE_TIME', 'PERCENT'].indexOf(format.type) !== -1 ?
      '#UNSUPPORTED_MONEY_FORMAT' : effective.numberValue;
  }
  else if ('boolValue' in effective) value = effective.boolValue;
  // A populated cell without its own entered value may belong to an array formula.
  return [value, entered.formulaValue || (!entry.userEnteredValue && value !== '' ? '#SPILL' : '')];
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
        if (contents[0] !== '' || contents[1]) {
          if (!rows[rowIndex]) rows[rowIndex] = [];
          rows[rowIndex][colIndex] = contents;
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
      getValue: function () { return content(0, 0)[0]; },
      getValues: function () { return matrix(0); },
      getFormula: function () { return content(0, 0)[1]; },
      getFormulas: function () { return matrix(1); }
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
      'sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,effectiveFormat(numberFormat(type)))))'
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
    return [sh.getSheetId(), sh.getName(), range.getValues(), range.getFormulas()];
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
    people: ctx.people.map(function (p) {
      if (p.layout === 'detailed') return readDetailedPerson_(p);
      if (p.layout === 'allowance') return readAllowancePerson_(p);
      return readCompactPerson_(p);
    })
  };
  data.people.forEach(function (person) {
    var categoryKeys = Object.create(null);
    person.categories.forEach(function (name) {
      var key = name.toLowerCase();
      require_(!categoryKeys[key] && !/[*?~]/.test(name), 'LAYOUT');
      categoryKeys[key] = name;
    });
    person.expenses.forEach(function (item) {
      if (person.layout !== 'compact') {
        require_(typeof item.category === 'string' && categoryKeys[item.category.toLowerCase()], 'LAYOUT');
        item.category = categoryKeys[item.category.toLowerCase()];
      }
      if (item.linkedTarget === 'insurance') {
        require_(normStr_(item.name) === 'total insurance', 'LAYOUT');
      } else {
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

function rowIn_(row, start, end) {
  return Number.isInteger(row) && row >= start && row <= end;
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
        if (!targetedSlots[key(sh, row, columns[0])] && blankSlot_(readSlot_(sh, row, columns))) break;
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
      nameCol = detailed ? 7 : 6;
      row = target(sh, a.incStart, a.incEnd, [nameCol], false, op.row);
      if (op.name !== undefined) cell(sh, row, nameCol, plainText_(op.name, false));
      if (op.amount !== undefined) setLiteralAmount(sh, row, nameCol + 1, op.amount);
    } else if (op.type === 'updateAllowance' && p.layout === 'allowance') {
      require_(op.amount >= 0, 'INVALID_AMOUNT');
      setLiteralAmount(sh, a.allowanceRow, 7, op.amount);
    } else if (['updateExpense', 'addExpense', 'deleteExpense'].indexOf(op.type) >= 0) {
      var add = op.type === 'addExpense', remove = op.type === 'deleteExpense';
      require_((detailed || op.account == null) && (!compact || op.category == null), 'INVALID_TARGET');
      nameCol = detailed ? 2 : 1;
      amountCol = nameCol + 1;
      cols = detailed ? [2, 3, 4, 6] : compact ? [1, 2] : [1, 2, 3];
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
      if (add || op.name !== undefined) cell(sh, row, nameCol, settleLabel_(op.name, ctx.people, p.index));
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
        require_(op.account === 'Tax' || op.account === 'Mortgage', 'INVALID_TARGET');
        require_(!sh.getRange(row, 6).getFormula(), 'PROTECTED_FORMULA');
        cell(sh, row, 6, op.account);
      }
    } else if (detailed && ['updateSubItem', 'addSubItem', 'deleteSubItem'].indexOf(op.type) >= 0) {
      var ranges = { yearlySubscriptions: [a.ysHeader + 1, a.ysEnd], yearlyBills: [a.ybHeader + 1, a.ybEnd], insurance: [a.insStart, a.insEnd] };
      require_(Object.prototype.hasOwnProperty.call(ranges, op.section), 'INVALID_TARGET');
      var range = ranges[op.section];
      var isAdd = op.type === 'addSubItem';
      row = target(sh, range[0], range[1], [2, 3], isAdd, op.row);
      if (op.type === 'deleteSubItem') {
        require_(!sh.getRange(row, 3).getFormula(), 'PROTECTED_FORMULA');
        cell(sh, row, 2);
        cell(sh, row, 3);
      } else {
        if (isAdd || op.name !== undefined) cell(sh, row, 2, plainText_(op.name, false));
        if (isAdd || op.amount !== undefined) setLiteralAmount(sh, row, 3, op.amount);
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
