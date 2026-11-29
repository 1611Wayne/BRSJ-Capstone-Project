// Screen tidy-ups (sample mode): a ready clearance offers Download first; property requests show only their own fields;
// the Staff menu starts with the work; unreached processing steps are folded away; each tab has its own title; a wrong
// address shows the portal's own page.
require('../tests/register-ts.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { mockApplications } = require('../data/mockApplications.ts'), { mockUsers } = require('../data/mockUsers.ts'), { mockFeeSchedules } = require('../data/mockFeeSchedules.ts');
const KEY = 'san-jose-prototype-v2', BASE = process.env.E2E_BASE || 'http://localhost:3100', CHANNEL = process.env.E2E_CHANNEL ?? 'msedge';
const seed = id => ({ users: mockUsers, applications: mockApplications, schedules: mockFeeSchedules, audits: [], notifications: [], currentUserId: id });
let checks = 0; const check = (name, ok, detail = '') => { assert.ok(ok, name + (detail ? ' -> ' + detail : '')); checks++; console.log('PASS ' + name); };
(async () => {
  const browser = await chromium.launch({ ...(CHANNEL ? { channel: CHANNEL } : {}), headless: true });
  try {
    const errors = [];
    const open = async (id, viewport = { width: 1366, height: 800 }) => { const p = await (await browser.newContext({ viewport })).newPage(); p.on('pageerror', e => errors.push(e.message)); await p.addInitScript(([k, v]) => { if (!sessionStorage.getItem(k)) sessionStorage.setItem(k, v); }, [KEY, JSON.stringify(seed(id))]); return p; };
    const title = async (p, expected) => { await p.waitForFunction(t => document.title === t, expected, { timeout: 5000 }).catch(() => {}); return p.title(); };
    const top = async locator => (await locator.boundingBox()).y;

    const r = await open('resident-maria', { width: 390, height: 844 });
    await r.goto(BASE + '/resident/applications/SJ-2026-000125');
    const download = r.getByRole('link', { name: 'Download Clearance', exact: true });
    await download.waitFor();
    check('a ready clearance has one Download button, near the top of a phone screen', await download.count() === 1 && await top(download) < 600, String(await top(download)));
    check('...and the correction form comes after the details', await top(r.getByRole('heading', { name: 'Ask for a correction' })) > await top(r.getByRole('heading', { name: 'Documents' })));
    if (process.env.E2E_SHOTS !== '0') await r.screenshot({ path: path.join(__dirname, 'shots', 'ready-clearance.png') });
    const details = await r.locator('dl.form-grid').first().innerText();
    check('an Electrical request shows no business-only fields', !/Ownership|Property Owner|Employees|Application Type/.test(details), details);
    check('...but keeps Location and Remarks', /Location/.test(details) && /Remarks/.test(details));
    check('the tab title is the request number', await title(r, 'SJ-2026-000125 · San Jose Clearance') === 'SJ-2026-000125 · San Jose Clearance', await r.title());

    const s = await open('staff-maria');
    await s.goto(BASE + '/staff/applications/SJ-2026-000123');
    await s.getByRole('heading', { name: 'Service Processing' }).waitFor();
    const business = await s.locator('dl.form-grid').first().innerText();
    check('a Business request keeps Ownership, Employees and Application Type', /Ownership/.test(business) && /Employees/.test(business) && /Application Type/.test(business), business);
    check('an owner has no empty Property Owner line', !/Property Owner/.test(business));
    const menu = (await s.locator('aside nav a').allInnerTexts()).map(t => t.trim().split('\n')[0]);
    check('the Staff menu starts with the queue and ends with records requests and notifications', menu[1] === 'Applications Queue' && menu.at(-2) === 'Records Requests' && menu.at(-1) === 'Notifications', menu.join(', '));
    const table = s.getByRole('heading', { name: 'Service Processing' }).locator('..').locator('table');
    check('the processing table has no empty rows', !(await table.innerText()).includes('—'), await table.innerText());
    await s.getByText(/Not recorded yet \(\d+\)/).click();
    check('the steps not reached are one click away', await s.getByText('Assessment Time', { exact: false }).first().isVisible());
    await s.locator('aside').getByRole('link', { name: /OR Logs/ }).click();
    await s.waitForURL('**/staff/or-logs');
    check('moving to another page renames the tab', await title(s, 'OR logs · San Jose Clearance') === 'OR logs · San Jose Clearance', await s.title());
    await s.goto(BASE + '/staff/reports/daily-or');
    check('a report page has its own title', await title(s, 'Daily OR summary · San Jose Clearance') === 'Daily OR summary · San Jose Clearance', await s.title());

    const pub = await open(null);
    await pub.goto(BASE + '/');
    check('the home page keeps the full portal name', await title(pub, 'Barangay San Jose Clearance Portal') === 'Barangay San Jose Clearance Portal', await pub.title());
    const response = await pub.goto(BASE + '/no-such-page');
    await pub.getByRole('heading', { name: 'Page not found' }).waitFor();
    check('a wrong address shows the portal’s own page, still answering 404', response.status() === 404);
    await pub.getByRole('link', { name: 'Go to the home page' }).click();
    await pub.waitForURL(BASE + '/');
    check('...with a way back home', new URL(pub.url()).pathname === '/');
    check('no page errors', errors.length === 0, errors.join(' | '));
    console.log(`\n${checks}/${checks} checks passed`);
  } catch (e) { console.error('SCRIPT ERROR ' + e.message); process.exitCode = 1; } finally { await browser.close(); }
})();
