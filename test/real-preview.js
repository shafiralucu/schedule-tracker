// Local preview on REAL data: runs the real system code against read-only copies of the sheets
// (CSV files downloaded beforehand), then builds a static dashboard page from the result.
// Usage: node test/real-preview.js <dataDir> <out.html>
//   dataDir: kinder_att.csv, junior_att.csv, old_log.csv, sch_Monday.csv .. sch_Saturday.csv
// Not available locally: report card files (judged on Live Progress only) and the sheet's saved
// versions (old Late rows kept, listed under manual check).
const fs = require('fs'), path = require('path');
const { load, makeSS } = require('./harness');
const dir = process.argv[2], out = process.argv[3];

function parseCsv(t) {
  const R = []; let r = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const h = t[i];
    if (q) { if (h === '"' && t[i + 1] === '"') { c += '"'; i++; } else if (h === '"') q = false; else c += h; }
    else if (h === '"') q = true; else if (h === ',') { r.push(c); c = ''; }
    else if (h === '\n') { r.push(c); R.push(r); r = []; c = ''; } else if (h !== '\r') c += h;
  }
  if (c || r.length) { r.push(c); R.push(r); }
  return R;
}
const csv = f => parseCsv(fs.readFileSync(path.join(dir, f), 'utf8'));

const nowIso = new Date().toISOString();
const H = load({ now: nowIso }), G = H.ctx, id = G.CFG.SOURCES;
G.prop_('STORE_ID', 'STORE');
const days = {}; G.CFG.DAY_TABS.forEach(d => { if (fs.existsSync(path.join(dir, 'sch_' + d + '.csv'))) days[d] = csv('sch_' + d + '.csv'); });
H.sources[id.KINDER_LP] = makeSS(id.KINDER_LP, { Attendance: csv('kinder_att.csv') }, true);
H.sources[id.JUNIOR_LP] = makeSS(id.JUNIOR_LP, { Attendance: csv('junior_att.csv') }, true);
H.sources[id.SCHEDULE] = makeSS(id.SCHEDULE, days, true);
H.sources[id.OLD_TRACKER] = makeSS(id.OLD_TRACKER, { Log: csv('old_log.csv') }, true);
// Local limits, stated in the data itself.
G.rcOpenRows_ = s => ({ tab: G.CFG.RC_TAB_BY_TERM[s.term] || '', na: 'report files are not read in the local preview' });
G.UrlFetchApp = { fetch: () => { throw new Error('sheet saved versions are not available in the local preview'); } };
G.ScriptApp.getOAuthToken = () => '';

// Per-day tabs hold this week's schedule: snapshot the days of this week up to today, on their own date.
const today = G.todayYmd_(new G.Date());
const mon = G.mondayOf_(today);
for (let i = 0; i < 6; i++) {
  const d = G.addDays_(mon, i);
  if (d > today) break;
  H.setNow(d === today ? nowIso : d + 'T20:00:00+07:00'); H.resetCaches();
  console.log('schedule', d, JSON.stringify(G.snapshotScheduleToday_(new G.Date())));
}
H.setNow(nowIso); H.resetCaches();
console.log('imported old rows:', G.importOldTracker_());
const r = G.runSnapshot_('local preview');
if (!r.ok) { console.error(r.error); process.exit(1); }
console.log('run:', JSON.stringify(r.log), 'hours:', JSON.stringify(r.hours));

const p = G.buildPayload_(new G.Date(), null);
const evidence = {};
H.sheet('LP_FirstSeen').slice(1).forEach(x => { const k = x[0] + '|' + G.normName_(x[1]); (evidence[k] = evidence[k] || []).push(x); });
const sched = H.sheet('Archive_Schedule').slice(1);
fs.writeFileSync(path.join(dir, 'payload.json'), JSON.stringify(p));

const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'Index.html'), 'utf8');
const stub = `<script>var __P=${JSON.stringify(p)},__EV=${JSON.stringify(evidence)},__SCH=${JSON.stringify(sched)};
var __FSH=${JSON.stringify(G.SHEETS.FIRST_SEEN.header)},__SCHH=${JSON.stringify(G.SHEETS.SCH_ARCHIVE.header)};
function __norm(s){return String(s||'').toLowerCase().replace(/\\s+/g,' ').trim()}
var google={script:{run:(function(){function R(){this.s=null}
R.prototype.withSuccessHandler=function(f){var r=new R();r.s=f;return r};
R.prototype.withFailureHandler=function(){return this};
R.prototype.getData=function(){var s=this.s;setTimeout(function(){s(__P)},30)};
R.prototype.getStudentEvidence=function(p,n){var s=this.s;setTimeout(function(){s({header:__FSH,rows:__EV[p+'|'+__norm(n)]||[]})},30)};
R.prototype.getScheduleRows=function(d,id,rows){var w={};String(rows||'').split(/\\s*,\\s*/).forEach(function(x){w[x]=1});var s=this.s;setTimeout(function(){s({header:__SCHH,rows:__SCH.filter(function(r){return r[0]===id&&w[r[4]]})})},30)};
return new R()})()}};</script>`;
fs.writeFileSync(out, html.replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1">').replace('<script>', stub + '\n<script>'));
console.log('wrote', out, 'lp rows', p.lp.rows.length, 'manual', p.lp.manual.length);
