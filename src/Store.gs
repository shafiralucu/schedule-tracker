/**
 * Storage = the spreadsheet this script is bound to. The ONLY place the system writes.
 * Every write goes through storeSheet_(), which refuses to touch a source spreadsheet.
 */
function storeSS_() {
  var id = PropertiesService.getScriptProperties().getProperty('STORE_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Storage spreadsheet not found. Run setup() from the bound spreadsheet first.');
  var sid = ss.getId();
  Object.keys(CFG.SOURCES).forEach(function (k) {
    if (CFG.SOURCES[k] === sid) throw new Error('SAFETY STOP: storage resolved to a source sheet (' + k + '). Nothing written.');
  });
  return ss;
}

var _sheetCache = {};
function storeSheet_(def) {
  if (_sheetCache[def.name]) return _sheetCache[def.name];
  var ss = storeSS_();
  var sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.header.length).setValues([def.header]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  _sheetCache[def.name] = sh;
  return sh;
}

/** All data rows (excluding header) as display strings. */
function readRows_(def) {
  var sh = storeSheet_(def);
  var n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, Math.max(def.header.length, sh.getLastColumn())).getDisplayValues();
}

/** Append-only write. Values are written as plain text so dates are never re-interpreted. */
function appendRows_(def, rows) {
  if (!rows || !rows.length) return;
  var sh = storeSheet_(def);
  var width = rows.reduce(function (w, r) { return Math.max(w, r.length); }, 0);
  var data = rows.map(function (r) {
    var o = r.slice(); while (o.length < width) o.push('');
    return o.map(function (v) { return v === null || v === undefined ? '' : String(v); });
  });
  var start = sh.getLastRow() + 1;
  var rng = sh.getRange(start, 1, data.length, width);
  rng.setNumberFormat('@');
  rng.setValues(data);
}

/**
 * Rewrite a block of LP_Log SYSTEM columns (Instructor..Updated At) in place, so a status can
 * move from "Not filled" to "Late" and "Days Late" can grow. Rows are never removed, and the
 * "Lead Note" column is never touched.
 */
function writeBlock_(def, startRow, startCol, values) {
  if (!values.length) return;
  var sh = storeSheet_(def);
  var rng = sh.getRange(startRow, startCol, values.length, values[0].length);
  rng.setNumberFormat('@');
  rng.setValues(values.map(function (r) { return r.map(function (v) { return v === null || v === undefined ? '' : String(v); }); }));
}

function prop_(k, v) {
  var p = PropertiesService.getScriptProperties();
  if (v === undefined) return p.getProperty(k);
  if (v === null) { p.deleteProperty(k); return null; }
  p.setProperty(k, typeof v === 'string' ? v : JSON.stringify(v));
  return v;
}
function propJson_(k) { var v = prop_(k); try { return v ? JSON.parse(v) : null; } catch (e) { return null; } }
