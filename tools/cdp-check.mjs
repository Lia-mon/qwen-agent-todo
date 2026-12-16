// Minimal CDP driver for headless verification of the focus-timer feature.
// Connects to chromium already listening with --remote-debugging-port=9222.
const PORT = 9222;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description || 'exception');
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push('console: ' + msg.params.entry.text);
  };
  const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  return { send, errors, ws };
}

let failures = 0;
function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) failures++;
}

const { send, errors, ws } = await connect();
await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
});
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error('eval failed: ' + (r.result.exceptionDetails.exception?.description || JSON.stringify(r.result.exceptionDetails)));
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('node:fs');
  fs.writeFileSync(`/tmp/shot-${name}.png`, Buffer.from(r.result.data, 'base64'));
  console.log(`  shot: /tmp/shot-${name}.png`);
};
// Click a data-action button inside the list item whose text contains `label`
// (new tasks are prepended, so index-based selection is unreliable).
const clickInItem = (action, label) => `(() => {
  const li = [...document.querySelectorAll('#todo-list li, #completed-list li')].find(li => li.textContent.includes(${JSON.stringify(label)}));
  const btn = li && li.querySelector('[data-action="${action}"]');
  if (!btn) return 'no button';
  btn.click();
  return 'ok';
})()`;

// ── fresh load ──
await send('Page.navigate', { url: 'http://localhost:8123/index.html' });
await sleep(1200);
await evaluate(`new Promise(res => { const req = indexedDB.deleteDatabase('TodoAppDB'); req.onsuccess = req.onerror = req.onblocked = () => res(1); })`);
await send('Page.navigate', { url: 'http://localhost:8123/index.html' });
await sleep(1200);
await shot('01-initial');

// ── add a task with a 30-minute duration ──
await evaluate(`document.getElementById('add-btn').click()`);
await sleep(300);
await evaluate(`
  (() => {
    document.getElementById('todo-input').value = 'Write documentation';
    document.getElementById('duration-select').value = '30';
    document.querySelector('#add-task-dialog button[type="submit"]').click();
    return true;
  })()
`);
await sleep(500);
const added = await evaluate(`({ count: active.length, dur: active[0]?.duration })`);
check('task added with duration', added.count === 1 && Number(added.dur) === 30, JSON.stringify(added));

// ── start the timer directly (no picker) ──
await evaluate(`document.querySelector('[data-action="timer-toggle"]').click()`);
await sleep(400);
const fieldsAfterStart = await evaluate(`({ started: typeof active[0].timerStartedAt === 'number' })`);
check('timer fields initialised on start', fieldsAfterStart.started === true);
const focusState = await evaluate(`(() => {
  const v = document.getElementById('focus-view');
  return { shown: !v.hidden, name: document.getElementById('focus-name').textContent, elapsed: document.getElementById('focus-elapsed').textContent, target: document.getElementById('focus-target').textContent, sprintBtns: [...document.querySelectorAll('.focus-sprint-btn')].map(b => b.textContent.trim()) };
})()`);
check('focus view opens on Start', focusState.shown === true, JSON.stringify(focusState));
check('focus view has 5/10/20 min sprint buttons', focusState.sprintBtns.length === 3
  && focusState.sprintBtns.some(b => /^5 min$/.test(b)) && focusState.sprintBtns.some(b => /^10 min$/.test(b))
  && focusState.sprintBtns.some(b => /^20 min 🏃$/.test(b)),
  JSON.stringify(focusState.sprintBtns));
check('task name shown', /Write documentation/.test(focusState.name), focusState.name);
await shot('02-focus-view');

// ── backdate past the 30m target → over state ──
await evaluate(`active[0].timerStartedAt = Date.now() - 35*60*1000; updateFocusUI(); true`);
await sleep(200);
const overState = await evaluate(`(() => {
  const fill = document.getElementById('focus-progress-fill');
  return { over: fill.classList.contains('over'), width: fill.style.width, target: document.getElementById('focus-target').textContent, elapsed: document.getElementById('focus-elapsed').textContent };
})()`);
check('over-target state (35m of 30m)', overState.over === true && /over/i.test(overState.target), JSON.stringify(overState));
await shot('03-focus-over');

// ── close keeps running → badge ──
await evaluate(`document.getElementById('focus-close').click()`);
await sleep(200);
const badge = await evaluate(`(() => { const b = document.querySelector('[data-action="timer-open"]'); return b ? b.textContent.trim() : null; })()`);
check('badge shows running time after close', badge && /⏱ \d+:\d\d/.test(badge), String(badge));
await shot('04-badge-running');

// ── second task → swap confirm ──
await evaluate(`
  (() => {
    document.getElementById('add-btn').click();
    document.getElementById('todo-input').value = 'Second task';
    document.querySelector('#add-task-dialog button[type="submit"]').click();
    return true;
  })()
`);
await sleep(400);
const swapResult = await evaluate(clickInItem('timer-toggle', 'Second task'));
check('second timer click handled', swapResult === 'ok', swapResult);
await sleep(300);
const confirmOpen = await evaluate(`document.getElementById('confirm-dialog').open`);
check('swap confirm dialog appears', confirmOpen === true);
await shot('05-swap-confirm');
await evaluate(`document.getElementById('confirm-ok').click()`);
await sleep(400);
const afterSwap = await evaluate(`({ running: active.filter(t => t.timerStartedAt).length, firstSessionBanked: (active.find(t => t.text === 'Write documentation')?.sessions || []).length, firstMs: active.find(t => t.text === 'Write documentation')?.timeSpentMs || 0 })`);
check('swap banks first session, one running', afterSwap.running === 1 && afterSwap.firstSessionBanked === 1 && afterSwap.firstMs >= 35*60*1000, JSON.stringify(afterSwap));

// ── stop → banks session, closes view ──
await evaluate(`document.getElementById('focus-stop').click()`);
await sleep(300);
const afterStop = await evaluate(`(() => { const t = active.find(t => t.text === 'Second task'); return { viewHidden: document.getElementById('focus-view').hidden, sessions: (t.sessions || []).length, ms: t.timeSpentMs || 0 }; })()`);
check('stop closes view', afterStop.viewHidden === true);
check('stop banks tiny session? (just started, <30s → dropped)', afterStop.sessions === 0, JSON.stringify(afterStop));

// ── details panel Focus section ──
await evaluate(clickInItem('expand-extras', 'Write documentation'));
await sleep(300);
const stats = await evaluate(`(() => {
  const li = [...document.querySelectorAll('#todo-list li')].find(li => li.textContent.includes('Write documentation'));
  const s = li && li.querySelector('.focus-stats');
  return s ? s.textContent.replace(/\\s+/g,' ').trim() : null;
})()`);
check('details Focus section populated', stats && /35m.*of 30m focused/.test(stats) && /All-time: 35m/.test(stats), String(stats));
await shot('06-details-focus');

// ── complete a task with sessions: cycle resets, sessions kept ──
await evaluate(clickInItem('toggle', 'Write documentation'));
await sleep(400);
const completedState = await evaluate(`(() => {
  const t = completed.find(t => t.text === 'Write documentation');
  return t ? { sessions: t.sessions.length, timeSpentMs: t.timeSpentMs, timerStartedAt: t.timerStartedAt } : 'not in completed';
})()`);
check('completion keeps sessions, resets cycle', completedState.sessions === 1 && completedState.timeSpentMs === 0 && !completedState.timerStartedAt, JSON.stringify(completedState));
await evaluate(`document.querySelector('[data-filter="completed"]').click()`);
await sleep(300);
await shot('07-completed');
await evaluate(`document.querySelector('[data-filter="active"]').click()`);
await sleep(200);

// ── Escape closes focus view (keeps running) ──
await evaluate(clickInItem('timer-toggle', 'Second task'));
await sleep(300);
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
await sleep(200);
const escState = await evaluate(`({ hidden: document.getElementById('focus-view').hidden, running: !!active.find(t => t.timerStartedAt) })`);
check('Escape closes view, timer keeps running', escState.hidden === true && escState.running === true, JSON.stringify(escState));

// ── focus-view sprint buttons: 🏃 10 min retargets the running session, re-click clears ──
await evaluate(clickInItem('timer-toggle', 'Second task')); // running → stops
await sleep(300);
await evaluate(`
  (() => {
    document.getElementById('add-btn').click();
    document.getElementById('todo-input').value = 'Sprint task';
    document.querySelector('#add-task-dialog button[type="submit"]').click();
    return true;
  })()
`);
await sleep(400);
await evaluate(clickInItem('timer-toggle', 'Sprint task'));
await sleep(300);
check('focus view has no all-time line', await evaluate(`document.getElementById('focus-alltime') === null && !document.querySelector('#focus-view .focus-alltime')`));
check('task-total line hidden with nothing banked', await evaluate(`document.getElementById('focus-instance').hidden`));
// backdate the session 5m + bank 20m of cycle history: the modal clock tracks
// this session only (5:00, not 25:00) — banked time belongs to the details panel.
await evaluate(`(async () => { const t = active.find(t => t.text === 'Sprint task'); t.timerStartedAt = Date.now() - 5*60*1000; t.timeSpentMs = 1200e3; await dbPut(t); updateFocusUI(); })()`);
await sleep(150);
const sprintStart = await evaluate(`({ elapsed: document.getElementById('focus-elapsed').textContent, badge: (document.querySelector('.timer-running') || {}).textContent, instance: document.getElementById('focus-instance').textContent, instanceHidden: document.getElementById('focus-instance').hidden })`);
check('session clock ignores banked cycle time', /^5:0\d$/.test(sprintStart.elapsed) && /⏱ 5:0\d/.test(String(sprintStart.badge)), JSON.stringify(sprintStart));
check('task-total line shows banked + session (25:00)', sprintStart.instanceHidden === false && /Task total: 25:0\d/.test(sprintStart.instance), JSON.stringify(sprintStart));
await evaluate(`document.querySelector('.focus-sprint-btn[data-sprint="10"]').click()`);
await sleep(300);
const sprintState = await evaluate(`(() => {
  const t = active.find(t => t.text === 'Sprint task');
  const btn = document.querySelector('.focus-sprint-btn[data-sprint="10"]');
  return { running: !!t.timerStartedAt, sprintMs: t.sprintTargetMs, target: document.getElementById('focus-target').textContent, barVisible: !document.getElementById('focus-progress').hidden, btnActive: btn.classList.contains('active'), elapsed: document.getElementById('focus-elapsed').textContent };
})()`);
check('🏃 10 min sets sprint target, clock counts down from 10:00, highlights', sprintState.running === true && sprintState.sprintMs === 600e3 && /🏃 10m planned/.test(sprintState.target) && sprintState.barVisible === true && sprintState.btnActive === true && /^9:5\d$/.test(sprintState.elapsed), JSON.stringify(sprintState));
await shot('07b-sprint-focus');
await evaluate(`document.querySelector('.focus-sprint-btn[data-sprint="10"]').click()`); // re-click → clear
await sleep(300);
const sprintCleared = await evaluate(`(() => {
  const t = active.find(t => t.text === 'Sprint task');
  return { sprintMs: t.sprintTargetMs ?? null, btnActive: document.querySelector('.focus-sprint-btn[data-sprint="10"]').classList.contains('active'), elapsed: document.getElementById('focus-elapsed').textContent, barWidth: document.getElementById('focus-progress-fill').style.width, target: document.getElementById('focus-target').textContent };
})()`);
check('re-click clears sprint override, clock resumes at session time', sprintCleared.sprintMs === null && sprintCleared.btnActive === false && /^5:0\d$/.test(sprintCleared.elapsed), JSON.stringify(sprintCleared));
// no sprint → the bar mirrors the details bar: whole instance (20m banked + 5m running) of 30m
check('plain bar reflects the instance total (25m of 30m)', parseFloat(sprintCleared.barWidth) > 80 && parseFloat(sprintCleared.barWidth) <= 100 && !/🏃/.test(sprintCleared.target) && /30m planned/.test(sprintCleared.target), JSON.stringify(sprintCleared));
await evaluate(`document.querySelector('.focus-sprint-btn[data-sprint="10"]').click()`); // set again for the stop check
await sleep(200);
await evaluate(`document.getElementById('focus-stop').click()`);
await sleep(300);
const afterSprintStop = await evaluate(`(() => { const t = active.find(t => t.text === 'Sprint task'); return { sprintMs: t.sprintTargetMs ?? null, sprintStartedAt: t.sprintStartedAt ?? null, sessions: (t.sessions || []).length, bankedMs: t.timeSpentMs || 0 }; })()`);
check('stopping clears sprint fields, banks the full continuous session', afterSprintStop.sprintMs === null && afterSprintStop.sprintStartedAt === null && afterSprintStop.sessions === 1 && afterSprintStop.bankedMs >= 20*60e3 + 5*60e3 - 5000, JSON.stringify(afterSprintStop));

// ── bug sweep: clear all data while a session runs ──
await evaluate(`document.getElementById('settings-btn').click()`);
await sleep(300);
await evaluate(`document.getElementById('clear-data').click()`);
await sleep(300);
const clearConfirm = await evaluate(`document.getElementById('confirm-dialog').open`);
if (clearConfirm) await evaluate(`document.getElementById('confirm-ok').click()`);
await sleep(600);
const afterClear = await evaluate(`({ viewHidden: document.getElementById('focus-view').hidden, activeCount: active.length, buttons: document.querySelectorAll('[data-action="timer-toggle"]').length })`);
check('clearAllData with running session self-heals', afterClear.viewHidden === true && afterClear.activeCount === 0 && afterClear.buttons === 0, JSON.stringify(afterClear));
await shot('08-after-clear');

// ── reload: persisted running session resumes tick ──
await evaluate(`
  (() => {
    document.getElementById('add-btn').click();
    document.getElementById('todo-input').value = 'Persist me';
    document.querySelector('#add-task-dialog button[type="submit"]').click();
    return true;
  })()
`);
await sleep(400);
await evaluate(`document.querySelector('[data-action="timer-toggle"]').click()`);
await sleep(400);
await send('Page.navigate', { url: 'http://localhost:8123/index.html' });
await sleep(1200);
const resumed = await evaluate(`({ running: !!active.find(t => t.timerStartedAt), badge: !!document.querySelector('[data-action="timer-open"]') })`);
check('running session survives reload', resumed.running === true && resumed.badge === true, JSON.stringify(resumed));

// ── export round-trip: timer fields survive export + full import ──
const fs = await import('node:fs');
fs.mkdirSync('/tmp/dl', { recursive: true });
for (const f of fs.readdirSync('/tmp/dl')) fs.unlinkSync(`/tmp/dl/${f}`);
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dl' });
// give the running task a banked session + cycle time so the export has variety
await evaluate(`(async () => { const t = active.find(t => t.timerStartedAt); if (t) { t.sessions = [{ startedAt: Date.now() - 3600e3, ms: 3600e3 }]; t.timeSpentMs = 600e3; await dbPut(t); } return true; })()`);
await evaluate(`document.getElementById('settings-btn').click()`);
await sleep(200);
await evaluate(`document.getElementById('export-data').click()`);
let exported = null;
for (let i = 0; i < 40 && !exported; i++) {
  await sleep(250);
  const f = fs.readdirSync('/tmp/dl').find(f => f.startsWith('todo-app-export-'));
  if (f) exported = JSON.parse(fs.readFileSync(`/tmp/dl/${f}`, 'utf8'));
}
check('export file produced', exported !== null);
const expTodo = exported && exported.todos.find(t => t.text === 'Persist me');
check('export carries timer fields', expTodo && typeof expTodo.timerStartedAt === 'number' && expTodo.timeSpentMs === 600e3 && Array.isArray(expTodo.sessions) && expTodo.sessions.length === 1, JSON.stringify(expTodo && { s: expTodo.sessions, m: expTodo.timeSpentMs }));
// open the focus view so we can also verify a running session resumes after import
await evaluate(`document.getElementById('settings-dialog').close(); document.querySelector('[data-action="timer-open"]').click(); true`);
await sleep(200);
// import the exported file back (full restore)
await evaluate(`document.getElementById('settings-btn').click(); true`);
await sleep(200);
const doc = await send('DOM.getDocument');
const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#import-data' });
await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: [`/tmp/dl/${fs.readdirSync('/tmp/dl').find(f => f.startsWith('todo-app-export-'))}`] });
await sleep(400);
await evaluate(`document.getElementById('confirm-ok').click()`);
await sleep(800);
const afterImport = await evaluate(`(() => {
  const t = active.find(t => t.text === 'Persist me');
  return t ? { sessions: t.sessions.length, ms: t.timeSpentMs, running: !!t.timerStartedAt, viewHidden: document.getElementById('focus-view').hidden } : 'missing';
})()`);
check('full import restores timer fields + running session', afterImport.sessions === 1 && afterImport.ms === 600e3 && afterImport.running === true, JSON.stringify(afterImport));
const badge1 = await evaluate(`document.querySelector('[data-action="timer-open"]')?.textContent || ''`);
await sleep(1300);
const badge2 = await evaluate(`document.querySelector('[data-action="timer-open"]')?.textContent || ''`);
check('tick resumes after import (badge advances)', badge1 !== badge2 && /\d/.test(badge1), `${badge1} -> ${badge2}`);

// ── legacy import: running timer in file, stale focus view must close, tick resumes ──
fs.writeFileSync('/tmp/dl/legacy.json', JSON.stringify({
  active: [{ text: 'Legacy task', createdAt: Date.now(), repeat: '', importance: 'medium', deadline: null, duration: 30, notes: '', subtasks: [], attachments: [], completed: 0, completedAt: null, deleted: 0, deletedAt: null, profileId: 1, timeSpentMs: 600e3, sessions: [{ startedAt: Date.now() - 7200e3, ms: 1200e3 }], timerStartedAt: Date.now() - 600e3 }],
  completed: [], deleted: []
}));
await evaluate(`document.getElementById('settings-btn').click(); true`);
await sleep(200);
const doc2 = await send('DOM.getDocument');
const q2 = await send('DOM.querySelector', { nodeId: doc2.result.root.nodeId, selector: '#import-data' });
await send('DOM.setFileInputFiles', { nodeId: q2.result.nodeId, files: ['/tmp/dl/legacy.json'] });
await sleep(400);
await evaluate(`document.getElementById('confirm-ok').click()`);
await sleep(800);
const afterLegacy = await evaluate(`(() => {
  const t = active.find(t => t.text === 'Legacy task');
  return t ? { running: !!t.timerStartedAt, viewHidden: document.getElementById('focus-view').hidden, badge: document.querySelector('[data-action="timer-open"]')?.textContent || '' } : 'missing';
})()`);
// badge shows the running session clock only: running 10m (banked 10m is details-panel territory)
check('legacy import: running session + stale view closed', afterLegacy.running === true && afterLegacy.viewHidden === true && /⏱ 10:0\d/.test(afterLegacy.badge), JSON.stringify(afterLegacy));
const lb1 = afterLegacy.badge;
await sleep(1300);
const lb2 = await evaluate(`document.querySelector('[data-action="timer-open"]')?.textContent || ''`);
check('legacy import: tick resumes', lb1 !== lb2, `${lb1} -> ${lb2}`);
await shot('10-after-legacy-import');

// ── themes on focus view ──
await evaluate(`document.querySelector('[data-action="timer-open"]').click()`);
await sleep(200);
for (const theme of ['girly', 'gothic', 'farm']) {
  await evaluate(`document.getElementById('settings-btn').click(); document.querySelector('[data-theme="${theme}"]').click(); document.getElementById('settings-dialog').close(); true`);
  await sleep(300);
  await shot(`09-theme-${theme}`);
}

// ── full import: completed overdue by-deadline re-emerges as a fresh cycle ──
// (the re-emergence pass moves it back to active and resets the focus cycle;
// session history survives — documented behaviour, pinned here so it can't
// silently change and look like an import bug again)
fs.writeFileSync('/tmp/dl/overdue.json', JSON.stringify({
  version: 1, type: 'all', exportedAt: new Date().toISOString(),
  profiles: [{ id: 1, name: 'Default' }],
  todos: [{ text: 'Overdue BD', repeat: 'by-deadline', repeatIntervalMs: 7 * 24 * 3600 * 1000, importance: 'high', deadlineStr: '2026-12-20', duration: 30, notes: '', subtasks: [], attachments: [], completed: 1, completedAt: Date.now() - 2 * 86400e3, deleted: 0, deletedAt: null, profileId: 1, nextRepeatDate: Date.now() - 86400e3, timeSpentMs: 40 * 60 * 1000, sessions: [{ startedAt: Date.now() - 3 * 86400e3, ms: 3600e3 }] }]
}));
await evaluate(`document.getElementById('settings-btn').click(); true`);
await sleep(200);
const doc3 = await send('DOM.getDocument');
const q3 = await send('DOM.querySelector', { nodeId: doc3.result.root.nodeId, selector: '#import-data' });
await send('DOM.setFileInputFiles', { nodeId: q3.result.nodeId, files: ['/tmp/dl/overdue.json'] });
await sleep(400);
await evaluate(`document.getElementById('confirm-ok').click()`);
await sleep(800);
const afterOverdue = await evaluate(`(() => {
  const t = active.find(t => t.text === 'Overdue BD');
  const c = completed.find(t => t.text === 'Overdue BD');
  const x = t || c;
  return x ? { bucket: t ? 'active' : 'completed', interval: x.repeatIntervalMs, ms: x.timeSpentMs, sessions: x.sessions.length, nextFuture: x.nextRepeatDate > Date.now() } : 'missing';
})()`);
check('overdue completed by-deadline re-emerges as fresh cycle', afterOverdue.bucket === 'active' && afterOverdue.interval === 7 * 24 * 3600 * 1000 && afterOverdue.ms === 0 && afterOverdue.sessions === 1 && afterOverdue.nextFuture === true, JSON.stringify(afterOverdue));

// ── invalid full backups: no-profile backup refused; unknown-profile tasks skipped ──
await evaluate(`window.__alerts = []; window.alert = (m) => { window.__alerts.push(String(m)); }; true`);
const stateBefore = await evaluate(`active.length + completed.length + deleted.length`);
fs.writeFileSync('/tmp/dl/noprofiles.json', JSON.stringify({ version: 1, type: 'all', todos: [{ text: 'Ghost', profileId: 99, completed: 0, deleted: 0, createdAt: Date.now() }] }));
await evaluate(`document.getElementById('settings-dialog').close(); document.getElementById('settings-btn').click(); true`);
await sleep(200);
const doc4 = await send('DOM.getDocument');
const q4 = await send('DOM.querySelector', { nodeId: doc4.result.root.nodeId, selector: '#import-data' });
await send('DOM.setFileInputFiles', { nodeId: q4.result.nodeId, files: ['/tmp/dl/noprofiles.json'] });
await sleep(400);
await evaluate(`document.getElementById('confirm-ok').click()`);
await sleep(600);
const afterBad = await evaluate(`JSON.stringify({ alerts: window.__alerts, state: active.length + completed.length + deleted.length })`);
const badRes = JSON.parse(afterBad);
check('backup without profiles refused, data intact', badRes.alerts.some(a => /no profiles/i.test(a)) && badRes.state === stateBefore, afterBad);

fs.writeFileSync('/tmp/dl/orphan.json', JSON.stringify({
  version: 1, type: 'all',
  profiles: [{ id: 1, name: 'Default' }],
  todos: [
    { text: 'Valid import', profileId: 1, repeat: '', importance: 'medium', completed: 0, deleted: 0, createdAt: Date.now() },
    { text: 'Ghost', profileId: 99, completed: 0, deleted: 0, createdAt: Date.now() }
  ]
}));
await evaluate(`document.getElementById('settings-dialog').close(); document.getElementById('settings-btn').click(); true`);
await sleep(200);
const doc5 = await send('DOM.getDocument');
const q5 = await send('DOM.querySelector', { nodeId: doc5.result.root.nodeId, selector: '#import-data' });
await send('DOM.setFileInputFiles', { nodeId: q5.result.nodeId, files: ['/tmp/dl/orphan.json'] });
await sleep(400);
await evaluate(`document.getElementById('confirm-ok').click()`);
await sleep(800);
const afterOrphan = await evaluate(`JSON.stringify({ alerts: window.__alerts, texts: active.map(t => t.text), ghost: [...active, ...completed, ...deleted].some(t => t.text === 'Ghost') })`);
const orRes = JSON.parse(afterOrphan);
check('orphan task skipped, valid task imported', orRes.texts.includes('Valid import') && !orRes.ghost && orRes.alerts.some(a => /skipped/.test(a)), afterOrphan);

// ── custom sfx clips ──
// Real (silent) tiny WAV so playback doesn't log decode errors.
const sfxSetup = await evaluate(`(async () => {
  const sampleRate = 8000, samples = 8;
  const buf = new ArrayBuffer(44 + samples * 2);
  const dv = new DataView(buf);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); dv.setUint32(4, 36 + samples * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(32, 2, true); ws(36, 'data');
  dv.setUint32(40, samples * 2, true);
  const file = new File([new Blob([buf], { type: 'audio/wav' })], 'beep.wav', { type: 'audio/wav' });
  await setCustomSfx('complete', file);
  const up = document.querySelector('[data-sfx-upload="complete"]');
  const clear = document.querySelector('[data-sfx-clear="complete"]');
  return {
    label: up.textContent, title: up.title,
    clearShown: !clear.hidden, hasPlayer: Boolean(sfxPlayers.complete),
    stored: (await sfxStoreGetAll()).map(e => e.name),
  };
})()`);
check('custom clip uploaded: UI + store updated',
  sfxSetup.label === 'Replace clip' && sfxSetup.title === 'beep.wav' && sfxSetup.clearShown === true && sfxSetup.hasPlayer === true && sfxSetup.stored.join() === 'beep.wav',
  JSON.stringify(sfxSetup));

// survives reload (initSfxPlayers loads from IndexedDB)
await send('Page.navigate', { url: 'http://localhost:8123/index.html' });
await sleep(1200);
const sfxAfterReload = await evaluate(`({
  hasPlayer: Boolean(sfxPlayers.complete),
  label: document.querySelector('[data-sfx-upload="complete"]').textContent,
  clearShown: !document.querySelector('[data-sfx-clear="complete"]').hidden,
})`);
check('custom clip survives reload', sfxAfterReload.hasPlayer === true && sfxAfterReload.label === 'Replace clip' && sfxAfterReload.clearShown === true, JSON.stringify(sfxAfterReload));

const sfxCleared = await evaluate(`(async () => {
  await clearCustomSfx('complete');
  return {
    hasPlayer: Boolean(sfxPlayers.complete),
    label: document.querySelector('[data-sfx-upload="complete"]').textContent,
    clearShown: !document.querySelector('[data-sfx-clear="complete"]').hidden,
    stored: (await sfxStoreGetAll()).length,
  };
})()`);
check('reset restores synth, store emptied', sfxCleared.hasPlayer === false && sfxCleared.label === 'Upload clip' && sfxCleared.clearShown === false && sfxCleared.stored === 0, JSON.stringify(sfxCleared));

const sfxTune = await evaluate(`(async () => {
  const sampleRate = 8000, samples = 16000; // 2s of silence — long enough to prove cut-off
  const buf = new ArrayBuffer(44 + samples * 2);
  const dv = new DataView(buf);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); dv.setUint32(4, 36 + samples * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(32, 2, true); ws(36, 'data');
  dv.setUint32(40, samples * 2, true);
  await setCustomSfx('complete', new File([new Blob([buf], { type: 'audio/wav' })], 'beep.wav', { type: 'audio/wav' }));
  const vol = document.getElementById('sfx-vol-complete');
  vol.value = 40; vol.dispatchEvent(new Event('input')); vol.dispatchEvent(new Event('change'));
  const dur = document.getElementById('sfx-dur-complete');
  dur.value = '0.5'; dur.dispatchEvent(new Event('change'));
  const p = sfxPref('complete');
  const r = { vol: p.vol, dur: p.dur, playerVol: sfxPlayers.complete.volume, label: document.getElementById('sfx-volval-complete').textContent };
  // cut-off actually pauses the clip early (clip is 2s, cut at 0.5s)
  const cut = await new Promise(res => { setTimeout(() => res(sfxPlayers.complete.paused), 900); });
  r.cutPausedEarly = cut;
  localStorage.removeItem('sfxPrefs');
  await clearCustomSfx('complete');
  return r;
})()`);
check('volume + cut-off prefs stored and applied', sfxTune.vol === 40 && sfxTune.dur === 0.5 && Math.abs(sfxTune.playerVol - 0.4) < 0.001 && sfxTune.label === '40%' && sfxTune.cutPausedEarly === true, JSON.stringify(sfxTune));

// ── errors ──
check('no page/console errors', errors.length === 0, errors.slice(0, 3).join(' | '));

ws.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} FAILURES`);
process.exit(failures ? 1 : 0);
