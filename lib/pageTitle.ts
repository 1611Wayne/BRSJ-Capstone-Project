// The browser tab's title for each page, so several open tabs can be told apart.
export const SITE_TITLE = 'Barangay San Jose Clearance Portal';
const SHORT = 'San Jose Clearance';

const NAMES: Record<string, string> = {
  'login': 'Log in', 'register': 'Register', 'reset-password': 'Reset password', 'information': 'Information',
  'clearance-types': 'Clearance types', 'track': 'Track application', 'verify': 'Verify a clearance',
  'dashboard': 'Dashboard', 'apply': 'Apply for clearance', 'apply/pre-assessment': 'Assessment', 'apply/or': 'Upload receipt',
  'apply/ready': 'Your clearance', 'applications': 'Applications', 'notifications': 'Notifications', 'profile': 'Profile',
  'complete-profile': 'Complete registration', 'assessment': 'Assessment', 'walk-in': 'Walk-in application',
  'or-entry': 'Upload receipt', 'or-logs': 'OR logs', 'transactions': 'Transactions', 'transaction-reversion': 'Transaction reversion',
  'records-requests': 'Records requests', 'reports': 'Reports', 'reports/daily-or': 'Daily OR summary',
  'reports/monthly-collection': 'Monthly collection', 'reports/reversion-audit': 'Reversion audit', 'audit-trail': 'Audit trail',
  'fee-configuration': 'Fee configuration', 'users': 'User management',
};
const ROLES = ['resident', 'staff', 'admin'];

export function pageTitle(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  if (ROLES.includes(parts[0])) parts.shift();
  const path = parts.join('/');
  // A request's own page shows its reference number.
  const reference = parts.find(p => /^SJ-\d{4}-\d+$/i.test(p));
  const name = reference ?? NAMES[path];
  return name ? `${name} · ${SHORT}` : SITE_TITLE;
}
