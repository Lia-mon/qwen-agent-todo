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

// ── start the timer → focus view opens ──
await evaluate(`document.querySelector('[data-action="timer-toggle"]').click()`);
await sleep(400);
const fieldsAfterStart = await evaluate(`({ started: typeof active[0].timerStartedAt === 'number' })`);
check('timer fields initialised on start', fieldsAfterStart.started === true);
const focusState = await evaluate(`(() => {
  const v = document.getElementById('focus-view');
  return { shown: !v.hidden, name: document.getElementById('focus-name').textContent, elapsed: document.getElementById('focus-elapsed').textContent, target: document.getElementById('focus-target').textContent };
})()`);
check('focus view opens on Start', focusState.shown === true, JSON.stringify(focusState));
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
await sleep(300);
await send('Page.navigate', { url: 'http://localhost:8123/index.html' });
await sleep(1200);
const resumed = await evaluate(`({ running: !!active.find(t => t.timerStartedAt), badge: !!document.querySelector('[data-action="timer-open"]') })`);
check('running session survives reload', resumed.running === true && resumed.badge === true, JSON.stringify(resumed));

// ── themes on focus view ──
await evaluate(`document.querySelector('[data-action="timer-open"]').click()`);
await sleep(200);
for (const theme of ['girly', 'gothic', 'farm']) {
  await evaluate(`document.getElementById('settings-btn').click(); document.querySelector('[data-theme="${theme}"]').click(); document.getElementById('settings-dialog').close(); true`);
  await sleep(300);
  await shot(`09-theme-${theme}`);
}

// ── errors ──
check('no page/console errors', errors.length === 0, errors.slice(0, 3).join(' | '));

ws.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} FAILURES`);
process.exit(failures ? 1 : 0);
