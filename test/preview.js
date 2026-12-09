// Builds a local preview of src/Index.html with google.script.run stubbed to return a simulated payload.
// Usage: PREVIEW=out/payload.json node test/run.js && node test/preview.js out/payload.json out/preview.html
const fs = require('fs'), path = require('path');
const payload = fs.readFileSync(process.argv[2], 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'Index.html'), 'utf8');
const stub = `<script>var __P=${payload};
var google={script:{run:(function(){function R(){this.s=null;this.f=null}
R.prototype.withSuccessHandler=function(f){var r=new R();r.s=f;r.f=this.f;return r};
R.prototype.withFailureHandler=function(f){var r=new R();r.s=this.s;r.f=f;return r};
R.prototype.getData=function(){var s=this.s;setTimeout(function(){s(__P)},50)};
R.prototype.getStudentEvidence=function(p,n){var s=this.s;setTimeout(function(){s({header:['Program','Student','Lesson Date','First Seen At','Baseline','Slot','Source Row'],rows:[[p,n,'2026-12-09','2026-12-09 20:00:00','no','1','Kinder Attendance row 7 (09/12/2026)']]})},50)};
R.prototype.getScheduleRows=function(){var s=this.s;setTimeout(function(){s({header:['Snapshot ID','Snapshot At','Date','Tab','Row No','Day','Time','PIC','Term-Branch','Student','Lesson Arrange','Assist','Remarks','Program','Hash'],rows:[['S20261209-0710','2026-12-09 07:10','2026-12-09','WEDNESDAY','4','Wednesday','1.00-2.30pm','Christina','K2','Kieran Arishvara Ibrahim','K2.8, Christina','','','Kinder','x']]})},50)};
return new R()})()}};</script>`;
// Apps Script adds the viewport tag via addMetaTag(); the local preview needs it inline.
fs.writeFileSync(process.argv[3], html.replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1">').replace('<script>', stub + '\n<script>'));
console.log('wrote', process.argv[3]);
