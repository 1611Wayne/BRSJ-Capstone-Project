// Deleting files and accounts (lib/fileRemoval.ts, lib/server/fileRemoval.ts and the routes that drop old files), on an
// in-memory stand-in for the database and Storage. The real database's links are checked separately (QA tests/database).
require('./register-ts.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const NOW = '2026-11-30T00:00:00.000Z';
const hoursAgo = h => new Date(Date.parse(NOW) - h * 3600000).toISOString();

function fakeDb() {
  const world = { tables: {}, files: { 'application-documents': {}, 'receipt-photos': {}, 'valid-ids': {} }, fail: {}, deletedUsers: [], order: [] };
  const rows = name => (world.tables[name] ??= []);
  const from = table => {
    let filters = [], op = 'select', values, range, max;
    const match = () => rows(table).filter(r => filters.every(f => f(r)));
    const run = () => {
      if (world.fail[table + ':' + op]) return { data: null, error: { message: 'database refused' } };
      let data = match();
      if (op === 'delete') { world.order.push('delete ' + table); world.tables[table] = rows(table).filter(r => !data.includes(r)); }
      if (op === 'update') data.forEach(r => Object.assign(r, values));
      if (op === 'insert' || op === 'upsert') { world.order.push(op + ' ' + table); data = [].concat(values); if (op === 'insert') rows(table).push(...data); }
      if (range) data = data.slice(range[0], range[1] + 1);
      if (max !== undefined) data = data.slice(0, max);
      return { data, error: null, count: data.length };
    };
    const q = {
      select: () => q, order: () => q,
      eq: (c, v) => (filters.push(r => r[c] === v), q), neq: (c, v) => (filters.push(r => r[c] !== v), q),
      in: (c, v) => (filters.push(r => v.includes(r[c])), q), lt: (c, v) => (filters.push(r => r[c] < v), q),
      is: (c, v) => (filters.push(r => (r[c] ?? null) === v), q),
      not: (c, operator) => { if (operator === 'is') filters.push(r => (r[c] ?? null) !== null); return q; },
      range: (a, b) => (range = [a, b], q), limit: n => (max = n, q),
      delete: () => (op = 'delete', q), update: v => (op = 'update', values = v, q), insert: v => (op = 'insert', values = v, q), upsert: v => (op = 'upsert', values = v, q),
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      single: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    };
    return q;
  };
  const storage = { from: bucket => ({
    async list(folder, options = {}) {
      const seen = new Map();
      for (const [path, createdAt] of Object.entries(world.files[bucket])) {
        if (folder && !path.startsWith(folder + '/')) continue;
        const [name, ...rest] = (folder ? path.slice(folder.length + 1) : path).split('/');
        seen.set(name, rest.length ? { name, id: null } : { name, id: path, created_at: createdAt, metadata: { size: 100, mimetype: 'image/jpeg' } });
      }
      const all = [...seen.values()].filter(e => !options.search || e.name.includes(options.search));
      return { data: all.slice(options.offset ?? 0, (options.offset ?? 0) + (options.limit ?? 100)), error: null };
    },
    async remove(paths) {
      if (world.fail['storage:' + bucket]) return { data: null, error: { message: 'storage refused' } };
      world.order.push('remove ' + bucket);
      paths.forEach(p => delete world.files[bucket][p]);
      return { data: paths.map(name => ({ name })), error: null };
    },
  }) };
  const auth = { admin: { async deleteUser(id) { world.order.push('deleteUser'); world.deletedUsers.push(id); return { error: null }; } } };
  return { world, db: { from, storage, auth }, rows };
}
const paths = (world, bucket) => Object.keys(world.files[bucket]).sort();

let current = fakeDb(), actor = { id: 'admin-1', role: 'admin', firstName: 'Ada', lastName: 'Admin', status: 'Active' };
const db = { from: t => current.db.from(t), storage: { from: b => current.db.storage.from(b) }, get auth() { return current.db.auth; } };
const load = Module._load;
let server, rules, workflowRoute, applicationsRoute, deleteRoute, leftoverRoute;
try {
  Module._load = function (request, parent, ...rest) {
    if (request === 'server-only') return {};
    if (request === '@/lib/server/currentUser') return { currentUser: async () => ({ user: actor }) };
    if (request === '@/lib/supabase/server') return { supabaseAdmin: () => db };
    if (request === '@/lib/server/persist') return { loadUnreadNotifications: async () => [], persistAudits: async () => {}, persistNotifications: async () => {} };
    if (request === '@/lib/server/teamNotifications') return { persistTeamNotice: async () => {} };
    return load.call(this, request, parent, ...rest);
  };
  rules = require('../lib/fileRemoval.ts');
  server = require('../lib/server/fileRemoval.ts');
  workflowRoute = require('../app/api/workflow/route.ts');
  applicationsRoute = require('../app/api/applications/route.ts');
  deleteRoute = require('../app/api/admin/delete-account/route.ts');
  leftoverRoute = require('../app/api/admin/leftover-files/route.ts');
} finally { Module._load = load; }
const post = (route, body) => route.POST(new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const admin = { id: 'admin-1', role: 'admin' };

test('rules: replaced paths, draft age, leftovers and the account blocker', () => {
  assert.deepEqual(rules.replacedPaths(['1/a', '1/b', null, '1/b'], ['1/a', '1/c']), ['1/b']);
  assert.deepEqual(rules.replacedPaths(['1/a'], ['1/a']), []);
  assert.equal(rules.draftCutoff(NOW), '2026-10-31T00:00:00.000Z');
  const stored = [['used', hoursAgo(100)], ['old', hoursAgo(25)], ['fresh', hoursAgo(23)], ['undated', '']].map(([path, createdAt]) => ({ bucket: 'valid-ids', path, createdAt }));
  assert.deepEqual(rules.leftoverFiles(stored, new Set(['valid-ids/used']), NOW).map(f => f.path), ['old']);
  const clean = { reference: 'SJ-1', hasClearance: false, hasOr: false };
  assert.equal(rules.accountRemovalBlocker('resident', [clean]), '');
  assert.match(rules.accountRemovalBlocker('staff', []), /Only resident/);
  assert.match(rules.accountRemovalBlocker('resident', [], true), /Staff or Admin/);
  assert.match(rules.accountRemovalBlocker('resident', [clean, { ...clean, reference: 'SJ-2', hasClearance: true }]), /SJ-2/);
  assert.match(rules.accountRemovalBlocker('resident', [{ ...clean, hasOr: true }]), /SJ-1/);
});

function seedFiles() {
  current = fakeDb();
  const { world, rows } = current;
  rows('profiles').push({ id: 'res-1', role: 'resident', first_name: 'Test', last_name: 'Person', valid_id_path: 'res-1/id.jpg' }, { id: 'res-2', role: 'resident', first_name: 'Other', last_name: 'Person', valid_id_path: 'res-2/id.jpg' });
  rows('applications').push(
    { id: 1, resident_id: 'res-1', reference_no: 'SJ-1', status: 'Pending Assessment', updated_at: hoursAgo(1), clearances: null, official_receipts: null },
    { id: 2, resident_id: 'res-2', reference_no: 'SJ-2', status: 'Closed - Cleared', updated_at: hoursAgo(1000), clearances: { application_id: 2 }, official_receipts: { or_number: '26612345' } });
  rows('application_documents').push({ id: 1, application_id: 1, storage_path: '1/doc.jpg' }, { id: 2, application_id: 2, storage_path: '2/doc.jpg' });
  rows('official_receipts').push({ id: 1, application_id: 2, receipt_photo_path: '2/or.jpg' });
  world.files['valid-ids'] = { 'res-1/id.jpg': hoursAgo(50), 'res-1/older.jpg': hoursAgo(60), 'res-2/id.jpg': hoursAgo(50) };
  world.files['application-documents'] = { '1/doc.jpg': hoursAgo(50), '1/replaced.jpg': hoursAgo(50), '1/uploading.jpg': hoursAgo(1), '2/doc.jpg': hoursAgo(50) };
  world.files['receipt-photos'] = { '2/or.jpg': hoursAgo(50) };
  return current;
}

test('leftover sweep: only files nothing points to and older than a day; recorded before deleting', async () => {
  const { world, rows } = seedFiles();
  const found = await server.findLeftovers(db, NOW);
  assert.deepEqual(found.map(f => f.bucket + '/' + f.path).sort(), ['application-documents/1/replaced.jpg', 'valid-ids/res-1/older.jpg']);
  assert.equal((await server.removeLeftovers(db, admin, NOW, 5)).ok, false);   // the preview no longer matches
  const done = await server.removeLeftovers(db, admin, NOW, 2);
  assert.deepEqual([done.ok, done.removed, done.failed], [true, 2, 0]);
  assert.equal(rows('audit_logs')[0].action, 'leftover_files_removed');
  assert.ok(world.order.indexOf('insert audit_logs') < world.order.findIndex(o => o.startsWith('remove')));
  assert.deepEqual(paths(world, 'application-documents'), ['1/doc.jpg', '1/uploading.jpg', '2/doc.jpg']);
  assert.deepEqual(paths(world, 'valid-ids'), ['res-1/id.jpg', 'res-2/id.jpg']);
  assert.deepEqual(paths(world, 'receipt-photos'), ['2/or.jpg']);
});

test('leftover sweep deletes nothing when the list of files in use cannot be read, or cannot be recorded', async () => {
  const { world } = seedFiles();
  world.fail['application_documents:select'] = true;
  await assert.rejects(() => server.removeLeftovers(db, admin, NOW, 2), /Nothing was removed/);
  delete world.fail['application_documents:select'];
  world.fail['audit_logs:insert'] = true;
  assert.equal((await server.removeLeftovers(db, admin, NOW, 2)).ok, false);
  assert.equal(paths(world, 'application-documents').length, 4);
  assert.equal(paths(world, 'valid-ids').length, 3);
});

test('drafts not edited for 30 days go with their files; newer drafts and submitted requests stay', async () => {
  const { world, rows } = seedFiles();
  rows('applications').push(
    { id: 3, resident_id: 'res-1', reference_no: 'SJ-3', status: 'Draft', updated_at: hoursAgo(31 * 24) },
    { id: 4, resident_id: 'res-1', reference_no: 'SJ-4', status: 'Draft', updated_at: hoursAgo(29 * 24) });
  Object.assign(world.files['application-documents'], { '3/a.jpg': hoursAgo(800), '4/b.jpg': hoursAgo(700) });
  const done = await server.removeStaleDrafts(db, NOW);
  assert.deepEqual(done, { removed: 1, files: 1, failed: 0 });
  assert.deepEqual(rows('applications').map(a => a.id).sort(), [1, 2, 4]);
  assert.ok(!('3/a.jpg' in world.files['application-documents']) && '4/b.jpg' in world.files['application-documents'] && '2/doc.jpg' in world.files['application-documents']);
  assert.deepEqual(rows('audit_logs')[0].new_value.drafts, ['SJ-3']);
  assert.deepEqual(await server.removeStaleDrafts(db, NOW), { removed: 0, files: 0, failed: 0 });
});

test('Admin deletes a resident account with its requests and every file of theirs, and nobody else’s', async () => {
  const { world, rows } = seedFiles();
  const done = await server.removeResidentAccount(db, 'res-1', admin, 'test registration with a real ID');
  assert.equal(done.ok, true, done.error);
  assert.deepEqual(paths(world, 'valid-ids'), ['res-2/id.jpg']);
  assert.deepEqual(paths(world, 'application-documents'), ['2/doc.jpg']);
  assert.deepEqual(rows('applications').map(a => a.id), [2]);
  assert.deepEqual(world.deletedUsers, ['res-1']);
  const entry = rows('audit_logs')[0];
  assert.equal(entry.action, 'resident_account_deleted');
  assert.ok(!JSON.stringify(entry).includes('Person'), 'the name is not written to the audit log, which cannot be erased');
});

test('an account with an issued clearance, or one that worked as Staff, is not deleted', async () => {
  const { world, rows } = seedFiles();
  const held = await server.removeResidentAccount(db, 'res-2', admin, 'x');
  assert.deepEqual([held.ok, held.status], [false, 409]);
  rows('audit_logs').push({ id: 9, user_id: 'res-1', role: 'staff' });
  assert.match((await server.removeResidentAccount(db, 'res-1', admin, 'x')).error, /Staff or Admin/);
  assert.equal(paths(world, 'valid-ids').length, 3);
  assert.deepEqual(world.deletedUsers, []);
});

test('if a file cannot be deleted the account and its requests stay, so it can be tried again', async () => {
  const { world, rows } = seedFiles();
  world.fail['storage:valid-ids'] = true;
  const done = await server.removeResidentAccount(db, 'res-1', admin, 'x');
  assert.equal(done.ok, false);
  assert.deepEqual(rows('applications').map(a => a.id), [1, 2]);
  assert.deepEqual(world.deletedUsers, []);
});

test('the delete and sweep routes are for Admin only and need a reason and the typed word', async () => {
  const { world } = seedFiles();
  const id = '11111111-1111-1111-1111-111111111111';
  for (const role of ['staff', 'resident']) {
    actor = { ...actor, role };
    assert.equal((await post(deleteRoute, { action: 'delete', residentId: id, reason: 'x', confirm: 'DELETE' })).status, 403);
    assert.equal((await post(leftoverRoute, { action: 'remove', expected: 2 })).status, 403);
  }
  actor = { ...actor, role: 'admin' };
  assert.equal((await post(deleteRoute, { action: 'delete', residentId: id, reason: ' ', confirm: 'DELETE' })).status, 400);
  assert.equal((await post(deleteRoute, { action: 'delete', residentId: id, reason: 'x', confirm: 'delete' })).status, 400);
  assert.equal((await post(deleteRoute, { action: 'delete', residentId: 'res-1', reason: 'x', confirm: 'DELETE' })).status, 400);
  assert.equal((await post(deleteRoute, { action: 'preview', residentId: id })).status, 404);
  assert.deepEqual(world.deletedUsers, []);
});

test('replacing a flagged document deletes the old file once the new one is saved', async () => {
  current = fakeDb();
  const { world, rows } = current;
  const document = { requirement_name: 'Valid ID of Owner', storage_path: '1/old.jpg', original_filename: 'old.jpg', mime_type: 'image/jpeg', file_size: 100, verification_status: 'Needs Replacement' };
  rows('applications').push({ id: 1, reference_no: 'SJ-1', resident_id: 'res-1', applicant_name: 'Maria Clara', status: 'Pending Assessment', date_requested: NOW, clearance_types: { name: 'Business Clearance' }, application_documents: [document] });
  rows('application_documents').push({ application_id: 1, ...document });
  world.files['application-documents'] = { '1/old.jpg': NOW, '1/new.jpg': NOW, '1/other.jpg': NOW };
  actor = { id: 'res-1', role: 'resident', firstName: 'Maria', lastName: 'Clara', status: 'Active' };
  const command = { type: 'replaceDocument', reference: 'SJ-1', document: { requirement: 'Valid ID of Owner', name: 'new.jpg', size: 100, type: 'image/jpeg', status: 'Pending Review', path: '1/new.jpg' } };
  world.fail['application_documents:update'] = true;
  assert.equal((await post(workflowRoute, { command })).status, 500);
  assert.ok('1/old.jpg' in world.files['application-documents'], 'kept when the new one could not be saved');
  delete world.fail['application_documents:update'];
  const response = await post(workflowRoute, { command });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  assert.deepEqual(paths(world, 'application-documents'), ['1/new.jpg', '1/other.jpg']);
});

test('saving a draft again deletes the files it no longer uses and keeps the ones it still does', async () => {
  current = fakeDb();
  const { world, rows } = current;
  const doc = (requirement_name, storage_path) => ({ application_id: 1, requirement_name, storage_path, original_filename: storage_path, mime_type: 'image/jpeg', file_size: 100, verification_status: 'Pending Review' });
  const documents = [doc('Valid ID of Owner', '1/id.jpg'), doc('Picture of Establishment / Business', '1/old-photo.jpg'), doc('DTI / SEC Document', '1/dti.jpg')];
  rows('clearance_types').push({ id: 1, name: 'Business Clearance', active: true });
  rows('applications').push({ id: 1, reference_no: 'SJ-1', resident_id: 'res-1', applicant_name: 'Maria Clara', status: 'Draft', date_requested: NOW, clearance_types: { name: 'Business Clearance' }, application_documents: documents });
  rows('application_documents').push(...documents.map(d => ({ ...d })));
  world.files['application-documents'] = { '1/id.jpg': NOW, '1/old-photo.jpg': NOW, '1/new-photo.jpg': NOW, '1/dti.jpg': NOW, '2/someone-else.jpg': NOW };
  actor = { id: 'res-1', role: 'resident', firstName: 'Maria', lastName: 'Clara', status: 'Active', address: 'San Jose', contact: '09123456789' };
  const sent = (requirement, path) => ({ requirement, path, name: path, size: 100, type: 'image/jpeg' });
  const application = { residentId: 'res-1', applicant: 'Maria Clara', address: 'San Jose', contact: '09123456789', purpose: 'Test', clearanceType: 'Business Clearance', applicationType: 'New Application', ownership: 'Owner', businessName: 'Shop', businessLocation: 'San Jose', initialOperation: '', propertyOwner: '', businessContact: '', certified: false, documents: [] };
  // The ID stays, the photo is replaced, the DTI document is dropped.
  const response = await post(applicationsRoute, { reference: 'SJ-1', draft: true, application, documents: [sent('Valid ID of Owner', '1/id.jpg'), sent('Picture of Establishment / Business', '1/new-photo.jpg')] });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  assert.deepEqual(paths(world, 'application-documents'), ['1/id.jpg', '1/new-photo.jpg', '2/someone-else.jpg']);
});

test('a receipt photo uploaded again replaces the old photo', async () => {
  current = fakeDb();
  const { world, rows } = current;
  rows('applications').push({ id: 1, reference_no: 'SJ-1', resident_id: 'res-1', applicant_name: 'Maria Clara', status: 'Awaiting OR', date_requested: NOW, clearance_types: { name: 'Business Clearance' }, application_documents: [],
    assessments: { total_amount: 100, assessed_at: NOW, assessment_items: [] }, official_receipts: { receipt_photo_path: '1/first.jpg', receipt_photo_filename: 'first.jpg', receipt_photo_mime_type: 'image/jpeg', receipt_photo_size: 100 } });
  world.files['receipt-photos'] = { '1/first.jpg': NOW, '1/second.jpg': NOW };
  actor = { id: 'res-1', role: 'resident', firstName: 'Maria', lastName: 'Clara', status: 'Active' };
  const response = await post(workflowRoute, { command: { type: 'receiptPhoto', reference: 'SJ-1', photo: { requirement: 'Official Receipt', name: 'second.jpg', size: 100, type: 'image/jpeg', status: 'Pending Review', path: '1/second.jpg' } } });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  assert.deepEqual(paths(world, 'receipt-photos'), ['1/second.jpg']);
});
