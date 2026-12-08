import type { UserRole } from '@/types';

// Signing out a tab left idle (components/IdleSignOut.tsx). Staff and Admin often share the barangay counter computer, so
// they get the shorter limit; Applicants get more time for uploading IDs and documents. Change the numbers here only.
export const IDLE_MINUTES: Record<UserRole, number> = { staff: 10, admin: 10, resident: 15 };
export const WARNING_SECONDS = 60;   // "Still there?" shows this long before signing out

export type IdlePhase = { phase: 'active' } | { phase: 'warning'; secondsLeft: number } | { phase: 'out' };

// lastActivity: when anyone last clicked, typed, scrolled or moved the mouse in any tab of this browser (milliseconds).
export function idlePhase(lastActivity: number, now: number, role: UserRole): IdlePhase {
  const limit = IDLE_MINUTES[role] * 60_000, idle = now - lastActivity;
  if (idle >= limit) return { phase: 'out' };
  if (idle >= limit - WARNING_SECONDS * 1000) return { phase: 'warning', secondsLeft: Math.ceil((limit - idle) / 1000) };
  return { phase: 'active' };
}
