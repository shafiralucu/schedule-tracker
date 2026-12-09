/**
 * READ-ONLY access to the source spreadsheets. Only getDisplayValues() is called here.
 * Nothing in this file (or anywhere else) writes to a source sheet.
 */
function openSource_(id) { return SpreadsheetApp.openById(id); }

/** Read one program's Attendance tab -> array of student objects. Throws if the layout changed. */
function readAttendance_(program) {
  var id = program === 'Kinder' ? CFG.SOURCES.KINDER_LP : CFG.SOURCES.JUNIOR_LP;
  var sh = openSource_(id).getSheetByName(CFG.ATTENDANCE_TAB);
  if (!sh) throw new Error(program + ' Live Progress: tab "' + CFG.ATTENDANCE_TAB + '" not found');
  var lastRow = sh.getLastRow();
  var width = Math.min(Math.max(CFG.ATT.REPORT_LINK + 1, 60), sh.getLastColumn());
  var v = sh.getRange(1, 1, lastRow, width).getDisplayValues();
  checkAttendanceLayout_(program, v);
  return parseAttendanceValues_(program, v);
}

function checkAttendanceLayout_(program, v) {
  var A = CFG.ATT, h3 = v[2] || [], h4 = v[3] || [];
  var problems = [];
  var expect = function (cond, what) { if (!cond) problems.push(what); };
  expect(/full name/i.test(h3[A.NAME]), 'B3 "Full Name"');
  expect(/status/i.test(h3[A.STATUS]), 'N3 "Current Status"');
  expect(/manual remark/i.test(h4[A.REMARK]), 'W4 "Manual Remark"');
  expect(/^term$/i.test(String(h3[A.TERM]).trim()), 'Y3 "Term"');
  expect(/lesson/i.test(h3[A.LESSON_INSTR]), 'Z3 "Lesson Instructor"');
  expect(String(h4[A.SLOT_FIRST]).trim() === '1' && String(h4[A.SLOT_FIRST + 9]).trim() === '10', 'AB4..AK4 slots 1..10');
  expect(/student report/i.test(h3[A.REPORT_LINK]), 'AX3 "Link Student Report"');
  if (problems.length) throw new Error(program + ' Attendance layout changed, expected: ' + problems.join(', ') + '. Nothing was logged.');
}

/** Pure: raw display values -> students. Exposed for tests. */
function parseAttendanceValues_(program, v) {
  var A = CFG.ATT, out = [];
  for (var r = 4; r < v.length; r++) {
    var row = v[r];
    var name = cleanName_(row[A.NAME]);
    if (!name || String(row[0]).trim() === '0') continue;
    var slots = [];
    for (var k = 0; k < A.SLOT_COUNT; k++) slots.push(String(row[A.SLOT_FIRST + k] || '').trim());
    out.push({
      program: program,
      row: r + 1,
      name: name,
      key: program + '|' + normName_(name),
      instructor: cleanName_(row[A.INSTRUCTOR]),
      day: cleanName_(row[A.DAY]),
      time: cleanName_(row[A.TIME]),
      programText: cleanName_(row[A.PROGRAM]),
      status: cleanName_(row[A.STATUS]),
      remark: String(row[A.REMARK] || '').trim(),
      term: cleanName_(row[A.TERM]).toUpperCase(),
      lessonInstr: cleanName_(row[A.LESSON_INSTR]),
      merged: cleanName_(row[A.MERGED]),
      slots: slots,
      reportLink: pickReportLink_(row)
    });
  }
  return out;
}

/** AX "Link Student Report"; if empty, the "Rep" column (BF) when it holds a sheet link. */
function pickReportLink_(row) {
  var ax = String(row[CFG.ATT.REPORT_LINK] || '').trim();
  if (/docs\.google\.com\/spreadsheets/.test(ax)) return ax;
  var rep = String(row[57] || '').trim();
  if (/docs\.google\.com\/spreadsheets/.test(rep)) return rep;
  return ax;
}

/** Read one per-day tab of Weekly Schedule. Returns {tab, rows:[{rowNo, day,time,pic,term,student,arrange,assist,remarks,program}]} */
function readScheduleTab_(tab) {
  var sh = openSource_(CFG.SOURCES.SCHEDULE).getSheetByName(tab);
  if (!sh) return null; // tab deleted / not there
  var n = sh.getLastRow();
  if (n < 1) return { tab: tab, rows: [] };
  var v = sh.getRange(1, 1, n, 12).getDisplayValues();
  return { tab: tab, rows: parseScheduleValues_(v) };
}

/** Pure: per-day tab values -> rows (raw, not filled down). Columns located by header name. */
function parseScheduleValues_(v) {
  var hdr = (v[0] || []).map(function (x) { return String(x).trim().toLowerCase(); });
  var col = {};
  Object.keys(CFG.SCH_HEADERS).forEach(function (k) {
    var i = hdr.indexOf(CFG.SCH_HEADERS[k]);
    col[k] = i >= 0 ? i : CFG.SCH[k];
  });
  col.DAY = 0;
  var rows = [];
  for (var r = 1; r < v.length; r++) {
    var x = v[r];
    var rec = {
      rowNo: r + 1,
      day: String(x[col.DAY] || '').trim(),
      time: String(x[col.TIME] || '').trim(),
      pic: cleanName_(x[col.PIC]),
      term: cleanName_(x[col.TERM]),
      student: cleanName_(x[col.STUDENT]),
      arrange: cleanName_(x[col.ARRANGE]),
      assist: cleanName_(x[col.ASSIST]),
      remarks: cleanName_(x[col.REMARKS]),
      program: cleanName_(x[col.PROGRAM])
    };
    if (!rec.time && !rec.pic && !rec.student && !rec.arrange) continue;
    rows.push(rec);
  }
  return rows;
}

/** Fill down Time / PIC / Term within blocks: a non-empty Time starts a new block. */
function fillDownSchedule_(rows) {
  var time = '', pic = '', term = '';
  return rows.map(function (r) {
    var o = {}; for (var k in r) o[k] = r[k];
    if (r.time) { time = r.time; pic = r.pic; term = r.term; }
    else {
      if (r.pic) { pic = r.pic; term = r.term || ''; }
      else if (r.term) term = r.term;
    }
    o.time = time; o.pic = pic; o.term = r.term || term;
    return o;
  });
}
