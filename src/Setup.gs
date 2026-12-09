/** One-time setup + spreadsheet menu. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Transparency System')
    .addItem('1. Setup (create tabs, import old Log, install triggers)', 'setup')
    .addItem('Run snapshot now', 'runSnapshot')
    .addItem('Run report card audit now', 'runRcAudit')
    .addItem('Re-install triggers', 'installTriggers')
    .addToUi();
}

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  prop_('STORE_ID', ss.getId());
  storeSS_(); // safety check: refuses if this is a source sheet
  Object.keys(SHEETS).forEach(function (k) { storeSheet_(SHEETS[k]); });
  var def = ss.getSheetByName('Sheet1'); if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);

  if (!readRows_(SHEETS.TRAINEES).length) {
    appendRows_(SHEETS.TRAINEES, [
      ['Faiza', 'trainee (UC: "Zidan, Faiza")'], ['Laudza', 'non-tracked instructor'], ['Helen', 'non-tracked staff'], ['Wahyu', 'trainee']
    ]);
  }
  var imp = importOldTracker_();
  installTriggers();
  var snap = runSnapshot_('setup');
  var msg = 'Setup done. Imported ' + imp + ' rows from the old tracker. First snapshot: ' + (snap.ok ? 'OK' : 'ERROR ' + snap.error);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
  return msg;
}

/** Triggers: hourly snapshot, explicit ~07:00 and ~23:30 archive snapshots, Monday report-card audit. */
function installTriggers() {
  var keep = { continueRcAudit: true };
  ScriptApp.getProjectTriggers().forEach(function (t) { if (!keep[t.getHandlerFunction()]) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('runSnapshot').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('runSnapshotAm').timeBased().everyDays(1).atHour(7).nearMinute(0).inTimezone(CFG.TZ).create();
  ScriptApp.newTrigger('runSnapshotPm').timeBased().everyDays(1).atHour(23).nearMinute(30).inTimezone(CFG.TZ).create();
  ScriptApp.newTrigger('runRcAudit').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(9).inTimezone(CFG.TZ).create();
}

/**
 * One-time, READ-ONLY import of the old tracker's Log (cumulative evidence since 2 Dec 2026).
 * Old Indonesian statuses are mapped to the English ones; the original text is kept in Source.
 */
function importOldTracker_() {
  if (prop_('IMPORTED_OLD')) return 0;
  if (readRows_(SHEETS.LOG).length) { prop_('IMPORTED_OLD', 'skipped: LP_Log not empty'); return 0; }
  var sh = openSource_(CFG.SOURCES.OLD_TRACKER).getSheetByName('Log');
  if (!sh || sh.getLastRow() < 2) return 0;
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, 12).getDisplayValues();
  var stamp = stampWib_(), seen = {}, out = [];
  v.forEach(function (r, i) {
    var program = cleanName_(r[0]), name = cleanName_(r[1]), D = parseSheetDate_(r[5], CFG.TRACK_START);
    if (!program || !name || !D) return;
    var key = program + '|' + normName_(name) + '|' + mondayOf_(D);
    if (seen[key]) return; seen[key] = true;
    var row = new Array(SHEETS.LOG.header.length).fill('');
    row[LOGC.KEY] = key; row[LOGC.PROGRAM] = program; row[LOGC.STUDENT] = name; row[LOGC.INSTRUCTOR] = r[2];
    row[LOGC.DAYTIME] = r[3]; row[LOGC.LESSON] = r[4]; row[LOGC.CLASS_DATE] = D; row[LOGC.DEADLINE] = deadlineOf_(D);
    row[LOGC.FILLED] = r[7]; row[LOGC.FIRST_SEEN] = r[8]; row[LOGC.STATUS] = mapOldStatus_(r[9]);
    row[LOGC.DAYS_LATE] = /^\d+$/.test(String(r[10]).trim()) ? String(r[10]).trim() : '';
    row[LOGC.REMARKS] = r[11];
    row[LOGC.SOURCE] = 'Imported from old tracker Log row ' + (i + 2) + " (old status '" + r[9] + "'; Report Card timing not available for imported rows)";
    row[LOGC.WEEK] = mondayOf_(D); row[LOGC.CREATED] = stamp; row[LOGC.UPDATED] = stamp;
    out.push(row);
  });
  var manual = rejudgeImported_(out, stamp); // read-only check against the sheet's saved versions
  appendRows_(SHEETS.LOG, out);
  appendRows_(SHEETS.MANUAL, manual);
  prop_('IMPORTED_OLD', stamp + ' rows=' + out.length + ' manual=' + manual.length);
  return out.length;
}

function mapOldStatus_(s) {
  var t = String(s || '').toLowerCase();
  if (/ijin|izin|leave/.test(t)) return ST.LEAVE;
  if (/tepat|on time/.test(t)) return ST.ON_TIME;
  if (/sudah terisi|already/.test(t)) return ST.ALREADY;
  if (/belum|not filled/.test(t)) return ST.NOT_FILLED;
  if (/telat|late/.test(t)) return ST.LATE;
  return String(s || '');
}
