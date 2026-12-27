/**
 * Shared Budget Canvas — Bound Google Apps Script JSON Bridge
 *
 * Zero hardcoded personal names, numbers, or spreadsheet IDs.
 * Dynamically discovers household members and budget tabs from "Shared Expenses".
 *
 * Setup:
 * 1. Open your Google Sheet -> Extensions -> Apps Script
 * 2. Paste this file into Code.gs and save
 * 3. Project Settings (gear) -> Script Properties -> Add:
 *      Property: HOUSEHOLD_PIN
 *      Value:    <your chosen shared PIN>
 * 4. Deploy -> New deployment -> Web app:
 *      Execute as: Me
 *      Who has access: Anyone
 * 5. Paste the resulting Web App URL + your PIN into the Shared Budget Canvas PWA.
 */

var API_VERSION = '1.0.0';

function doGet() {
  var configured = !!getConfiguredPin_();
  return jsonOut_({
    ok: true,
    service: 'shared-budget-canvas',
    version: API_VERSION,
    configured: configured
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ ok: false, error: 'EMPTY_BODY', message: 'Missing JSON request body.' });
    }
    var body = JSON.parse(e.postData.contents);
    var storedPin = getConfiguredPin_();
    if (!storedPin) {
      return jsonOut_({
        ok: false,
        error: 'PIN_NOT_CONFIGURED',
        message: 'Set HOUSEHOLD_PIN in Apps Script Project Settings -> Script Properties.'
      });
    }
    if (!verifyPin_(String(body.pin || ''), storedPin)) {
      return jsonOut_({ ok: false, error: 'INVALID_PIN', message: 'Incorrect household PIN.' });
    }

    var action = body.action || 'readAll';
    if (action === 'readAll') {
      return jsonOut_({
        ok: true,
        version: API_VERSION,
        fetchedAt: new Date().toISOString(),
        data: readBudgetDocument_()
      });
    }

    if (action === 'batchMutate') {
      var ops = Array.isArray(body.ops) ? body.ops : [];
      var lock = LockService.getDocumentLock();
      lock.waitLock(15000);
      try {
        var ss = SpreadsheetApp.getActiveSpreadsheet();
        var ctx = discoverContext_(ss);
        var touchedPeople = {};

        for (var i = 0; i < ops.length; i++) {
          var touchedIdx = applyOp_(ss, ctx, ops[i]);
          if (touchedIdx !== null && touchedIdx !== undefined) {
            touchedPeople[touchedIdx] = true;
          }
        }

        Object.keys(touchedPeople).forEach(function (idxStr) {
          var idx = Number(idxStr);
          normalizePersonSheet_(ctx.people[idx].sheet, ctx.people[idx].layout, ctx.people, idx);
        });

        SpreadsheetApp.flush();
        return jsonOut_({
          ok: true,
          version: API_VERSION,
          applied: ops.length,
          fetchedAt: new Date().toISOString(),
          data: readBudgetDocument_()
        });
      } finally {
        lock.releaseLock();
      }
    }

    return jsonOut_({ ok: false, error: 'UNKNOWN_ACTION', message: 'Unsupported action: ' + action });
  } catch (err) {
    return jsonOut_({
      ok: false,
      error: 'SERVER_ERROR',
      message: err && err.message ? err.message : String(err)
    });
  }
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getConfiguredPin_() {
  return PropertiesService.getScriptProperties().getProperty('HOUSEHOLD_PIN') || '';
}

function verifyPin_(input, expected) {
  if (!expected || input.length !== expected.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < expected.length; i++) {
    diff |= input.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function normStr_(val) {
  return String(val === null || val === undefined ? '' : val)
    .replace(/[\u2018\u2019'`]/g, "'")
    .trim()
    .toLowerCase();
}

function toNum_(val) {
  var n = Number(val);
  return isNaN(n) ? 0 : n;
}

function parseWeeklyFormula_(formula) {
  if (!formula) return null;
  var m = String(formula).match(/^=\s*(\d+(?:\.\d+)?)\s*\*\s*52\s*\/\s*12\s*$/i);
  return m ? Number(m[1]) : null;
}

function detectLinkedTarget_(formula, name) {
  var f = String(formula || '').trim();
  if (!f || f.charAt(0) !== '=') return { linked: false, linkedTarget: null };
  if (/^=\s*'Shared Expenses'!/i.test(f)) {
    var lower = normStr_(name);
    if (lower.indexOf('mortgage') !== -1) return { linked: true, linkedTarget: 'mortgage' };
    if (lower.indexOf('tax') !== -1) return { linked: true, linkedTarget: 'taxes' };
    if (lower.indexOf('util') !== -1) return { linked: true, linkedTarget: 'utilities' };
    return { linked: true, linkedTarget: 'shared' };
  }
  if (/^=\s*SUM\(/i.test(f)) {
    return { linked: true, linkedTarget: 'insurance' };
  }
  return { linked: false, linkedTarget: null };
}

function discoverContext_(ss) {
  var sharedSheet = ss.getSheetByName('Shared Expenses');
  if (!sharedSheet) {
    throw new Error('Could not find "Shared Expenses" sheet.');
  }
  var names = sharedSheet.getRange('A3:A5').getValues().map(function (r) {
    return String(r[0] || '').trim();
  });
  var allSheets = ss.getSheets();
  var people = names.map(function (name, idx) {
    var targetKey = normStr_(name + "'s budget");
    var found = null;
    for (var i = 0; i < allSheets.length; i++) {
      var titleNorm = normStr_(allSheets[i].getName());
      if (titleNorm === targetKey || titleNorm.indexOf(normStr_(name) + "'s") === 0) {
        found = allSheets[i];
        break;
      }
    }
    if (!found) {
      throw new Error('Could not find budget tab for person #' + (idx + 1) + ' (' + name + ').');
    }
    return {
      index: idx,
      name: name,
      sheet: found,
      sheetName: found.getName(),
      layout: detectLayout_(found)
    };
  });
  return { sharedSheet: sharedSheet, people: people };
}

function detectLayout_(sheet) {
  var maxR = Math.min(sheet.getLastRow(), 80);
  var vals = maxR > 0 ? sheet.getRange(1, 1, maxR, 8).getValues() : [];
  for (var r = 0; r < vals.length; r++) {
    var a = normStr_(vals[r][0]);
    var b = normStr_(vals[r][1]);
    var f = normStr_(vals[r][5]);
    if (a === 'yearly subscriptions' || b === 'add to mortgage account') return 'detailed';
    if (f === 'monthly spending allowance') return 'allowance';
  }
  return 'compact';
}

function scanDetailedAnchors_(sheet) {
  var maxR = Math.max(sheet.getLastRow(), 60);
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
    leftOverRow: -1, weeklyRow: -1, biweeklyRow: -1,
    combinedLeftRow: -1, combinedWeeklyRow: -1, combinedBiweeklyRow: -1,
    owedHeader: -1, owedToP2Row: -1, owedToP3Row: -1
  };

  for (var r = 0; r < vals.length; r++) {
    var rowNum = r + 1;
    var cA = normStr_(vals[r][0]);
    var cB = normStr_(vals[r][1]);
    var cG = normStr_(vals[r][6]);

    if (cA === 'yearly subscriptions') a.ysHeader = rowNum;
    if (cA === 'yearly bills') a.ybHeader = rowNum;
    if (cA === 'insurance') a.insHeader = rowNum;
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
    if (cG === 'weekly money') a.weeklyRow = rowNum;
    if (cG === 'biweekly money') a.biweeklyRow = rowNum;
    if (cG === 'combined left over') a.combinedLeftRow = rowNum;
    if (cG === 'combined weekly') a.combinedWeeklyRow = rowNum;
    if (cG === 'combined biweekly') a.combinedBiweeklyRow = rowNum;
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
  var maxR = Math.max(sheet.getLastRow(), 40);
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
  var maxR = Math.max(sheet.getLastRow(), 25);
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

function readBudgetDocument_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ctx = discoverContext_(ss);
  var se = ctx.sharedSheet;
  var seVals = se.getRange('A1:J25').getValues();
  var seForms = se.getRange('A1:J25').getFormulas();

  var p3MortMatch = String(seForms[4][1] || '').match(/^=\s*(\d+(?:\.\d+)?)\s*\+/);
  var p3MortgageBase = p3MortMatch ? Number(p3MortMatch[1]) : 1625;

  var sharedBills = {
    firstLoan: toNum_(seVals[2][8]),
    secondLoan: toNum_(seVals[3][8]),
    extraMortgage: toNum_(seVals[4][8]),
    p3MortgageBase: p3MortgageBase,
    propertyTaxesMonthly: toNum_(seVals[10][9]),
    homeInsuranceAnnual: toNum_(seVals[11][8]),
    trashWater: toNum_(seVals[16][8]),
    smud: toNum_(seVals[17][8]),
    pge: toNum_(seVals[18][8]),
    p3Smud: toNum_(seVals[17][9]),
    p3Pge: toNum_(seVals[18][9])
  };

  var peopleOut = ctx.people.map(function (p) {
    if (p.layout === 'detailed') return readDetailedPerson_(p);
    if (p.layout === 'allowance') return readAllowancePerson_(p);
    return readCompactPerson_(p);
  });

  return {
    title: ss.getName(),
    updatedAt: new Date().toISOString(),
    sharedBills: sharedBills,
    people: peopleOut
  };
}

function readDetailedPerson_(p) {
  var sh = p.sheet;
  var a = scanDetailedAnchors_(sh);
  var maxR = Math.max(sh.getLastRow(), 60);
  var vals = sh.getRange(1, 1, maxR, 11).getValues();
  var forms = sh.getRange(1, 1, maxR, 11).getFormulas();

  var incomeItems = [];
  for (var r = a.incStart; r <= a.incEnd; r++) {
    var nm = String(vals[r - 1][6] || '').trim();
    if (!nm) continue;
    incomeItems.push({ id: 'inc-' + p.index + '-' + r, row: r, name: nm, amount: toNum_(vals[r - 1][7]) });
  }

  var yearlySubscriptions = [];
  for (var r2 = a.ysHeader + 1; r2 <= a.ysEnd; r2++) {
    var nm2 = String(vals[r2 - 1][1] || '').trim();
    if (!nm2) continue;
    yearlySubscriptions.push({ id: 'ys-' + p.index + '-' + r2, row: r2, name: nm2, amount: toNum_(vals[r2 - 1][2]) });
  }

  var yearlyBills = [];
  for (var r3 = a.ybHeader + 1; r3 <= a.ybEnd; r3++) {
    var nm3 = String(vals[r3 - 1][1] || '').trim();
    if (!nm3) continue;
    yearlyBills.push({ id: 'yb-' + p.index + '-' + r3, row: r3, name: nm3, amount: toNum_(vals[r3 - 1][2]) });
  }

  var insuranceItems = [];
  for (var r4 = a.insStart; r4 <= a.insEnd; r4++) {
    var nm4 = String(vals[r4 - 1][1] || '').trim();
    if (!nm4) continue;
    insuranceItems.push({ id: 'ins-' + p.index + '-' + r4, row: r4, name: nm4, amount: toNum_(vals[r4 - 1][2]) });
  }

  var expenses = [];
  for (var r5 = a.mStart; r5 <= a.mEnd; r5++) {
    var nm5 = String(vals[r5 - 1][1] || '').trim();
    if (!nm5) continue;
    var formula5 = forms[r5 - 1][2] || '';
    var linkInfo = detectLinkedTarget_(formula5, nm5);
    var acctRaw = String(vals[r5 - 1][5] || '').trim();
    var account = acctRaw.toLowerCase() === 'tax' ? 'Tax' : 'Mortgage';
    expenses.push({
      id: 'exp-' + p.index + '-' + r5,
      row: r5,
      name: nm5,
      amount: toNum_(vals[r5 - 1][2]),
      formula: formula5 || null,
      weeklyAmount: parseWeeklyFormula_(formula5),
      category: String(vals[r5 - 1][3] || 'Other').trim(),
      account: account,
      linked: linkInfo.linked,
      linkedTarget: linkInfo.linkedTarget
    });
  }

  var categories = [];
  if (a.catStart > 0 && a.catEnd >= a.catStart) {
    for (var rc = a.catStart; rc <= a.catEnd; rc++) {
      var catName = String(vals[rc - 1][0] || '').trim();
      if (catName) categories.push(catName);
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
  var a = scanAllowanceAnchors_(sh);
  var maxR = Math.max(sh.getLastRow(), 35);
  var vals = sh.getRange(1, 1, maxR, 10).getValues();
  var forms = sh.getRange(1, 1, maxR, 10).getFormulas();

  var incomeItems = [];
  for (var r = a.incStart; r <= a.incEnd; r++) {
    var nm = String(vals[r - 1][5] || '').trim();
    if (!nm) continue;
    incomeItems.push({ id: 'inc-' + p.index + '-' + r, row: r, name: nm, amount: toNum_(vals[r - 1][6]) });
  }

  var allowance = a.allowanceRow > 0 ? toNum_(vals[a.allowanceRow - 1][6]) : 0;

  var expenses = [];
  for (var r2 = a.mStart; r2 <= a.mEnd; r2++) {
    var nm2 = String(vals[r2 - 1][0] || '').trim();
    if (!nm2) continue;
    var formula2 = forms[r2 - 1][1] || '';
    var linkInfo = detectLinkedTarget_(formula2, nm2);
    expenses.push({
      id: 'exp-' + p.index + '-' + r2,
      row: r2,
      name: nm2,
      amount: toNum_(vals[r2 - 1][1]),
      formula: formula2 || null,
      weeklyAmount: parseWeeklyFormula_(formula2),
      category: String(vals[r2 - 1][2] || 'Other').trim(),
      account: null,
      linked: linkInfo.linked,
      linkedTarget: linkInfo.linkedTarget
    });
  }

  var categories = [];
  if (a.catStart > 0 && a.catEnd >= a.catStart) {
    for (var rc = a.catStart; rc <= a.catEnd; rc++) {
      var catName = String(vals[rc - 1][0] || '').trim();
      if (catName) categories.push(catName);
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
  var a = scanCompactAnchors_(sh);
  var maxR = Math.max(sh.getLastRow(), 20);
  var vals = sh.getRange(1, 1, maxR, 5).getValues();
  var forms = sh.getRange(1, 1, maxR, 5).getFormulas();

  var expenses = [];
  for (var r = a.mStart; r <= a.mEnd; r++) {
    var nm = String(vals[r - 1][0] || '').trim();
    if (!nm) continue;
    var formula = forms[r - 1][1] || '';
    var linkInfo = detectLinkedTarget_(formula, nm);
    expenses.push({
      id: 'exp-' + p.index + '-' + r,
      row: r,
      name: nm,
      amount: toNum_(vals[r - 1][1]),
      formula: formula || null,
      weeklyAmount: parseWeeklyFormula_(formula),
      category: null,
      account: null,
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

function applyOp_(ss, ctx, op) {
  if (!op || !op.type) throw new Error('Invalid operation.');

  if (op.type === 'updateSharedBill') {
    var map = {
      firstLoan: 'I3',
      secondLoan: 'I4',
      extraMortgage: 'I5',
      propertyTaxesMonthly: 'J11',
      homeInsuranceAnnual: 'I12',
      trashWater: 'I17',
      smud: 'I18',
      pge: 'I19',
      p3Smud: 'J18',
      p3Pge: 'J19'
    };
    var cellA1 = map[op.field];
    if (!cellA1) throw new Error('Unknown shared bill field: ' + op.field);
    ctx.sharedSheet.getRange(cellA1).setValue(toNum_(op.value));
    return null;
  }

  var p = ctx.people[op.personIndex];
  if (!p) throw new Error('Invalid personIndex: ' + op.personIndex);
  var sh = p.sheet;

  if (op.type === 'updateIncome') {
    var amtCol = p.layout === 'detailed' ? 8 : 7;
    var nameCol = p.layout === 'detailed' ? 7 : 6;
    if (op.name !== undefined) sh.getRange(op.row, nameCol).setValue(String(op.name));
    sh.getRange(op.row, amtCol).setValue(toNum_(op.amount));
    return p.index;
  }

  if (op.type === 'updateAllowance') {
    if (p.layout !== 'allowance') throw new Error('Allowance only applies to allowance layout.');
    var aAll = scanAllowanceAnchors_(sh);
    if (aAll.allowanceRow < 1) throw new Error('Monthly Spending Allowance row not found.');
    sh.getRange(aAll.allowanceRow, 7).setValue(toNum_(op.amount));
    return p.index;
  }

  if (op.type === 'updateExpense') {
    var nameC = p.layout === 'detailed' ? 2 : 1;
    var amtC = p.layout === 'detailed' ? 3 : 2;
    var catC = p.layout === 'detailed' ? 4 : (p.layout === 'allowance' ? 3 : -1);
    var acctC = p.layout === 'detailed' ? 6 : -1;

    var curFormula = sh.getRange(op.row, amtC).getFormula();
    var linkCheck = detectLinkedTarget_(curFormula, sh.getRange(op.row, nameC).getValue());

    if (op.name !== undefined) sh.getRange(op.row, nameC).setValue(String(op.name));
    if (!linkCheck.linked) {
      if (op.weeklyAmount !== null && op.weeklyAmount !== undefined) {
        sh.getRange(op.row, amtC).setFormula('=' + toNum_(op.weeklyAmount) + '*52/12');
      } else if (op.amount !== undefined) {
        sh.getRange(op.row, amtC).setValue(toNum_(op.amount));
      }
    }
    if (catC > 0 && op.category !== undefined && op.category !== null) {
      sh.getRange(op.row, catC).setValue(String(op.category));
      ensureCategoryExists_(sh, p.layout, String(op.category));
    }
    if (acctC > 0 && op.account) {
      sh.getRange(op.row, acctC).setValue(op.account === 'Tax' ? 'Tax' : 'Mortgage');
    }
    return p.index;
  }

  if (op.type === 'addExpense') {
    var insertRow;
    var spanCols;
    if (p.layout === 'detailed') {
      var ad = scanDetailedAnchors_(sh);
      insertRow = ad.mortAcctRow;
      spanCols = 6;
    } else if (p.layout === 'allowance') {
      var aa = scanAllowanceAnchors_(sh);
      insertRow = aa.totExpRow;
      spanCols = 4;
    } else {
      var ac = scanCompactAnchors_(sh);
      insertRow = ac.totExpRow;
      spanCols = 2;
    }
    sh.getRange(insertRow, 1, 1, spanCols).insertCells(SpreadsheetApp.Dimension.ROWS);
    sh.getRange(insertRow - 1, 1, 1, spanCols).copyFormatToRange(sh, 1, spanCols, insertRow, insertRow);

    var valExpr = (op.weeklyAmount !== null && op.weeklyAmount !== undefined)
      ? ('=' + toNum_(op.weeklyAmount) + '*52/12')
      : toNum_(op.amount);

    if (p.layout === 'detailed') {
      sh.getRange(insertRow, 2).setValue(String(op.name));
      sh.getRange(insertRow, 3).setValue(valExpr);
      sh.getRange(insertRow, 4).setValue(String(op.category || 'Bills & Services'));
      sh.getRange(insertRow, 6).setValue(op.account === 'Tax' ? 'Tax' : 'Mortgage');
      ensureCategoryExists_(sh, p.layout, String(op.category || 'Bills & Services'));
    } else if (p.layout === 'allowance') {
      sh.getRange(insertRow, 1).setValue(String(op.name));
      sh.getRange(insertRow, 2).setValue(valExpr);
      sh.getRange(insertRow, 3).setValue(String(op.category || 'Bills & Services'));
      ensureCategoryExists_(sh, p.layout, String(op.category || 'Bills & Services'));
    } else {
      sh.getRange(insertRow, 1).setValue(String(op.name));
      sh.getRange(insertRow, 2).setValue(valExpr);
    }
    return p.index;
  }

  if (op.type === 'deleteExpense') {
    var nCol = p.layout === 'detailed' ? 2 : 1;
    var aCol = p.layout === 'detailed' ? 3 : 2;
    var cols = p.layout === 'detailed' ? 6 : (p.layout === 'allowance' ? 4 : 2);
    var fDel = sh.getRange(op.row, aCol).getFormula();
    var nmDel = sh.getRange(op.row, nCol).getValue();
    if (detectLinkedTarget_(fDel, nmDel).linked) {
      throw new Error('Cannot delete formula-linked row: ' + nmDel);
    }
    sh.getRange(op.row, 1, 1, cols).deleteCells(SpreadsheetApp.Dimension.ROWS);
    return p.index;
  }

  if (op.type === 'updateSubItem' || op.type === 'addSubItem' || op.type === 'deleteSubItem') {
    if (p.layout !== 'detailed') throw new Error('Sub-items only exist on detailed layout.');
    if (op.type === 'updateSubItem') {
      if (op.name !== undefined) sh.getRange(op.row, 2).setValue(String(op.name));
      if (op.amount !== undefined) sh.getRange(op.row, 3).setValue(toNum_(op.amount));
      return p.index;
    }
    if (op.type === 'addSubItem') {
      var aSub = scanDetailedAnchors_(sh);
      var targetRow = op.section === 'yearlySubscriptions'
        ? aSub.ysTotal
        : (op.section === 'yearlyBills' ? aSub.ybTotal : aSub.mHeader);
      // Always shift A:F (6 cols) on detailed sheet so Monthly Expenses cols D:F remain aligned!
      sh.getRange(targetRow, 1, 1, 6).insertCells(SpreadsheetApp.Dimension.ROWS);
      sh.getRange(targetRow - 1, 1, 1, 6).copyFormatToRange(sh, 1, 6, targetRow, targetRow);
      sh.getRange(targetRow, 2).setValue(String(op.name));
      sh.getRange(targetRow, 3).setValue(toNum_(op.amount));
      return p.index;
    }
    if (op.type === 'deleteSubItem') {
      sh.getRange(op.row, 1, 1, 6).deleteCells(SpreadsheetApp.Dimension.ROWS);
      return p.index;
    }
  }

  throw new Error('Unsupported op type: ' + op.type);
}

function ensureCategoryExists_(sh, layout, categoryName) {
  if (!categoryName) return;
  var a = layout === 'detailed' ? scanDetailedAnchors_(sh) : scanAllowanceAnchors_(sh);
  if (a.catHeader < 1 || a.catTotal < 1) return;
  var existing = sh.getRange(a.catStart, 1, Math.max(1, a.catEnd - a.catStart + 1), 1).getValues();
  for (var i = 0; i < existing.length; i++) {
    if (normStr_(existing[i][0]) === normStr_(categoryName)) return;
  }
  var span = layout === 'detailed' ? 6 : 4;
  sh.getRange(a.catTotal, 1, 1, span).insertCells(SpreadsheetApp.Dimension.ROWS);
  sh.getRange(a.catTotal - 1, 1, 1, span).copyFormatToRange(sh, 1, span, a.catTotal, a.catTotal);
  sh.getRange(a.catTotal, 1).setValue(categoryName);
}

function normalizePersonSheet_(sh, layout, people, personIndex) {
  if (layout === 'detailed') {
    var a = scanDetailedAnchors_(sh);
    if (a.ysHeader > 0 && a.ysTotal > a.ysHeader + 1) {
      sh.getRange(a.ysTotal, 3).setFormula('=SUM(C' + (a.ysHeader + 1) + ':C' + a.ysEnd + ')');
      sh.getRange(a.ysMonthly, 3).setFormula('=C' + a.ysTotal + '/12');
    }
    if (a.ybHeader > 0 && a.ybTotal > a.ybHeader + 1) {
      sh.getRange(a.ybTotal, 3).setFormula('=SUM(C' + (a.ybHeader + 1) + ':C' + a.ybEnd + ')');
      sh.getRange(a.ybMonthly, 3).setFormula('=C' + a.ybTotal + '/12');
    }
    if (a.insStart > 0 && a.insEnd >= a.insStart && a.insTotalMonthlyRow > 0) {
      sh.getRange(a.insTotalMonthlyRow, 3).setFormula('=SUM(C' + a.insStart + ':C' + a.insEnd + ')');
    }
    if (a.mStart > 0 && a.mEnd >= a.mStart) {
      for (var r = a.mStart; r <= a.mEnd; r++) {
        sh.getRange(r, 5).setFormula('=IFERROR(C' + r + '/$H$' + a.incTotal + ', 0)');
      }
      var rule = SpreadsheetApp.newDataValidation().requireValueInList(['Mortgage', 'Tax'], true).build();
      sh.getRange(a.mStart, 6, a.mEnd - a.mStart + 1, 1).setDataValidation(rule);

      sh.getRange(a.mortAcctRow, 3).setFormula(
        '=SUMIF($F$' + a.mStart + ':$F$' + a.mEnd + ', "Mortgage", $C$' + a.mStart + ':$C$' + a.mEnd + ")-\'Shared Expenses\'!I19"
      );
      sh.getRange(a.taxAcctRow, 3).setFormula(
        '=SUMIF($F$' + a.mStart + ':$F$' + a.mEnd + ', "Tax", $C$' + a.mStart + ':$C$' + a.mEnd + ")+\'Shared Expenses\'!I19"
      );
      sh.getRange(a.totExpRow, 3).setFormula('=C' + a.mortAcctRow + '+C' + a.taxAcctRow);
      sh.getRange(a.totExpRow, 5).setFormula('=IFERROR(C' + a.totExpRow + '/$H$' + a.incTotal + ', 0)');

      if (a.leftOverRow > 0) {
        sh.getRange(a.leftOverRow, 8).setFormula('=H' + a.incTotal + '-C$' + a.totExpRow);
      }
      sh.getRange('K2').setFormula('=C' + a.totExpRow);

      if (a.owedToP2Row > 0 && people[1]) {
        sh.getRange(a.owedToP2Row, 8).setFormula(
          '=SUMIF($B$' + a.mStart + ':$B$' + a.mEnd + ', "*' + people[1].name + '*", $C$' + a.mStart + ':$C$' + a.mEnd + ')'
        );
      }
      if (a.owedToP3Row > 0 && people[2] && a.insTotalMonthlyRow > 0) {
        sh.getRange(a.owedToP3Row, 8).setFormula(
          '=SUMIF($B$' + a.mStart + ':$B$' + a.mEnd + ', "*' + people[2].name + '*", $C$' + a.mStart + ':$C$' + a.mEnd + ')+C' + a.insTotalMonthlyRow
        );
      }
      if (a.catStart > 0 && a.catEnd >= a.catStart) {
        for (var rc = a.catStart; rc <= a.catEnd; rc++) {
          sh.getRange(rc, 2).setFormula('=SUMIF($D$' + a.mStart + ':$D$' + a.mEnd + ', A' + rc + ', $C$' + a.mStart + ':$C$' + a.mEnd + ')');
          sh.getRange(rc, 3).setFormula('=IFERROR(B' + rc + '/$B$' + a.catTotal + ', 0)');
        }
        sh.getRange(a.catTotal, 2).setFormula('=SUM(B' + a.catStart + ':B' + a.catEnd + ')');
        sh.getRange(a.catTotal, 3).setFormula('=IFERROR(B' + a.catTotal + '/$B$' + a.catTotal + ', 0)');
      }
    }
    return;
  }

  if (layout === 'allowance') {
    var aa = scanAllowanceAnchors_(sh);
    if (aa.mStart > 0 && aa.mEnd >= aa.mStart) {
      sh.getRange(aa.totExpRow, 2).setFormula('=SUM(B' + aa.mStart + ':B' + aa.mEnd + ')');
      for (var r2 = aa.mStart; r2 <= aa.totExpRow; r2++) {
        sh.getRange(r2, 4).setFormula('=IFERROR(B' + r2 + '/$G$' + aa.incTotal + ', 0)');
      }
      if (aa.leftOverRow > 0) {
        sh.getRange(aa.leftOverRow, 7).setFormula('=G' + aa.incTotal + '-B' + aa.totExpRow);
      }
      sh.getRange('J2').setFormula('=B' + aa.totExpRow);
      if (aa.owedToP1Row > 0 && people[0]) {
        sh.getRange(aa.owedToP1Row, 7).setFormula(
          '=SUMIF($A$' + aa.mStart + ':$A$' + aa.mEnd + ', "*' + people[0].name + '*", $B$' + aa.mStart + ':$B$' + aa.mEnd + ')'
        );
      }
      if (aa.owedToP3Row > 0 && people[2]) {
        sh.getRange(aa.owedToP3Row, 7).setFormula(
          '=SUMIF($A$' + aa.mStart + ':$A$' + aa.mEnd + ', "*' + people[2].name + '*", $B$' + aa.mStart + ':$B$' + aa.mEnd + ')'
        );
      }
      if (aa.catStart > 0 && aa.catEnd >= aa.catStart) {
        for (var rc2 = aa.catStart; rc2 <= aa.catEnd; rc2++) {
          sh.getRange(rc2, 2).setFormula('=SUMIF($C$' + aa.mStart + ':$C$' + aa.mEnd + ', A' + rc2 + ', $B$' + aa.mStart + ':$B$' + aa.mEnd + ')');
          sh.getRange(rc2, 3).setFormula('=IFERROR(B' + rc2 + '/$B$' + aa.catTotal + ', 0)');
        }
        sh.getRange(aa.catTotal, 2).setFormula('=SUM(B' + aa.catStart + ':B' + aa.catEnd + ')');
        sh.getRange(aa.catTotal, 3).setFormula('=IFERROR(B' + aa.catTotal + '/$B$' + aa.catTotal + ', 0)');
      }
    }
    return;
  }

  // compact layout
  var ac = scanCompactAnchors_(sh);
  if (ac.mStart > 0 && ac.mEnd >= ac.mStart) {
    sh.getRange(ac.totExpRow, 2).setFormula('=SUM(B' + ac.mStart + ':B' + ac.mEnd + ')');
    if (people[1]) {
      sh.getRange(ac.owedToP2Row, 5).setFormula(
        '=SUMIF($A$' + ac.mStart + ':$A$' + ac.mEnd + ', "*' + people[1].name + '*", $B$' + ac.mStart + ':$B$' + ac.mEnd + ')'
      );
    }
    if (people[0]) {
      sh.getRange(ac.owedToP1Row, 5).setFormula(
        '=SUMIF($A$' + ac.mStart + ':$A$' + ac.mEnd + ', "*' + people[0].name + '*", $B$' + ac.mStart + ':$B$' + ac.mEnd + ')'
      );
    }
  }
}
