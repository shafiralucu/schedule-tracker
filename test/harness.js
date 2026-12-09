// Loads every src/*.gs into one VM context with in-memory mocks of the Apps Script services.
const fs = require('fs'), path = require('path'), vm = require('vm');

function makeSheet(name, values) {
  const sh = {
    name, data: (values || []).map(r => r.map(v => v == null ? '' : String(v))),
    getName: () => name,
    getSheetId: () => 123,
    getLastRow: () => sh.data.length,
    getLastColumn: () => sh.data.reduce((m, r) => Math.max(m, r.length), 0),
    setFrozenRows() {},
    getDataRange() { return sh.getRange(1, 1, sh.data.length, sh.getLastColumn()); },
    getRange(r, c, nr, nc) {
      nr = nr || 1; nc = nc || 1;
      const rng = {
        getDisplayValues() {
          const out = [];
          for (let i = 0; i < nr; i++) { const row = sh.data[r - 1 + i] || []; const o = []; for (let j = 0; j < nc; j++) o.push(row[c - 1 + j] == null ? '' : String(row[c - 1 + j])); out.push(o); }
          return out;
        },
        setValues(v) {
          if (sh.readonly) throw new Error('WRITE TO SOURCE SHEET ' + name);
          for (let i = 0; i < v.length; i++) { const ri = r - 1 + i; while (sh.data.length <= ri) sh.data.push([]); for (let j = 0; j < v[i].length; j++) sh.data[ri][c - 1 + j] = String(v[i][j]); }
          return rng;
        },
        setValue(x) { return rng.setValues([[x]]); },
        setNumberFormat() { if (sh.readonly) throw new Error('FORMAT ON SOURCE ' + name); return rng; },
        setFontWeight() { return rng; }
      };
      return rng;
    }
  };
  return sh;
}
function makeSS(id, sheets, readonly) {
  const ss = { id, sheets: {}, getId: () => id,
    getSheetByName: n => ss.sheets[n] || null,
    insertSheet(n) { if (readonly) throw new Error('INSERT INTO SOURCE ' + id); ss.sheets[n] = makeSheet(n, []); return ss.sheets[n]; },
    getSheets: () => Object.values(ss.sheets), deleteSheet(s) { delete ss.sheets[s.name]; } };
  Object.keys(sheets || {}).forEach(n => { ss.sheets[n] = makeSheet(n, sheets[n]); ss.sheets[n].readonly = readonly; });
  return ss;
}

function load(opts) {
  const props = {};
  const env = { NOW: Date.parse(opts.now) };
  const store = makeSS('STORE', {}, false);
  const sources = {};
  const triggers = [];
  class FakeDate extends Date {
    constructor(...a) { if (a.length === 0) super(env.NOW); else super(...a); }
    static now() { return env.NOW; }
  }
  const ctx = {
    console, Logger: { log: () => {} }, JSON, Math, String, Number, Object, Array, RegExp, Error, parseFloat, parseInt, isNaN, Infinity,
    Date: FakeDate,
    SpreadsheetApp: {
      openById: id => { if (id === 'STORE') return store; if (sources[id]) return sources[id]; throw new Error('no access ' + id); },
      getActiveSpreadsheet: () => store,
      getUi: () => ({ alert() {}, createMenu: () => ({ addItem() { return this; }, addToUi() {} }) })
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); },
      deleteProperty: k => { delete props[k]; }, getProperties: () => Object.assign({}, props) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }), getUserLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ScriptApp: { getProjectTriggers: () => triggers.slice(), deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: fn => { const b = { timeBased: () => b, everyHours: () => b, everyDays: () => b, atHour: () => b, nearMinute: () => b, inTimezone: () => b, onWeekDay: () => b, after: () => b,
        create: () => { const t = { getHandlerFunction: () => fn }; triggers.push(t); return t; } }; return b; },
      WeekDay: { MONDAY: 'MONDAY' } },
    HtmlService: {}
  };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'src');
  fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort().forEach(f => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
  return { ctx, env, store, sources, props, triggers, makeSS,
    setNow(iso) { env.NOW = Date.parse(iso); },
    resetCaches() { vm.runInContext('_schedCache = {}; _sheetCache = {};', ctx); },
    sheet: n => store.sheets[n] ? store.sheets[n].data : [] };
}
module.exports = { load, makeSS, makeSheet };
