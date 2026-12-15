// Quick harness: extract the pure repeat logic from app.js and test it.
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');

function between(a, b) {
  const i = src.indexOf(a);
  const j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error('anchor not found: ' + JSON.stringify(a));
  return src.slice(i, j);
}

// Regions: INTERVAL_UNITS + formatInterval, then nextCrossMoment..syncNextRepeatDate, crossesCount
const unitsAndFmt = between('/** Units for humanizing', '// ── Urgency Calculation');
const crossMoment = between('function nextCrossMoment', '/**\n * Counts the fixed crosses');
const crossesCountSrc = between('function crossesCount', '/**\n * Sets (or deletes) `nextRepeatDate`');
const syncSrc = between('function syncNextRepeatDate', '/**\n * Processes repeatable tasks');

(0, eval)(unitsAndFmt + '\n' + crossMoment + '\n' + crossesCountSrc + '\n' + syncSrc);

const D = 24 * 3600 * 1000;
let pass = 0, fail = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) pass++; else { fail++; console.log(`FAIL ${name}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`); }
}

// formatInterval
check('fmt 3d5h', formatInterval(3 * D + 5 * 3600 * 1000), '3d 5h');
check('fmt 1mo12d', formatInterval(42 * D), '1mo 12d'); // no weeks: months fall straight to days
check('fmt 12d', formatInterval(12 * D), '12d');
check('fmt 45m', formatInterval(45 * 60 * 1000), '45m');
check('fmt 90min', formatInterval(90 * 60 * 1000), '1h 30m');
check('fmt 0', formatInterval(0), '0s');
check('fmt 2y', formatInterval(730 * D), '2y');
// Round up when within 10% of a whole larger unit
check('fmt round 3d23h', formatInterval(3 * D + 23 * 3600 * 1000), '4d');
check('fmt round 23h50m', formatInterval(23 * 3600 * 1000 + 50 * 60 * 1000), '1d');
check('fmt round 58m', formatInterval(58 * 60 * 1000), '1h');
check('fmt round 1mo29d', formatInterval(59 * D), '2mo');
check('fmt no round 45m', formatInterval(45 * 60 * 1000), '45m'); // 25% short of 1h
check('fmt no round 3d5h', formatInterval(3 * D + 5 * 3600 * 1000), '3d 5h');

// crossesCount for by-deadline (stored moment counts as one cross)
const now = Date.UTC(2024, 5, 15, 12);
check('bydl exact 1 period', crossesCount('by-deadline', now - 2 * D, now, 2 * D), 2);
check('bydl just past', crossesCount('by-deadline', now - 2 * D - 1, now, 2 * D), 2); // stored moment + one boundary already crossed
check('bydl 5 periods', crossesCount('by-deadline', now - 10 * D, now, 2 * D), 6);
check('bydl no interval', crossesCount('by-deadline', now - D, now, 0), null);
check('bydl now==last', crossesCount('by-deadline', now, now, D), 1);

// syncNextRepeatDate for by-deadline
const t1 = { repeat: 'by-deadline', repeatIntervalMs: 3 * D };
syncNextRepeatDate(t1, now);
check('sync bydl', t1.nextRepeatDate, now + 3 * D);
const t2 = { repeat: 'by-deadline' };
syncNextRepeatDate(t2, now);
check('sync bydl no interval deletes', 'nextRepeatDate' in t2, false);
const t3 = { repeat: 'daily' };
syncNextRepeatDate(t3, now);
check('sync daily still works', typeof t3.nextRepeatDate, 'number');

// regression: fixed schedules unaffected
check('daily crosses', crossesCount('daily', now - 3 * D, now), 4);
check('weekly crosses', crossesCount('weekly', now - 7 * D, now), 2);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
