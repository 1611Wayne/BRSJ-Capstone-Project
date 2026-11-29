// Phone layout (sample mode): request lists are cards with nothing hidden, fee amounts are on screen, no page scrolls
// sideways; a computer screen still shows the table.
require('../tests/register-ts.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { mockApplications } = require('../data/mockApplications.ts'), { mockUsers } = require('../data/mockUsers.ts'), { mockFeeSchedules } = require('../data/mockFeeSchedules.ts');
const KEY = 'san-jose-prototype-v2', BASE = process.env.E2E_BASE || 'http://localhost:3100', CHANNEL = process.env.E2E_CHANNEL ?? 'msedge';
const seed = id => ({ users: mockUsers, applications: mockApplications, schedules: mockFeeSchedules, audits: [], notifications: [], currentUserId: id });
let checks = 0; const check = (name, ok, detail = '') => { assert.ok(ok, name + (detail ? ' -> ' + detail : '')); checks++; console.log('PASS ' + name); };
// Every visible piece of these elements must lie inside the screen.
const offScreen = (page, selector) => page.evaluate(s => [...document.querySelectorAll(s)].filter(e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && (r.left < -1 || r.right > window.innerWidth + 1); }).map(e => e.textContent.trim().slice(0, 30)), selector);
const sideways = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
(async () => {
  const browser = await chromium.launch({ ...(CHANNEL ? { channel: CHANNEL } : {}), headless: true });
  try {
    const errors = [];
    const open = async (id, width = 390) => { const p = await (await browser.newContext({ viewport: { width, height: 844 } })).newPage(); p.on('pageerror', e => errors.push(e.message)); await p.addInitScript(([k, v]) => { if (!sessionStorage.getItem(k)) sessionStorage.setItem(k, v); }, [KEY, JSON.stringify(seed(id))]); return p; };
    const shot = (p, name) => process.env.E2E_SHOTS === '0' ? null : p.screenshot({ path: path.join(__dirname, 'shots', name + '.png'), fullPage: true });

    for (const width of [390, 320]) {
      for (const [who, url] of [['resident-maria', '/resident/dashboard'], ['resident-maria', '/resident/applications'], ['staff-maria', '/staff/dashboard'], ['staff-maria', '/staff/applications'], ['admin', '/admin/transactions'], ['admin', '/admin/transaction-reversion']]) {
        const p = await open(who, width);
        await p.goto(BASE + url);
        await p.locator('table.card-rows tbody tr').first().waitFor();
        const hidden = await offScreen(p, 'table.card-rows td, table.card-rows td a, table.card-rows td button');
        check(`${width}px ${url}: every part of each card is on screen, and the page does not scroll sideways`, !hidden.length && await sideways(p) <= 1, hidden.join(' | ') + ' sideways ' + await sideways(p));
        if (width === 390) await shot(p, 'phone' + url.replace(/\//g, '-'));
        await p.context().close();
      }
      for (const [who, url] of [['staff-maria', '/staff/assessment/SJ-2026-000123'], ['resident-maria', '/resident/applications/SJ-2026-000125'], ['staff-maria', '/staff/applications/SJ-2026-000125'], ['resident-maria', '/resident/apply/pre-assessment?ref=SJ-2026-000126']]) {
        const p = await open(who, width);
        await p.goto(BASE + url);
        if (url.includes('assessment/SJ')) await p.getByLabel('Classification / Scale *').or(p.getByLabel('Classification / Scale')).first().selectOption({ index: 1 });
        await p.locator('table.fit-table tbody tr').first().waitFor();
        const hidden = await offScreen(p, 'table.fit-table td, table.fit-table input, table.card-rows td');
        check(`${width}px ${url.split('?')[0]}: the fee amounts are on screen and the page does not scroll sideways`, !hidden.length && await sideways(p) <= 1, hidden.join(' | ') + ' sideways ' + await sideways(p));
        if (width === 390) await shot(p, 'phone' + url.split('?')[0].replace(/\//g, '-'));
        await p.context().close();
      }
    }

    const s = await open('staff-maria');
    await s.goto(BASE + '/staff/applications');
    const card = s.getByRole('row').filter({ hasText: 'SJ-2026-000124' });
    await card.waitFor();
    check('a card shows the status, applicant, waiting time and its action', /Awaiting OR/.test(await card.innerText()) && /Juan Dela Cruz/.test(await card.innerText()) && /on Applicant/.test(await card.innerText()) && await card.getByRole('link', { name: 'Upload Receipt for Applicant' }).isVisible(), await card.innerText());
    await card.getByRole('link', { name: 'Upload Receipt for Applicant' }).click();
    await s.waitForURL('**/staff/or-entry?ref=SJ-2026-000124');
    check('the action button opens its screen', true);

    const desk = await open('staff-maria', 1366);
    await desk.goto(BASE + '/staff/applications');
    await desk.getByRole('columnheader', { name: 'Status' }).waitFor();
    check('a computer still shows the table with its column headings', await desk.locator('table.request-cards').evaluate(t => getComputedStyle(t).display === 'table') && await desk.getByRole('columnheader', { name: 'Action' }).isVisible());
    check('no page errors', errors.length === 0, errors.join(' | '));
    console.log(`\n${checks}/${checks} checks passed`);
  } catch (e) { console.error('SCRIPT ERROR ' + e.message); process.exitCode = 1; } finally { await browser.close(); }
})();
