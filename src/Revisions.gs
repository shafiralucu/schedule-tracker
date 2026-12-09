/**
 * One-time, READ-ONLY re-judging of rows imported from the old tracker.
 *
 * The old tracker only looked at the sheet at a few fixed times (and missed whole days, e.g. no
 * check at all on Sun 6 Dec 2026), so a lesson filled on time could be logged "Telat".
 * Google keeps saved versions of the Live Progress sheet. A saved version shows the sheet exactly
 * as it was at that moment, so:
 *   - lesson date already in the last version saved on/before 23:59 H+1  -> filled on time (proven)
 *   - empty in that version and in a later version saved after the deadline -> Late (proven)
 *   - anything else -> old status kept, listed under Needs manual check
 * Reads only: the Drive revision list and a CSV export of the Attendance tab of an old version.
 * Report Card timing cannot be recovered for imported rows (noted in Remarks).
 */

function driveRevisions_(fileId) {
  var out = [], token = '';
  do {
    var url = 'https://www.googleapis.com/drive/v3/files/' + fileId +
      '/revisions?pageSize=1000&fields=nextPageToken,revisions(id,modifiedTime,exportLinks)' + (token ? '&pageToken=' + encodeURIComponent(token) : '');
    var r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('Drive revisions HTTP ' + r.getResponseCode());
    var j = JSON.parse(r.getContentText());
    (j.revisions || []).forEach(function (v) { out.push({ id: v.id, time: Date.parse(v.modifiedTime), links: v.exportLinks || {} }); });
    token = j.nextPageToken || '';
  } while (token);
  return out.sort(function (a, b) { return a.time - b.time; });
}

/** Attendance tab of one saved version: {normName: [10 slot strings]} or null if it cannot be read. */
function revisionAttendance_(fileId, rev, gid) {
  var url = rev.links['text/csv'] || ('https://docs.google.com/spreadsheets/export?id=' + fileId + '&revision=' + rev.id + '&exportFormat=csv');
  url += (url.indexOf('?') >= 0 ? '&' : '?') + 'gid=' + gid;
  var r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  var rows = parseCsv_(r.getContentText());
  if (!rows[2] || !/full\s*name/i.test(rows[2][CFG.ATT.NAME] || '')) return null; // not the Attendance layout
  var map = {};
  for (var i = 4; i < rows.length; i++) {
    var n = normName_(rows[i][CFG.ATT.NAME]);
    if (!n || map[n]) continue;
    map[n] = rows[i].slice(CFG.ATT.SLOT_FIRST, CFG.ATT.SLOT_FIRST + CFG.ATT.SLOT_COUNT);
  }
  return map;
}

/** CSV text -> rows (Utilities.parseCsv on Google; small fallback for local tests). */
function parseCsv_(text) {
  if (typeof Utilities !== 'undefined' && Utilities.parseCsv) return Utilities.parseCsv(text);
  var rows = [], row = [], cur = '', q = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (ch !== '\r') cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

/** Pure. true if any slot holds a lesson date in the Mon–Sat week of classDate. */
function slotsHaveWeekDate_(slots, classDate) {
  var mon = mondayOf_(classDate), sat = addDays_(mon, 5);
  return (slots || []).some(function (raw) { var d = parseSheetDate_(raw, classDate); return d && d >= mon && d <= sat; });
}

/**
 * Pure. vers: saved versions sorted by time [{time(ms), stamp:'yyyy-MM-dd HH:mm'}].
 * filledAt(i) -> true | false | null (version unreadable / student not in it).
 * Returns {verdict:'on_time'|'late'|'still_empty'|'unknown', days, at, note}
 */
function judgeByVersions_(D, vers, filledAt) {
  var dl = Date.parse(deadlineOf_(D) + 'T23:59:59+07:00');
  var b = -1;
  vers.forEach(function (v, i) { if (v.time <= dl) b = i; });
  if (b < 0) return { verdict: 'unknown', note: 'sheet edit history does not go back to the deadline' };
  var fb = filledAt(b);
  if (fb === null) return { verdict: 'unknown', note: 'could not read the sheet version saved ' + vers[b].stamp + ' WIB' };
  if (fb) return { verdict: 'on_time', at: vers[b].stamp, note: 'lesson date already in the sheet version saved ' + vers[b].stamp + ' WIB (before the deadline)' };
  for (var j = b + 1; j < vers.length; j++) {
    var fj = filledAt(j);
    if (fj === null) return { verdict: 'unknown', note: 'could not read the sheet version saved ' + vers[j].stamp + ' WIB' };
    if (!fj) continue;
    if (j - 1 === b) return { verdict: 'unknown', note: 'filled between the versions saved ' + vers[b].stamp + ' and ' + vers[j].stamp + ' WIB; cannot tell if before 23:59 H+1' };
    return { verdict: 'late', at: vers[j].stamp, days: workDaysLate_(deadlineOf_(D), vers[j].stamp.slice(0, 10)),
      note: 'empty in the version saved ' + vers[j - 1].stamp + ' WIB (after the deadline), filled in the version saved ' + vers[j].stamp + ' WIB' };
  }
  return { verdict: 'still_empty', note: 'still empty in the latest saved version' };
}

/**
 * Re-judge imported rows in place. rows = LP_Log rows built by importOldTracker_.
 * Returns manual-check rows to append.
 */
function rejudgeImported_(rows, stamp) {
  var manual = [];
  var addManual = function (r, reason, text) {
    manual.push([r[LOGC.KEY] + '|IMPORT', r[LOGC.PROGRAM], r[LOGC.STUDENT], r[LOGC.INSTRUCTOR], r[LOGC.CLASS_DATE], reason, text || '', stamp]);
  };
  var note = function (r, t) { r[LOGC.REMARKS] = (r[LOGC.REMARKS] ? r[LOGC.REMARKS] + ' | ' : '') + t; };
  var ctxByProgram = {};
  var ctxFor = function (program) {
    if (ctxByProgram[program] !== undefined) return ctxByProgram[program];
    var fileId = program === 'Kinder' ? CFG.SOURCES.KINDER_LP : program === 'Junior' ? CFG.SOURCES.JUNIOR_LP : '';
    var c = null;
    try {
      if (fileId) {
        var gid = openSource_(fileId).getSheetByName(CFG.ATTENDANCE_TAB).getSheetId();
        var vers = driveRevisions_(fileId).map(function (v) { v.stamp = fmtTz_(new Date(v.time), 'yyyy-MM-dd HH:mm'); return v; });
        c = { fileId: fileId, gid: gid, vers: vers, cache: {} };
      }
    } catch (e) { c = { error: String(e && e.message || e) }; }
    ctxByProgram[program] = c;
    return c;
  };

  rows.forEach(function (r) {
    var D = r[LOGC.CLASS_DATE], st = r[LOGC.STATUS];
    // Leave rows: keep only what this system's ijin rules would also exclude.
    if (st === ST.LEAVE) {
      var m = String(r[LOGC.REMARKS]).match(/Remarks: '([^']*)'/);
      var dash = /Lesson Arrange '-'/.test(r[LOGC.REMARKS]);
      if (m && !dash && !ijinCoveringSegment_(parseIjin_(m[1], D), D)) {
        r[LOGC.STATUS] = '';
        note(r, 'Re-judged on import: ijin text is not a clear date, so not auto-excluded (status recomputed by this system)');
        addManual(r, 'Imported as Leave by the old tracker, but the ijin text has no clear date', m[1]);
      }
      return;
    }
    if (st !== ST.LATE && st !== ST.NOT_FILLED) return;
    if (deadlineOf_(D) >= todayYmd_()) { r[LOGC.STATUS] = ''; r[LOGC.DAYS_LATE] = ''; return; } // deadline not passed: this system judges it live
    // Sunday is a holiday (deadline of a Saturday class = Monday): re-count the old tracker's own first-seen date.
    var oldSeen = String(r[LOGC.FIRST_SEEN] || '').slice(0, 10);
    if (st === ST.LATE && /^\d{4}-\d{2}-\d{2}$/.test(oldSeen)) {
      var dlD = deadlineOf_(D), wd = workDaysLate_(dlD, oldSeen);
      if (oldSeen <= dlD) {
        note(r, "Re-judged on import: first seen " + oldSeen + ", deadline " + dlD + " (Sunday is a holiday); old tracker said Late, " + (r[LOGC.DAYS_LATE] || '?') + ' days');
        r[LOGC.STATUS] = ST.ON_TIME; r[LOGC.DAYS_LATE] = '0';
        return;
      }
      var od = parseInt(r[LOGC.DAYS_LATE], 10);
      if (isNaN(od) || wd < od) {
        note(r, 'Days late re-counted on import without Sundays: ' + wd + ' (old tracker: ' + (r[LOGC.DAYS_LATE] || '?') + ')');
        r[LOGC.DAYS_LATE] = String(wd);
      }
    }
    var c = ctxFor(r[LOGC.PROGRAM]);
    if (!c || c.error) {
      if (st === ST.LATE) addManual(r, 'Old tracker said Late; sheet edit history could not be read' + (c && c.error ? ' (' + c.error + ')' : ''), '');
      return;
    }
    var name = normName_(r[LOGC.STUDENT]);
    var j = judgeByVersions_(D, c.vers, function (i) {
      var v = c.vers[i];
      if (c.cache[v.id] === undefined) c.cache[v.id] = revisionAttendance_(c.fileId, v, c.gid);
      var map = c.cache[v.id];
      if (!map || !map[name]) return null;
      return slotsHaveWeekDate_(map[name], D);
    });
    var oldTxt = "old tracker said '" + st + "'" + (r[LOGC.DAYS_LATE] ? ', ' + r[LOGC.DAYS_LATE] + ' days' : '');
    if (j.verdict === 'on_time') {
      r[LOGC.STATUS] = ST.ON_TIME; r[LOGC.DAYS_LATE] = '0'; r[LOGC.FIRST_SEEN] = j.at;
      note(r, 'Re-judged from sheet edit history: ' + j.note + '; ' + oldTxt);
    } else if (j.verdict === 'late') {
      var old = parseInt(r[LOGC.DAYS_LATE], 10);
      var days = isNaN(old) || st === ST.NOT_FILLED ? j.days : Math.min(old, j.days);
      r[LOGC.STATUS] = ST.LATE; r[LOGC.DAYS_LATE] = String(Math.max(1, days)); r[LOGC.FIRST_SEEN] = j.at;
      note(r, 'Re-judged from sheet edit history: ' + j.note + '; ' + oldTxt);
    } else if (j.verdict === 'still_empty' && st === ST.NOT_FILLED) {
      note(r, 'Checked sheet edit history: ' + j.note);
    } else {
      note(r, 'Sheet edit history could not decide: ' + j.note + '; ' + oldTxt + ' kept');
      addManual(r, 'Old tracker said ' + st + '; sheet edit history cannot prove the fill time', j.note);
    }
  });
  return manual;
}
