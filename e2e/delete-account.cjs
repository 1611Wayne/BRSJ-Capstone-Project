// Delete Account and the leftover / draft notices (sample mode). The real deletion is in tests/file-removal.test.cjs.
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
    const a = await open('admin');
    await a.goto(BASE + '/admin/users');
    const row = name => a.getByRole('row').filter({ hasText: name });
    await row('Maria Clara').getByRole('button', { name: 'Delete', exact: true }).click();
    const dialog = a.getByRole('dialog');
    await dialog.getByText('issued clearance').waitFor();
    check('an account with an issued clearance cannot be deleted, and the reason is shown', await dialog.getByRole('button', { name: 'Delete Permanently' }).count() === 0 && /SJ-2026-000125/.test(await dialog.innerText()));
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();

    await row('Juan Dela Cruz').getByRole('button', { name: 'Delete', exact: true }).click();
    await dialog.getByText('cannot be undone').waitFor();
    check('the dialog lists what goes with the account', /1 request\(s\): SJ-2026-000124/.test(await dialog.innerText()));
    const remove = dialog.getByRole('button', { name: 'Delete Permanently' });
    check('Delete Permanently waits for a reason and the typed word', await remove.isDisabled());
    await dialog.getByLabel('Reason *').fill('test registration with a real ID');
    await dialog.getByLabel('Type DELETE to confirm *').fill('delete');
    check('...the word must be typed exactly', await remove.isDisabled());
    await dialog.getByLabel('Type DELETE to confirm *').fill('DELETE');
    if (process.env.E2E_SHOTS !== '0') await a.screenshot({ path: path.join(__dirname, 'shots', 'delete-account.png') });
    await remove.click();
    await a.getByText('Juan Dela Cruz was deleted.').waitFor();
    check('the account leaves the list; the others stay', await row('Juan Dela Cruz').count() === 0 && await row('Maria Clara').count() === 1);
    await a.getByRole('tab', { name: 'Staff' }).click();
    check('Staff accounts have no Delete', await a.getByRole('button', { name: 'Delete', exact: true }).count() === 0);

    await a.goto(BASE + '/admin/reports');
    check('Reports shows the Leftover Files card, off in sample mode', await a.getByRole('heading', { name: 'Leftover Files' }).isVisible() && await a.getByRole('button', { name: 'Not available in sample mode' }).count() >= 2);

    const r = await open('resident-maria', { width: 390, height: 844 });
    await r.goto(BASE + '/resident/apply');
    await r.getByText('A draft not edited for 30 days is deleted').waitFor();
    check('the application form says unfinished drafts are deleted after 30 days', true);
    check('phone: no sideways scroll', await r.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check('no page errors', errors.length === 0, errors.join(' | '));
    console.log(`\n${checks}/${checks} checks passed`);
  } catch (e) { console.error('SCRIPT ERROR ' + e.message); process.exitCode = 1; } finally { await browser.close(); }
})();
