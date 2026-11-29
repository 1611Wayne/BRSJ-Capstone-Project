import 'server-only';
import type { supabaseAdmin } from '@/lib/supabase/server';
import { DRAFT_DAYS, FILE_BUCKETS, accountRemovalBlocker, draftCutoff, leftoverFiles, type AccountRequest, type StoredFile } from '@/lib/fileRemoval';

type Db = ReturnType<typeof supabaseAdmin>;
type Actor = { id: string; role: string };
type Files = Record<string, string[]>;   // bucket -> paths
const PAGE = 1000, BATCH = 100;
const one = <T>(value: T | T[] | null | undefined): T | undefined => Array.isArray(value) ? value[0] : value ?? undefined;
const count = (files: Files) => Object.values(files).reduce((sum, paths) => sum + paths.length, 0);

async function deleteFiles(db: Db, bucket: string, paths: string[]): Promise<number> {
  let failed = 0;
  for (let i = 0; i < paths.length; i += BATCH) {
    const batch = paths.slice(i, i + BATCH);
    const { error } = await db.storage.from(bucket).remove(batch);
    if (error) failed += batch.length;
  }
  return failed;
}

// Right after a save that stopped pointing to these files. It never fails the save: a file it cannot delete is no longer
// referenced, so the leftover sweep finds it later.
export async function discardFiles(db: Db, bucket: string, paths: string[]) {
  if (!paths.length) return;
  try {
    const failed = await deleteFiles(db, bucket, paths);
    if (failed) console.error(`Could not delete ${failed} replaced file(s) in ${bucket}.`);
  } catch (e) { console.error('Could not delete replaced files: ' + (e as Error).message); }
}

// Every file under one folder of a bucket ('' = the whole bucket).
async function listFolder(db: Db, bucket: string, folder: string): Promise<StoredFile[]> {
  const out: StoredFile[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db.storage.from(bucket).list(folder, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`Could not list the files in ${bucket}.`);
    for (const entry of data ?? []) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (!entry.id) out.push(...await listFolder(db, bucket, path));   // a folder has no id
      else out.push({ bucket, path, createdAt: entry.created_at ?? '' });
    }
    if ((data?.length ?? 0) < PAGE) return out;
  }
}

// "bucket/path" of every file a request or an account points to. Any read problem throws: an incomplete list would make
// files that are in use look like leftovers.
async function referencedFiles(db: Db): Promise<Set<string>> {
  const out = new Set<string>();
  const sources = [['application_documents', 'storage_path', 'application-documents'], ['official_receipts', 'receipt_photo_path', 'receipt-photos'], ['profiles', 'valid_id_path', 'valid-ids']] as const;
  for (const [table, column, bucket] of sources) {
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await db.from(table).select(`id, ${column}`).not(column, 'is', null).order('id', { ascending: true }).range(offset, offset + PAGE - 1);
      if (error) throw new Error('Could not read which files are in use. Nothing was removed.');
      for (const row of (data ?? []) as unknown as Record<string, string>[]) out.add(`${bucket}/${row[column]}`);
      if ((data?.length ?? 0) < PAGE) break;
    }
  }
  return out;
}

// ---- leftovers: files nothing points to (replaced before today's change, or an upload that was never saved)
export async function findLeftovers(db: Db, now: string): Promise<StoredFile[]> {
  // The files first, then the references: something saved in between is then counted as in use.
  const stored: StoredFile[] = [];
  for (const bucket of FILE_BUCKETS) stored.push(...await listFolder(db, bucket, ''));
  return leftoverFiles(stored, await referencedFiles(db), now);
}

export async function removeLeftovers(db: Db, actor: Actor, now: string, expected: number) {
  const found = await findLeftovers(db, now);
  if (found.length !== expected) return { ok: false as const, status: 409, error: 'The files changed since the preview. Preview again.' };
  if (!found.length) return { ok: true as const, removed: 0, failed: 0 };
  const { error } = await db.from('audit_logs').insert({
    user_id: actor.id, role: actor.role, action: 'leftover_files_removed', application_id: null, reference_no: null, old_value: null,
    new_value: { files: found.length, paths: found.map(f => `${f.bucket}/${f.path}`) },
    reason: 'Removed files that no request or account points to.', reversion: false,
  });
  if (error) return { ok: false as const, status: 503, error: 'The removal could not be recorded. Nothing was removed.' };
  let failed = 0;
  for (const bucket of FILE_BUCKETS) failed += await deleteFiles(db, bucket, found.filter(f => f.bucket === bucket).map(f => f.path));
  return { ok: true as const, removed: found.length - failed, failed };
}

// ---- drafts left unfinished for DRAFT_DAYS (the daily run, app/api/cron/file-cleanup)
export async function removeStaleDrafts(db: Db, now: string) {
  const cutoff = draftCutoff(now);
  const { data: drafts, error } = await db.from('applications').select('id, reference_no').eq('status', 'Draft').lt('updated_at', cutoff).order('id', { ascending: true }).limit(200);
  if (error) throw new Error('Could not read the old drafts.');
  if (!drafts?.length) return { removed: 0, files: 0, failed: 0 };
  const { error: auditError } = await db.from('audit_logs').insert({
    user_id: null, role: 'system', action: 'stale_drafts_removed', application_id: null, reference_no: null, old_value: null,
    new_value: { days: DRAFT_DAYS, drafts: drafts.map(d => d.reference_no) },
    reason: `Drafts not edited for ${DRAFT_DAYS} days, removed with their files.`, reversion: false,
  });
  if (auditError) throw new Error('The removal could not be recorded. Nothing was removed.');
  let removed = 0, files = 0, failed = 0;
  for (const draft of drafts) {
    // The request first, and only if it is still an untouched draft at this moment (someone may have just saved it).
    const { data: gone } = await db.from('applications').delete().eq('id', draft.id).eq('status', 'Draft').lt('updated_at', cutoff).select('id');
    if (!gone?.length) continue;
    removed++;
    for (const bucket of ['application-documents', 'receipt-photos']) {
      const paths = (await listFolder(db, bucket, String(draft.id))).map(f => f.path);
      const missed = await deleteFiles(db, bucket, paths);
      files += paths.length - missed; failed += missed;
    }
  }
  return { removed, files, failed };
}

// ---- Admin: delete a resident account, its requests and its files (for a test or mistaken registration)
export async function accountRemovalPlan(db: Db, id: string) {
  const { data: account, error } = await db.from('profiles').select('id, role, first_name, last_name, valid_id_path').eq('id', id).maybeSingle();
  if (error) throw new Error('Could not read the account.');
  if (!account) return null;
  const { data: apps, error: appError } = await db.from('applications')
    .select('id, reference_no, status, clearances ( application_id ), official_receipts ( or_number )').eq('resident_id', id).order('id', { ascending: true });
  if (appError) throw new Error('Could not read the account’s requests.');
  const { data: staffWork, error: logError } = await db.from('audit_logs').select('id').eq('user_id', id).in('role', ['staff', 'admin']).limit(1);
  if (logError) throw new Error('Could not read the account’s history.');
  const rows = (apps ?? []) as unknown as { id: number; reference_no: string; status: string; clearances: unknown; official_receipts: { or_number: string | null } | { or_number: string | null }[] | null }[];
  const requests: (AccountRequest & { id: number; status: string })[] = rows.map(a => ({
    id: a.id, reference: a.reference_no, status: a.status, hasClearance: !!one(a.clearances as object | object[] | null), hasOr: !!one(a.official_receipts)?.or_number,
  }));
  const files: Files = { 'application-documents': [], 'receipt-photos': [], 'valid-ids': (await listFolder(db, 'valid-ids', id)).map(f => f.path) };
  if (account.valid_id_path && !files['valid-ids'].includes(account.valid_id_path)) files['valid-ids'].push(account.valid_id_path);
  for (const request of requests) for (const bucket of ['application-documents', 'receipt-photos']) files[bucket].push(...(await listFolder(db, bucket, String(request.id))).map(f => f.path));
  return {
    id, name: [account.first_name, account.last_name].filter(Boolean).join(' '), requests, files,
    validIds: files['valid-ids'].length, otherFiles: files['application-documents'].length + files['receipt-photos'].length,
    blocker: accountRemovalBlocker(account.role, requests, !!staffWork?.length),
  };
}

export async function removeResidentAccount(db: Db, id: string, actor: Actor, reason: string) {
  const plan = await accountRemovalPlan(db, id);
  if (!plan) return { ok: false as const, status: 404, error: 'This account does not exist.' };
  if (plan.blocker) return { ok: false as const, status: 409, error: plan.blocker };
  // Recorded first. The name is left out on purpose: the audit log cannot be erased.
  const { error: auditError } = await db.from('audit_logs').insert({
    user_id: actor.id, role: actor.role, action: 'resident_account_deleted', application_id: null, reference_no: null, old_value: null,
    new_value: { account: id, requests: plan.requests.map(r => r.reference), files: count(plan.files) }, reason, reversion: false,
  });
  if (auditError) return { ok: false as const, status: 503, error: 'The deletion could not be recorded. Nothing was deleted.' };
  // Files first: if one cannot be deleted the account stays, so the Admin can simply try again.
  let failed = 0;
  for (const bucket of FILE_BUCKETS) failed += await deleteFiles(db, bucket, plan.files[bucket]);
  if (failed) return { ok: false as const, status: 503, error: `${failed} file(s) could not be deleted. The account is still there; try again.` };
  if (plan.requests.length) {
    const { error } = await db.from('applications').delete().in('id', plan.requests.map(r => r.id));
    if (error) return { ok: false as const, status: 500, error: 'The files are deleted, but the requests are not: ' + error.message };
  }
  const { error: recordsError } = await db.from('personal_record_requests').delete().eq('resident_id', id);
  if (recordsError) return { ok: false as const, status: 500, error: 'The files are deleted, but the records requests are not: ' + recordsError.message };
  const { error: accountError } = await db.auth.admin.deleteUser(id);   // the profile and its notices go with it
  if (accountError) return { ok: false as const, status: 500, error: 'The files and requests are deleted, but the sign-in account is not: ' + accountError.message };
  return { ok: true as const, files: count(plan.files), requests: plan.requests.length };
}
