// Removing what should not stay (2026-11-29). Uploaded files are deleted when they are replaced or dropped; files that
// nothing points to any more are swept up; drafts left unfinished are deleted with their files; and an Admin can delete
// a resident account (with its valid ID) that has no issued clearance. The rules are here; lib/server/fileRemoval.ts
// carries them out. The monthly clean-up of finished requests' files is separate (lib/fileCleanup.ts).
export const FILE_BUCKETS = ['application-documents', 'receipt-photos', 'valid-ids'] as const;
export const DRAFT_DAYS = 30;
export const LEFTOVER_HOURS = 24;   // a file this new may still be on its way into a request
export const CONFIRM_WORD = 'DELETE';

export type StoredFile = { bucket: string; path: string; createdAt: string };
export type AccountRequest = { reference: string; hasClearance: boolean; hasOr: boolean };

// The files a save stopped pointing to.
export function replacedPaths(before: (string | null | undefined)[], after: (string | null | undefined)[]): string[] {
  const kept = new Set(after);
  return Array.from(new Set(before.filter((path): path is string => !!path && !kept.has(path))));
}

// A draft last saved before this moment is removed.
export const draftCutoff = (now: string) => new Date(Date.parse(now) - DRAFT_DAYS * 86_400_000).toISOString();

// Stored files that no request and no account points to, old enough not to be an upload in progress. A file whose
// upload time is unknown is left alone.
export function leftoverFiles(stored: StoredFile[], referenced: Set<string>, now: string): StoredFile[] {
  const newest = Date.parse(now) - LEFTOVER_HOURS * 3_600_000;
  return stored.filter(f => !referenced.has(`${f.bucket}/${f.path}`) && Date.parse(f.createdAt) < newest);
}

// Why an account cannot be deleted, or '' when it can. Issued clearances and recorded receipts are barangay records.
export function accountRemovalBlocker(role: string, requests: AccountRequest[], workedAsStaff = false): string {
  if (role !== 'resident') return 'Only resident accounts can be deleted. Deactivate Staff accounts instead.';
  if (workedAsStaff) return 'This account has been used as a Staff or Admin account, so its records must stay. Deactivate it instead.';
  const held = requests.filter(r => r.hasClearance || r.hasOr).map(r => r.reference);
  if (held.length) return `This account has an issued clearance or a recorded Official Receipt (${held.join(', ')}). Those are barangay records, so the account cannot be deleted. Deactivate it instead.`;
  return '';
}
