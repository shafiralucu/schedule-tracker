// node test/run.js  — unit tests on real remark/schedule text + an end-to-end multi-day simulation.
const assert = require('assert');
const { load, makeSS } = require('./harness');
const FX = require('./fixtures');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '\n   ', e.message); } }

const H = load({ now: '2026-12-09T07:10:00+07:00' });
const G = H.ctx;

/* ---------- dates / times ---------- */
t('slot dates', () => {
  assert.strictEqual(G.parseSheetDate_('31/08/2026'), '2026-08-31');
  assert.strictEqual(G.parseSheetDate_('12/10/26'), '2026-10-12');
  assert.strictEqual(G.parseSheetDate_('7/12/2026'), '2026-12-07');
  assert.strictEqual(G.parseSheetDate_('9 Desember 2026'), '2026-12-09');
  assert.strictEqual(G.parseSheetDate_('8 Dec', '2026-12-08'), '2026-12-08');
  assert.strictEqual(G.parseSheetDate_('Feb 8, 2021'), '2021-02-08');
  assert.strictEqual(G.parseSheetDate_('K2.3, Christina'), null);
  assert.strictEqual(G.parseSheetDate_('weekly'), null);
  assert.strictEqual(G.parseSheetDate_('Sugi'), null);
});
t('time ranges', () => {
  const r = s => { const x = G.parseTimeRange_(s); return x ? [G.minToHhmm_(x.start), G.minToHhmm_(x.end)] : null; };
  assert.deepStrictEqual(r('1.00-2.30pm'), ['13:00', '14:30']);
  assert.deepStrictEqual(r('010.30-6.30pm'), ['10:30', '18:30']);
  assert.deepStrictEqual(r('011.00-12.00pm'), ['11:00', '12:00']);
  assert.deepStrictEqual(r('012.00-1.00pm'), ['12:00', '13:00']);
  assert.deepStrictEqual(r('010.00-11.30am'), ['10:00', '11:30']);
  assert.deepStrictEqual(r('3.00 - 6.00pm'), ['15:00', '18:00']);
  assert.deepStrictEqual(r('010.45 - 12.00pm'), ['10:45', '12:00']);
  assert.deepStrictEqual(r('11.00-done'), ['11:00', '']);
});

/* ---------- leave parser on real remarks ---------- */
const cov = (txt, d) => G.ijinCovers_(G.parseIjin_(txt, d), d);
const amb = (txt, d) => G.ijinAmbiguous_(G.parseIjin_(txt, d)).length > 0;
t('ijin explicit date', () => { assert(cov('Dokumentasi | Paid T4 | Ijin 9 des 2026 Total', '2026-12-09')); assert(!cov('Ijin 9 des 2026', '2026-12-16')); });
t('ijin typo month', () => assert(cov('Dokumentasi | Paid T1 | Ijin 7 Drsember 2026', '2026-12-07')));
t('ijin list', () => {
  const s = 'Update Reschedule | Dokumentasi | Ijin 23,30 nov dan 7 des 2026 Total';
  assert(cov(s, '2026-11-23')); assert(cov(s, '2026-11-30')); assert(cov(s, '2026-12-07')); assert(!cov(s, '2026-12-14'));
  assert(cov('Topup | Dokumentasi, | Ijin 28 nov, 5 dan 12 des 2026 Total', '2026-12-05'));
  assert(cov('Ijin 2 dan 9 des 2026 | - Total', '2026-12-02'));
  assert(cov(' Ijin 11, 18 Desember 2026 | sudah Paid K4 Total', '2026-12-18'));
  assert(cov('Ijin 5 dan 19 des 2026 Total', '2026-12-19')); assert(!cov('Ijin 5 dan 19 des 2026 Total', '2026-12-12'));
});
t('ijin range', () => {
  const s = 'Update Reschedule | Dokumentasi | Ijin 10 Desember 2026 - 1 Januari 2027 Total';
  assert(cov(s, '2026-12-10')); assert(cov(s, '2026-12-31')); assert(cov(s, '2027-01-01')); assert(!cov(s, '2026-12-09'));
  assert(cov('Topup | Ijin 16 Des 2026 - 6 Januari 2027 Total', '2026-12-19'));
});
t('ijin whole month', () => {
  const s = 'Waitpay | Ijin selama Desember aktif les Januari | tf akhir November | Move hari Rabu jam 2.30pm Total';
  assert(cov(s, '2026-12-07')); assert(cov(s, '2026-12-31')); assert(!cov(s, '2027-01-04'));
  assert(cov('Update Done | Ijin bulan November dan Desember 2026 | Subs Continued Total', '2026-11-10'));
});
t('ijin mulai dari ... Desember mulai masuk = 7..30 Nov', () => {
  const s = 'Ijin mulai dari 7 November , Desember mulai masuk Total';
  assert(cov(s, '2026-11-07')); assert(cov(s, '2026-11-30')); assert(!cov(s, '2026-12-05')); assert(!cov(s, '2026-11-06'));
});
t('ijin ambiguous', () => {
  assert(amb('Update Done | Dokumentasi | Ijin sampai desember 2026 Total', '2026-12-07'));
  assert(!cov('Update Done | Dokumentasi | Ijin sampai desember 2026 Total', '2026-12-07'));
  assert(amb('Ijin sampai 8 Januari 2027 | - Total', '2026-12-11'));
  assert(amb('Ijin sampai januari | - Total', '2026-12-08'));
  const s = 'Update Done | Ijin 7 desember 2026 | Ijin masuk pertengahan Januari Total';
  assert(cov(s, '2026-12-07')); assert(!cov(s, '2026-12-14')); assert(amb(s, '2026-12-14'));
});

/* ---------- teaching hours on real schedule rows ---------- */
function day(values, D) {
  const rows = G.fillDownSchedule_(G.parseScheduleValues_(values));
  const res = G.classifyDay_(rows, D, { staff: { faiza: true, laudza: true, helen: true } });
  return { res, sum: G.summarizeDay_(res.sessions, D) };
}
t('Wednesday 9 Dec hours', () => {
  const { sum } = day(FX.WEDNESDAY, '2026-12-09');
  const exp = { Christina: [3, 2, 1], Cici: [4.5, 3, 1], Felix: [4, 2, 0], Vivi: [4, 2, 0], Muhajir: [3, 2, 0], Sugi: [4, 2, 0], Zidan: [2, 1, 0], Christian: [2, 1, 0], Shafira: [0, 0, 0] };
  Object.keys(exp).forEach(n => {
    assert.deepStrictEqual([sum[n].totalH, sum[n].classes, sum[n].pm1], exp[n], n + ' got ' + JSON.stringify(sum[n]));
    assert.strictEqual(sum[n].classH, exp[n][0], n + ' class h');
  });
});
t('Friday 11 Dec: UC, parent-update meeting, Zidan teaches Shafira slot', () => {
  const { sum, res } = day(FX.FRIDAY, '2026-12-11');
  const got = n => [sum[n].classH, sum[n].ucH, sum[n].meetH, sum[n].totalH];
  assert.deepStrictEqual(got('Shafira'), [2, 1, 0, 3]);
  assert.deepStrictEqual(got('Vivi'), [0, 1, 0, 1]);
  assert.deepStrictEqual(got('Christian'), [2, 1, 0, 3]);
  assert.deepStrictEqual(got('Sugi'), [2, 1, 0, 3]);
  assert.deepStrictEqual(got('Christina'), [0, 1, 0, 1]);
  assert.deepStrictEqual(got('Muhajir'), [0, 1, 0, 1]);
  assert.deepStrictEqual(got('Felix'), [0, 1, 0.5, 1.5]);
  assert.deepStrictEqual(got('Cici'), [1.5, 0, 0, 1.5]);
  assert.deepStrictEqual(got('Zidan'), [2, 0, 0, 2]);
  assert.strictEqual(sum.Felix.classes, 0, 'parent update is not a class');
  const z = res.sessions.find(s => s.instructor === 'Zidan');
  assert.strictEqual(JSON.stringify(z.roles), '["Teacher"]');
  assert(res.sessions.find(s => s.instructor === 'Shafira' && s.type === 'class').roles.includes('Assistant'));
});
t('Thursday 10 Dec: senior meeting, dated rows skipped', () => {
  const { sum } = day(FX.THURSDAY, '2026-12-10');
  assert.deepStrictEqual([sum.Christian.meetH, sum.Shafira.meetH, sum.Shafira.ucH, sum.Christina.classH, sum.Vivi.totalH], [1.5, 1.5, 0, 1.5, 0]);
});
t('cancelled session list', () => {
  const rows = G.fillDownSchedule_(G.parseScheduleValues_(FX.WEDNESDAY));
  const res = G.classifyDay_(rows, '2026-12-09', { cancelled: [{ date: '2026-12-09', start: 13 * 60, end: 14 * 60 + 30, reason: 'gajadi', instructor: '' }] });
  const s = G.summarizeDay_(res.sessions, '2026-12-09');
  assert.strictEqual(s.Christina.totalH, 1.5); assert.strictEqual(s.Cici.totalH, 3); assert.strictEqual(s.Cici.pm1, 0);
  assert(res.skipped.some(k => /Cancelled/.test(k.reason)));
});
t('weekly counters Mon-Fri only', () => {
  const rows = [
    ['2026-12-07', 'Monday', 'Cici', 4.5, 0, 0, 4.5, 3, 1, 'S', 1], ['2026-12-09', 'Wednesday', 'Cici', 4.5, 0, 0, 4.5, 3, 1, 'S', 1],
    ['2026-12-12', 'Saturday', 'Cici', 6, 0, 0, 6, 4, 1, 'S', 1]];
  const w = G.weeklyFromDaily_(rows, '2026-12-07');
  assert.deepStrictEqual([w.Cici.totalH, w.Cici.pm1, w.Cici.threeDays, w.Cici.days], [15, 2, 2, 3]);
});

/* ---------- status engine ---------- */
const ev = c => G.evalLpStatus_(Object.assign({ today: '2026-12-09', prevStatus: '', fills: [], leave: { is: false } }, c));
t('status: H+1 is on time', () => assert.strictEqual(ev({ classDate: '2026-12-03', today: '2026-12-09', fills: [{ date: '2026-12-03', at: '2026-12-04 23:10:00', atDate: '2026-12-04', baseline: false }] }).status, 'On time'));
t('status: late, days = class days after the deadline (Sunday not counted)', () => { const r = ev({ classDate: '2026-12-03', fills: [{ date: '2026-12-03', at: '2026-12-07 08:00:00', atDate: '2026-12-07', baseline: false }] }); assert.deepStrictEqual([r.status, r.daysLate], ['Late', 2]); });
t('Sunday is a holiday: Saturday class filled Monday = On time', () => { const r = ev({ classDate: '2026-12-05', fills: [{ date: '2026-12-05', at: '2026-12-07 20:00:00', atDate: '2026-12-07', baseline: false }] }); assert.deepStrictEqual([r.status, r.daysLate], ['On time', 0]); });
t('Sunday is a holiday: Saturday class filled Tuesday = Late 1', () => { const r = ev({ classDate: '2026-12-05', fills: [{ date: '2026-12-05', at: '2026-12-08 09:00:00', atDate: '2026-12-08', baseline: false }] }); assert.deepStrictEqual([r.status, r.daysLate], ['Late', 1]); });
t('Sunday is a holiday: Saturday class still pending on Monday', () => assert.strictEqual(ev({ classDate: '2026-12-05', today: '2026-12-07' }).status, 'Still in deadline'));
t('deadline helper', () => { assert.strictEqual(G.deadlineOf_('2026-12-05'), '2026-12-07'); assert.strictEqual(G.deadlineOf_('2026-12-04'), '2026-12-05'); assert.strictEqual(G.workDaysLate_('2026-12-05', '2026-12-07'), 1); });
t('status: not filled grows', () => { const r = ev({ classDate: '2026-12-03', today: '2026-12-09' }); assert.deepStrictEqual([r.status, r.daysLate], ['Not filled', 4]); });
t('status: still in deadline on H+1', () => assert.strictEqual(ev({ classDate: '2026-12-08', today: '2026-12-09' }).status, 'Still in deadline'));
t('status: Late is frozen', () => assert(ev({ classDate: '2026-12-03', prevStatus: 'Late' }).frozen));
t('status: baseline = Already filled', () => assert.strictEqual(ev({ classDate: '2026-12-07', fills: [{ date: '2026-12-07', at: '2026-12-09 07:10:00', atDate: '2026-12-09', baseline: true }] }).status, 'Already filled'));
t('status: baseline after Not filled = Late', () => assert.strictEqual(ev({ classDate: '2026-12-03', prevStatus: 'Not filled', fills: [{ date: '2026-12-03', at: '2026-12-09 07:10:00', atDate: '2026-12-09', baseline: true }] }).status, 'Late'));
t('status: other date same week counts as filled + note', () => { const r = ev({ classDate: '2026-12-03', fills: [{ date: '2026-12-05', at: '2026-12-04 20:00:00', atDate: '2026-12-04', baseline: false }] }); assert.strictEqual(r.status, 'On time'); assert(/another date/.test(r.notes.join())); });

/* ---------- Live Progress + Report Card together (rule of 9 Dec 2026) ---------- */
const lp = (at, base) => [{ date: '2026-12-03', at: at + ' 10:00:00', atDate: at, baseline: !!base, slot: 4 }];
const rcf = (at, base) => ({ state: 'filled', at: at + ' 11:00:00', atDate: at, baseline: !!base });
t('both by H+1 = On time', () => assert.strictEqual(ev({ classDate: '2026-12-03', fills: lp('2026-12-04'), rc: rcf('2026-12-04') }).status, 'On time'));
t('report card on H+2 = Late even if Live Progress on time', () => {
  const r = ev({ classDate: '2026-12-03', fills: lp('2026-12-03'), rc: rcf('2026-12-05') });
  assert.deepStrictEqual([r.status, r.daysLate], ['Late', 1]); assert(/Report Card/.test(r.notes.join()));
});
t('Live Progress on H+2, report card on time = Late', () => assert.strictEqual(ev({ classDate: '2026-12-03', fills: lp('2026-12-05'), rc: rcf('2026-12-03') }).status, 'Late'));
t('days late from the later of the two', () => assert.strictEqual(ev({ classDate: '2026-12-03', fills: lp('2026-12-05'), rc: rcf('2026-12-08') }).daysLate, 3));
t('report card empty past deadline = Not filled', () => {
  const r = ev({ classDate: '2026-12-03', fills: lp('2026-12-03'), rc: { state: 'empty' } });
  assert.deepStrictEqual([r.status, r.daysLate], ['Not filled', 4]); assert(/Report Card Lesson 4 not filled/.test(r.notes.join()));
});
t('report card empty before deadline = Still in deadline', () => assert.strictEqual(ev({ classDate: '2026-12-08', fills: [{ date: '2026-12-08', at: '2026-12-08 19:00:00', atDate: '2026-12-08', baseline: false, slot: 2 }], rc: { state: 'empty' } }).status, 'Still in deadline'));
t('report card not checkable = Live Progress only + note', () => {
  const r = ev({ classDate: '2026-12-03', fills: lp('2026-12-04'), rc: { state: 'na', reason: 'No report link' } });
  assert.strictEqual(r.status, 'On time'); assert(/not checked/.test(r.notes.join()));
});
t('baseline both = Already filled', () => assert.strictEqual(ev({ classDate: '2026-12-03', fills: lp('2026-12-09', true), rc: rcf('2026-12-09', true) }).status, 'Already filled'));
t('report card filled after being seen empty = Late', () => assert.strictEqual(ev({ classDate: '2026-12-03', prevStatus: 'Not filled', fills: lp('2026-12-04', true), rc: rcf('2026-12-07', true) }).status, 'Late'));

/* ---------- report card ---------- */
t('report card eval', () => {
  const row = (s) => ['Lesson', 'Cici', '7/12/2026'].concat(s).concat(['', '', '', '', '']);
  const vals = [row([4, 4, 3, 5, 4]), row([0, 0, 0, 0, 0]), row([3, 3, 0, 3, 3])].concat(Array(7).fill(row([0, 0, 0, 0, 0])));
  const r = G.evalReportCard_(vals, [{ lesson: 1, date: '2026-12-01' }, { lesson: 2, date: '2026-12-02' }, { lesson: 3, date: '2026-12-03' }]);
  assert.deepStrictEqual([r.status, r.scoredDue, r.missing.length, r.avg, r.achieved], ['Empty past H+1', 1, 2, 4, false]);
  const ok = G.evalReportCard_(vals, [{ lesson: 1, date: '2026-12-01' }]);
  assert.deepStrictEqual([ok.status, ok.achieved], ['Complete', true]);
  assert.strictEqual(JSON.stringify(G.rcDueLessons_(['01/12/2026', '07/12/2026', '08/12/2026', ''], '2026-12-09').map(x => x.lesson)), '[1,2]');
});

/* ---------- end-to-end simulation ---------- */
function attSheet(students) {
  const w = 64, blank = () => Array(w).fill('');
  const r1 = blank(), r2 = blank(), r3 = blank(), r4 = blank(), r5 = blank();
  r3[0] = 'No'; r3[1] = 'Full Name'; r3[13] = 'Current Status'; r3[24] = 'Term'; r3[25] = 'Lesson Instructor'; r3[49] = 'Link Student Report';
  r4[22] = 'Manual Remark'; for (let i = 0; i < 10; i++) r4[27 + i] = String(i + 1); r5[0] = '0';
  const rows = [r1, r2, r3, r4, r5];
  students.forEach((s, i) => { const r = blank(); r[0] = String(i + 1); r[1] = s.name; r[2] = s.inst; r[3] = s.day; r[4] = '1.00-2.30pm'; r[5] = 'Kinder';
    r[13] = s.status || 'Active'; r[22] = s.remark || ''; r[24] = 'K2'; r[25] = s.li || ''; (s.slots || []).forEach((d, k) => r[27 + k] = d); rows.push(r); });
  return rows;
}
const kinder = [
  { name: 'Alpha Student', inst: 'Cici', day: '1. Monday', li: '3, Cici' },
  { name: 'Kieran Arishvara Ibrahim', inst: 'Christina', day: '3. Wednesday' },
  { name: 'Gamma Student', inst: 'Vivi', day: '2. Tuesday', slots: ['01/12/2026', '08/12/2026'] },
  { name: 'Maximilian Lionel Chandra', inst: 'Christina', day: '3. Wednesday', remark: 'Dokumentasi | Paid T4 | Ijin 9 des 2026' },
  { name: 'Lorenzo cesare Hinyi', inst: 'Muhajir', day: '3. Wednesday', remark: 'Update Done' },
  { name: 'Jason Huang', inst: 'Cici', day: '3. Wednesday', remark: 'Ijin sampai desember 2026' },
  { name: 'Caitlyn Elina Iskandar', inst: 'Cici', day: '3. Wednesday', remark: 'Full English | ijin 16 desember 2026' },
  { name: 'Onhold Kid', inst: 'Cici', day: '3. Wednesday', status: 'Onhold' }
];
function setSources(k) {
  const id = G.CFG.SOURCES;
  H.sources[id.KINDER_LP] = makeSS(id.KINDER_LP, { Attendance: attSheet(k) }, true);
  H.sources[id.JUNIOR_LP] = makeSS(id.JUNIOR_LP, { Attendance: attSheet([]) }, true);
  H.sources[id.SCHEDULE] = makeSS(id.SCHEDULE, { Wednesday: FX.WEDNESDAY, Thursday: FX.THURSDAY, Friday: FX.FRIDAY }, true);
}
function run(iso) { H.setNow(iso); H.resetCaches(); const r = G.runSnapshot_('test'); if (!r.ok) throw new Error(r.error); return r; }
function logRows() { const d = H.sheet('LP_Log'); return d.slice(1).map(r => ({ key: r[0], student: r[2], inst: r[3], lesson: r[5], date: r[6], status: r[10], days: r[11], first: r[9], remarks: r[12] })); }
const find = (name, date) => logRows().find(r => r.student === name && r.date === date);

t('E2E', () => {
  G.prop_('STORE_ID', 'STORE');
  setSources(kinder);
  run('2026-12-09T07:10:00+07:00'); // Wed, first run (baseline)
  assert.strictEqual(find('Alpha Student', '2026-12-07').status, 'Not filled');
  assert.strictEqual(find('Alpha Student', '2026-12-07').days, '1');
  assert.strictEqual(find('Kieran Arishvara Ibrahim', '2026-12-09').status, 'Still in deadline');
  assert.strictEqual(find('Kieran Arishvara Ibrahim', '2026-12-09').lesson, 'K2.3');
  assert.strictEqual(find('Kieran Arishvara Ibrahim', '2026-12-02').status, 'Not filled'); // no snapshot for 2 Dec, empty
  assert.strictEqual(find('Gamma Student', '2026-12-08').status, 'Already filled');
  assert.strictEqual(find('Maximilian Lionel Chandra', '2026-12-09').status, 'Leave');
  assert.strictEqual(find('Lorenzo cesare Hinyi', '2026-12-09'), undefined, "'-' without ijin is not logged");
  assert.strictEqual(find('Jason Huang', '2026-12-09').status, 'Still in deadline');
  assert.strictEqual(find('Caitlyn Elina Iskandar', '2026-12-09').status, 'Leave', "'-' + ijin (other date) = not counted");
  assert(!logRows().some(r => r.student === 'Onhold Kid'));
  const manual = H.sheet('LP_ManualCheck').slice(1);
  assert(manual.some(r => r[2] === 'Lorenzo cesare Hinyi' && /without ijin/.test(r[5])));
  assert(manual.some(r => r[2] === 'Jason Huang' && /Ambiguous/.test(r[5])));
  assert.strictEqual(H.sheet('Archive_Attendance').length, 3, 'AM archive Kinder+Junior');

  // Wed 20:00 — Kieran filled today, Alpha filled late
  kinder[1].slots = ['09/12/2026']; kinder[0].slots = ['07/12/2026']; setSources(kinder);
  run('2026-12-09T20:00:00+07:00');
  assert.strictEqual(find('Kieran Arishvara Ibrahim', '2026-12-09').status, 'On time');
  assert.deepStrictEqual([find('Alpha Student', '2026-12-07').status, find('Alpha Student', '2026-12-07').days], ['Late', '1']);

  // Thu 23:40 — Jason still in deadline; Wednesday hours get logged
  run('2026-12-10T23:40:00+07:00');
  assert.strictEqual(find('Jason Huang', '2026-12-09').status, 'Still in deadline');
  const daily = H.sheet('TH_DailyLog').slice(1).filter(r => r[0] === '2026-12-09');
  assert.strictEqual(daily.length, 9);
  assert.strictEqual(daily.find(r => r[2] === 'Cici')[6], '4.5');
  assert.strictEqual(H.sheet('Archive_Attendance').length, 5, 'PM archive');

  // Fri 07:05 — Jason now past deadline
  run('2026-12-11T07:05:00+07:00');
  assert.deepStrictEqual([find('Jason Huang', '2026-12-09').status, find('Jason Huang', '2026-12-09').days], ['Not filled', '1']);
  assert(/Ambiguous ijin/.test(find('Jason Huang', '2026-12-09').remarks));

  // Fri 10:00 — Jason filled; Alpha's date removed (Late must stay Late)
  kinder[5].slots = ['09/12/2026']; kinder[0].slots = []; setSources(kinder);
  run('2026-12-11T10:00:00+07:00');
  assert.deepStrictEqual([find('Jason Huang', '2026-12-09').status, find('Jason Huang', '2026-12-09').days], ['Late', '1']);
  assert.strictEqual(find('Alpha Student', '2026-12-07').status, 'Late');

  // A cancellation added later for a closed day -> new revision, old rows kept
  const before = H.sheet('TH_DailyLog').length;
  G.appendRows_(G.SHEETS.CANCELLED, [['2026-12-09', '13:00', '14:30', 'gajadi', '', 'lead', '']]);
  run('2026-12-11T11:00:00+07:00');
  const after = H.sheet('TH_DailyLog');
  assert.strictEqual(after.length, before + 9, 'revision appended, nothing deleted');
  assert.strictEqual(after.slice(-9).find(r => r[2] === 'Cici')[6], '3');
  assert.strictEqual(after.slice(-9)[0][10], '2');

  // Log rows are never deleted across runs
  assert.strictEqual(new Set(logRows().map(r => r.key)).size, logRows().length, 'unique keys');

  // Instructor of record = Weekly Schedule column F of that day
  assert.strictEqual(find('Kieran Arishvara Ibrahim', '2026-12-09').inst, 'Christina');

  // LP_LateLog: only lessons filled after the deadline (no Leave, no Not filled), once each
  const late = H.sheet('LP_LateLog').slice(1);
  assert.deepStrictEqual(late.map(r => r[2]).sort(), ['Alpha Student', 'Jason Huang']);
  assert(late.every(r => /^\d+$/.test(r[10]) && +r[10] >= 1));
  run('2026-12-11T11:30:00+07:00');
  assert.strictEqual(H.sheet('LP_LateLog').length, late.length + 1, 'no duplicates across runs');

  // Wrong dates: another day of the same week, a Sunday, a future date
  kinder[1].slots = ['09/12/2026', '10/12/2026', '13/12/2026', '18/12/2026']; setSources(kinder);
  run('2026-12-11T12:00:00+07:00');
  const iss = H.sheet('LP_DateIssues').slice(1).filter(r => r[2] === 'Kieran Arishvara Ibrahim');
  assert(iss.some(r => r[5] === '2026-12-10' && r[4] === '2026-12-09' && /Wrong date: written 2026-12-10/.test(r[6])), 'other day of the week');
  assert(iss.some(r => r[5] === '2026-12-13' && /Sunday/.test(r[6])), 'Sunday');
  assert(iss.some(r => r[5] === '2026-12-18' && /future/.test(r[6])), 'future date');
  assert.strictEqual(find('Kieran Arishvara Ibrahim', '2026-12-09').status, 'On time', 'status unchanged');
  run('2026-12-11T13:00:00+07:00');
  assert.strictEqual(H.sheet('LP_DateIssues').slice(1).filter(r => r[2] === 'Kieran Arishvara Ibrahim').length, iss.length, 'each issue once');
});
t('instructor from Lesson Arrange (column F)', () => {
  assert.deepStrictEqual(Object.assign({}, G.arrangeInstructor_({ arrange: 'K2.8, Christina' })), { lesson: 'K2.8', instructor: 'Christina', from: 'K2.8, Christina' });
  assert.strictEqual(G.arrangeInstructor_({ arrange: 'Sugi' }).instructor, 'Sugi', 'bare name');
  assert.strictEqual(G.arrangeInstructor_({ arrange: '-' }), null);
  assert.strictEqual(G.arrangeInstructor_({ arrange: 'Weekly' }), null);
  assert.strictEqual(G.lessonDisplay_({ arrange: 'Felix' }, { merged: '', lessonInstr: '3, Christina', term: 'J2', instructor: 'Christina' }).instructor, 'Felix');
});

t('E2E report card timing', () => {
  const H2 = load({ now: '2026-12-09T07:10:00+07:00' }), G2 = H2.ctx, id = G2.CFG.SOURCES;
  const RID = 'REPORTFILE0000000000000001', link = 'https://docs.google.com/spreadsheets/d/' + RID + '/edit';
  const rcRows = (scores) => { const rows = Array.from({ length: 12 }, () => Array(12).fill(''));
    for (let k = 0; k < 10; k++) { const r = Array(12).fill(''); r[0] = 'Lesson ' + (k + 1); (scores[k] || [0, 0, 0, 0, 0]).forEach((v, j) => r[3 + j] = String(v)); rows.push(r); } return rows; };
  const kids = [{ name: 'Rc Kid', inst: 'Cici', day: '3. Wednesday', slots: [] }];
  const att = () => { const a = attSheet(kids); a[5][49] = link; return a; };
  const set = (scores) => {
    H2.sources[id.KINDER_LP] = makeSS(id.KINDER_LP, { Attendance: att() }, true);
    H2.sources[id.JUNIOR_LP] = makeSS(id.JUNIOR_LP, { Attendance: attSheet([]) }, true);
    H2.sources[id.SCHEDULE] = makeSS(id.SCHEDULE, { Wednesday: FX.WEDNESDAY }, true);
    H2.sources[RID] = makeSS(RID, { 'Kinder 2': rcRows(scores) }, true);
  };
  const go = (iso) => { H2.setNow(iso); H2.resetCaches(); const r = G2.runSnapshot_('test'); if (!r.ok) throw new Error(r.error); };
  const row = () => H2.sheet('LP_Log').slice(1).find(r => r[2] === 'Rc Kid' && r[6] === '2026-12-09');
  G2.prop_('STORE_ID', 'STORE');
  set({}); go('2026-12-09T07:10:00+07:00');
  assert.strictEqual(row()[10], 'Still in deadline');
  kids[0].slots = ['09/12/2026']; set({}); go('2026-12-09T19:00:00+07:00');   // Live Progress filled on class day
  assert.strictEqual(row()[10], 'Still in deadline'); assert(/Report Card Lesson 1 not filled/.test(row()[12]));
  go('2026-12-11T07:00:00+07:00');                                           // H+2, report card still empty
  assert.deepStrictEqual([row()[10], row()[11]], ['Not filled', '1']);
  set({ 0: [4, 4, 3, 4, 4] }); go('2026-12-11T10:00:00+07:00');             // report card filled on H+2
  assert.deepStrictEqual([row()[10], row()[11]], ['Late', '1']);
  assert(/^2026-12-11 10:00/.test(row()[18]), 'report card first seen stored');
  assert.strictEqual(H2.sheet('RC_FirstSeen').length, 2);
  Object.values(H2.sources).forEach(ss => Object.values(ss.sheets).forEach(sh => assert(sh.readonly)));
});

t('import: old tracker rows re-judged from sheet edit history', () => {
  const H3 = load({ now: '2026-12-09T10:00:00+07:00' }), G3 = H3.ctx, id = G3.CFG.SOURCES;
  G3.prop_('STORE_ID', 'STORE');
  const hdr = ['Program', 'Siswa', 'Instructor', 'Hari / Jam', 'Lesson ke-', 'Tgl Kelas', 'Deadline', 'Tgl Terisi', 'Pertama', 'Status', 'Telat (hari)', 'Keterangan'];
  const old = [hdr,
    ['Junior', 'Kylo Aiden Mulyono', 'Christian', '6. Saturday 3.00-5.00pm', '9', '2026-12-05', '2026-12-06', '2026-12-05', '2026-12-07', 'Telat', '1', 'Terlihat terisi pertama kali 2026-12-07'],
    ['Junior', 'Late Kid', 'Sugi', '4. Thursday 2.30-4.30pm', '6', '2026-12-03', '2026-12-04', '2026-12-03', '2026-12-07', 'Telat', '3', ''],
    ['Junior', 'Straddle Kid', 'Sugi', '5. Friday 4.30-6.30pm', '8', '2026-12-04', '2026-12-05', '2026-12-04', '2026-12-07', 'Telat', '2', ''],
    ['Junior', 'Radisa Banafsa', 'Vivi', '1. Monday 2.30-4.00pm', '10', '2026-12-07', '2026-12-08', '', '', 'Ijin — tidak dihitung', '—', "Ijin tanggal 2026-12-07 (dari Remarks: 'Dokumentasi | Ijin sampai desember 2026') — tidak dihitung"],
    ['Junior', 'Dash Kid', 'Felix', '3. Wednesday 2.00-4.00pm', '9', '2026-12-02', '2026-12-03', '', '', 'Ijin — tidak dihitung', '—', "Lesson Arrange '-' + Remarks ijin (dari Remarks: 'Ijin 2 des 2026')"],
    ['Junior', 'Today Kid', 'Felix', '3. Wednesday 2.00-4.00pm', '9', '2026-12-09', '2026-12-10', '', '', 'Belum isi', '0', '']];
  H3.sources[id.OLD_TRACKER] = makeSS(id.OLD_TRACKER, { Log: old }, true);
  H3.sources[id.JUNIOR_LP] = makeSS(id.JUNIOR_LP, { Attendance: attSheet([]) }, true);
  H3.sources[id.KINDER_LP] = makeSS(id.KINDER_LP, { Attendance: attSheet([]) }, true);
  // Saved versions (UTC). Sat 5 Dec 19:07 WIB has Kylo's date; Late Kid appears only Monday.
  const vers = [
    { id: 'v0', modifiedTime: '2026-12-04T10:00:00Z', kids: { 'Kylo Aiden Mulyono': [], 'Late Kid': [], 'Straddle Kid': [] } },
    { id: 'v1', modifiedTime: '2026-12-05T12:07:00Z', kids: { 'Kylo Aiden Mulyono': ['05/12/2026'], 'Late Kid': [], 'Straddle Kid': [] } },
    { id: 'v2', modifiedTime: '2026-12-07T05:20:00Z', kids: { 'Kylo Aiden Mulyono': ['05/12/2026'], 'Late Kid': ['03/12/2026'], 'Straddle Kid': ['04/12/2026'] } }];
  const fetched = [];
  G3.ScriptApp.getOAuthToken = () => 'tok';
  G3.UrlFetchApp = { fetch: (url, o) => {
    fetched.push(url); assert(!o.method || o.method === 'get', 'read-only GET only');
    if (/\/revisions\?/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ revisions: vers.map(v => ({ id: v.id, modifiedTime: v.modifiedTime })) }) };
    const v = vers.find(x => url.includes('revision=' + x.id + '&'));
    const sheet = attSheet(Object.keys(v.kids).map(n => ({ name: n, inst: 'x', day: '1. Monday', slots: v.kids[n] })));
    return { getResponseCode: () => 200, getContentText: () => sheet.map(r => r.join(',')).join('\n') };
  } };
  assert.strictEqual(G3.importOldTracker_(), 6);
  const rows = H3.sheet('LP_Log').slice(1), by = n => rows.find(r => r[2] === n);
  assert.deepStrictEqual([by('Kylo Aiden Mulyono')[10], by('Kylo Aiden Mulyono')[11]], ['On time', '0']);
  assert(/Sunday is a holiday/.test(by('Kylo Aiden Mulyono')[12]), 'Saturday class seen Monday = on time');
  assert.deepStrictEqual([by('Late Kid')[10], by('Late Kid')[11]], ['Late', '2']);
  assert.strictEqual(by('Straddle Kid')[10], 'Late', 'undecidable: old status kept');
  assert.strictEqual(by('Radisa Banafsa')[10], '', 'ambiguous ijin is recomputed, not auto-excluded');
  assert.strictEqual(by('Dash Kid')[10], 'Leave');
  assert.strictEqual(by('Today Kid')[10], '', 'deadline not passed: judged live');
  const man = H3.sheet('LP_ManualCheck').slice(1);
  assert(man.some(r => r[2] === 'Straddle Kid') && man.some(r => r[2] === 'Radisa Banafsa'));
  assert(!man.some(r => r[2] === 'Kylo Aiden Mulyono'));
  Object.values(H3.sources).forEach(ss => Object.values(ss.sheets).forEach(sh => assert(sh.readonly)));
});

t('payload builds', () => {
  H.resetCaches();
  // sample report-card audit rows so the preview has something to show
  G.appendRows_(G.SHEETS.RC_AUDIT, [
    ['RC20261214-0900', '2026-12-14 09:00:00', 'Kinder', 'Alpha Student', 'Cici', 'K2', 'Kinder 2', '3', '3', '', 'Complete', '3.8', 'Yes', 'https://docs.google.com/spreadsheets/d/x', 'Kinder Attendance row 6'],
    ['RC20261214-0900', '2026-12-14 09:00:00', 'Kinder', 'Kieran Arishvara Ibrahim', 'Christina', 'K2', 'Kinder 2', '2', '1', 'L2 (2026-12-09)', 'Empty past H+1', '4', 'No', 'https://docs.google.com/spreadsheets/d/y', 'Kinder Attendance row 7'],
    ['RC20261214-0900', '2026-12-14 09:00:00', 'Kinder', 'Jason Huang', 'Cici', 'K2', 'Kinder 2', '1', '', 'L1 (2026-12-09)', 'Cannot open (no access?)', '', 'No', 'https://docs.google.com/spreadsheets/d/z', 'Kinder Attendance row 11']]);
  G.prop_('RC_LAST', 'RC20261214-0900');
  const p = G.buildPayload_(new G.Date(), null);
  if (process.env.PREVIEW) require('fs').writeFileSync(process.env.PREVIEW, JSON.stringify(p));
  assert(p.lp.rows.length > 5); assert(p.th.daily.length >= 9); assert(p.th.today && p.th.today.daily.length === 9);
  assert(JSON.stringify(p).length < 5e6);
});

t('source sheets untouched', () => {
  Object.values(H.sources).forEach(ss => Object.values(ss.sheets).forEach(sh => assert(sh.readonly)));
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
