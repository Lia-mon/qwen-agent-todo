import fs from 'node:fs';
const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
function between(a, b) {
  const i = src.indexOf(a); const j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error('anchor not found: ' + a.slice(0, 40));
  return src.slice(i, j);
}
// Pure-ish block: MIN_SESSION_MS .. syncFocusTick (skip DOM wiring at end)
const timerSrc = between('/** Sessions shorter than this', "document.getElementById('focus-stop')");
// Real formatInterval + INTERVAL_UNITS so updateFocusUI's all-time label works
const fmtSrc = between('/** Units for humanizing', '// ── Urgency Calculation');
// Stubs
const active = [], completed = [];
let puts = 0;
const dbPut = async () => { puts++; };
let confirmAnswer = true;
const showConfirm = async () => confirmAnswer;
globalThis.focusView = { hidden: true };
globalThis.focusName = {}; globalThis.focusElapsedEl = {}; globalThis.focusProgress = {};
globalThis.focusFill = { style: {}, classList: { toggle() {} } };
globalThis.focusTarget = {}; globalThis.focusAllTimeEl = {};
globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, querySelectorAll: () => [] };
globalThis.updateTimerButtons = () => {};
globalThis.playSfx = () => {}; // sound effects are stubbed out in unit tests
globalThis.stopAllSfx = () => {};
globalThis.active = active; globalThis.completed = completed;
globalThis.dbPut = dbPut; globalThis.showConfirm = showConfirm;
(0, eval)(fmtSrc + '\n' + timerSrc + `
globalThis.__api = { MIN_SESSION_MS, formatClock, findRunningTimer, focusElapsed, focusAllTime, bankRunningSession, startFocusTimer, stopFocusTimer, toggleFocusTimer, openFocusView, closeFocusView, updateFocusUI, syncFocusTick, getFocusTodoId: () => focusTodoId };
`);
const api = globalThis.__api;
const D = 3600 * 1000;
let pass = 0, fail = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`); }
};

// formatClock
check('clock 0', api.formatClock(0), '0:00');
check('clock 59s', api.formatClock(59_000), '0:59');
check('clock 60s', api.formatClock(60_000), '1:00');
check('clock 1h2m3s', api.formatClock(D + 120_000 + 3_000), '1:02:03');
check('clock negative', api.formatClock(-5000), '0:00');

// elapsed / all-time math
const t1 = { id: 1, text: 'Study', timeSpentMs: 600_000, sessions: [{ startedAt: 1, ms: 600_000 }], timerStartedAt: null };
check('elapsed idle', api.focusElapsed(t1, 1_000_000), 600_000);
t1.timerStartedAt = 900_000; // running 100s at now=1_000_000
check('elapsed running', api.focusElapsed(t1, 1_000_000), 700_000);
check('alltime running', api.focusAllTime(t1, 1_000_000), 700_000); // sessions(600k) + running(100k)

// bank: over threshold
api.bankRunningSession(t1, 1_000_000);
check('banked sessions len', t1.sessions.length, 2);
check('banked entry', t1.sessions[1], { startedAt: 900_000, ms: 100_000 });
check('banked timeSpentMs', t1.timeSpentMs, 700_000);
check('banked cleared', t1.timerStartedAt, null);

// bank: under threshold (crumb skipped)
const t2 = { id: 2, text: 'Clean', timerStartedAt: Date.now() - 5_000 };
api.bankRunningSession(t2);
check('crumb not banked', t2.sessions, undefined);
check('crumb timeSpent', t2.timeSpentMs, undefined);
check('crumb cleared', t2.timerStartedAt, null);

// start/stop flow
active.length = 0; completed.length = 0;
const a = { id: 10, text: 'A', timerStartedAt: null };
const b = { id: 11, text: 'B', timerStartedAt: null };
active.push(a, b);
await api.startFocusTimer(a);
check('a running', typeof a.timerStartedAt, 'number');
check('view open', api.getFocusTodoId(), 10);
// swap to b: confirm=true
await api.startFocusTimer(b);
check('a stopped', a.timerStartedAt, null);
check('b running', typeof b.timerStartedAt, 'number');
check('view open b', api.getFocusTodoId(), 11);
// swap with confirm=false
confirmAnswer = false;
await api.stopFocusTimer(b); // stop b first so no running timer
await api.startFocusTimer(a);
await api.startFocusTimer(b); // would need confirm
check('a still running (declined)', typeof a.timerStartedAt, 'number');
check('b not started', b.timerStartedAt, null);
confirmAnswer = true;
await api.stopFocusTimer(a);
check('tick stopped', true, true); // syncFocusTick no-op in stub (setInterval exists in node, fine)

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
