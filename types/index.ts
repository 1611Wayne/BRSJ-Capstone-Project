export type UserRole = 'resident' | 'staff' | 'admin';
export type ApplicationStatus = 'Draft' | 'Pending Assessment' | 'Awaiting OR' | 'For Checking' | 'Ready for Download' | 'Closed - Cleared' | 'Under Review' | 'Void' | 'Rejected';
export interface User { id: string; firstName: string; lastName: string; email: string; password: string; role: UserRole; status: 'Active' | 'Inactive'; createdAt: string; contact: string; address: string; validId?: UploadedDocument; privacyConsentAt?: string; idVerifiedAt?: string; spamFlaggedAt?: string; spamReason?: string;
  // Real sign-in only: a resident who signed up by text and has not finished registering (name, address, ID, consent),
  // and whether an ID is already on file.
  needsProfile?: boolean; hasValidId?: boolean }
export interface Resident extends User { role: 'resident' }
export interface Staff extends User { role: 'staff' }
export interface Admin extends User { role: 'admin' }
export interface ClearanceType { id: string; name: string; shortName: string; description: string; icon: string }
export type Ownership = 'Owner' | 'Renter' | 'Occupant';
export interface DocumentRequirement { name: string; required: boolean }
export interface UploadedDocument { requirement: string; name: string; size: number; type: string; status: 'Pending Review' | 'Verified' | 'Missing' | 'Needs Replacement'; url?: string; note?: string; path?: string; reviewedAt?: string; reviewedBy?: string }
export interface BusinessClassification { name: string; businessClearance: number }
export interface BusinessCategory { name: string; classifications?: BusinessClassification[]; businessClearance?: number }
export type RevenueCategory = BusinessCategory;
export interface FeeComponent { name: string; amount: number; ordinance?: string }
export interface AssessmentItem extends FeeComponent {}
export interface FeeSchedule { id: string; clearanceType: string; category: string; classification: string; items: FeeComponent[]; effectiveDate: string; ordinance: string; notes: string; changedBy: string; createdAt: string; retired?: boolean }
export interface Assessment { items: AssessmentItem[]; total: number; category: string; classification: string; assessedBy: string; assessedAt: string; scheduleId: string; ordinance?: string }
export interface BusinessAssessment extends Assessment {}
export interface OfficialReceipt { orNumber: string; orDate: string; amountPaid: number; recordedAt: string; encodedBy: string; receiptPhoto?: UploadedDocument }
export interface SimulatedPayment { method: 'GCash' | 'Bank Transfer' | 'Maya' | 'Other'; referenceNumber: string; amount: number; paidAt: string; note: string }
export interface Clearance { issueDate: string; generatedAt: string; revisedFrom?: string; downloadedAt?: string }
// confirmedBy is set only when Staff recorded the release at the counter (the Applicant's own confirmation leaves it empty).
export interface ReceiptConfirmation { timestamp: string; ipPlaceholder: string; completionTime: string; confirmedBy?: string }
export interface Feedback { rating: number; comment: string; submittedAt: string }
export interface InspectionReport { status: 'Pending' | 'Completed'; inspector: string; date: string; remarks: string; savedAt?: string; scheduledAt?: string }
export interface Application {
  // dbId: the database row id when the record came from Supabase (file paths use it); undefined in the prototype.
  reference: string; dbId?: number; residentId: string; applicant: string; address: string; contact: string; purpose: string; clearanceType: string; dateRequested: string; status: ApplicationStatus;
  businessName: string; businessLocation: string; initialOperation: string; applicationType: 'New Application' | 'Renewal'; ownership: Ownership; propertyOwner: string; businessContact: string;
  source: 'Online' | 'Assisted / Walk-in'; staffEncoder?: string; documents: UploadedDocument[]; certified: boolean;
  hasEmployees?: boolean; employeeCount?: number;
  propertyUse?: 'Residential' | 'Commercial';   // Building Clearance: "Remarks" on the form and the clearance (UAT notes 2026-11-24)
  plateNumber?: string;
  // TODA and PODA (UAT notes 2026-11-24): the vehicle. Registration No. and the Plate No. (plateNumber) are TODA only.
  vehicleType?: string; registrationNumber?: string; bodyNumber?: string;   // the plate Staff type when verifying payment (Business and TODA); the clearance prints NO PLATE without one
  businessSubcategory?: 'Ambulant' | 'Lessor (Paupahan)';
  assessment?: Assessment; receipt?: OfficialReceipt; clearance?: Clearance; confirmation?: ReceiptConfirmation; feedback?: Feedback; inspection?: InspectionReport;
  // Retains the original issue date while an Admin correction awaits reassessment and a new clearance.
  clearanceRevisedFrom?: string;
  simulatedPayment?: SimulatedPayment;
  receiptPhoto?: UploadedDocument;
  paymentVerification?: { status: 'Pending' | 'Verified' | 'Needs Correction'; submittedAt: string; checkedBy?: string; checkedAt?: string; orNumber?: string; notes?: string };
  rejection?: { reason: string; rejectedBy: string; timestamp: string };
  corrections?: CorrectionRequest[];
}
// The Applicant says in plain words what is wrong; Staff make the change for them and mark it Resolved.
export interface CorrectionRequest { id: string; message: string; requestedBy: string; requestedAt: string; status: 'Open' | 'Resolved'; resolvedBy?: string; resolvedAt?: string; resolutionNote?: string }
// The entries Staff may correct for an Applicant. Clearance type is not one of them: it changes the requirements and fees.
export type ApplicationEdits = Partial<Pick<Application, 'applicant' | 'address' | 'contact' | 'purpose' | 'applicationType' | 'businessLocation' | 'businessName' | 'initialOperation' | 'businessContact' | 'ownership' | 'propertyOwner' | 'propertyUse' | 'vehicleType' | 'registrationNumber' | 'bodyNumber' | 'plateNumber' | 'hasEmployees' | 'employeeCount' | 'businessSubcategory'>>;
export type ApplicationInput = Omit<Application, 'reference' | 'dateRequested' | 'status'>;
export type ReversionAction = 'Edit Fields' | 'Void Transaction' | 'Mark Under Review';
export interface TransactionReversion { reference: string; action: ReversionAction; reason: string; applicant?: string; businessName?: string; orNumber?: string; orDate?: string; amountPaid?: number; clearanceType?: string; feeAssessment?: { scheduleId: string; amounts: number[] };
  entries?: Partial<Pick<Application, 'address' | 'contact' | 'purpose' | 'businessLocation' | 'initialOperation' | 'businessContact' | 'propertyOwner' | 'plateNumber'>>; resolveCorrection?: boolean }
export interface AuditLog { id: string; timestamp: string; user: string; userId?: string; role: UserRole; action: string; reference: string; oldValue?: string; newValue?: string; reason?: string; reversion?: boolean }
export interface ReportRecord { clearanceType: string; count: number; assessed: number; recorded: number }
export interface MonthlyCollectionRow extends ReportRecord { date: string; subcategory: string; applicationType: Application['applicationType']; components: Record<string, number> }
// In-app notifications for Applicants. The event names are the same as the notifications.event values in the database. key de-duplicates an
// unread notice about the same thing (a flagged document gets its Staff note added to the same notice instead of a second one).
export type NotificationEvent = 'documents_flagged' | 'application_returned' | 'correction_resolved' | 'assessment_ready' | 'payment_returned' | 'clearance_ready' | 'submission_received' | 'correction_requested' | 'payment_pending' | 'release_pending' | 'payment_reminder' | 'request_voided';
export interface AppNotification { id: string; userId: string; reference: string; event: NotificationEvent; message: string; createdAt: string; readAt?: string; key?: string }
export interface PersonalRecordsRequest {
  id: string; residentId: string; requestedBy: string; message: string; requestedAt: string; status: 'Pending' | 'Answered';
  response?: string; respondedAt?: string; respondedBy?: string; includeSummary?: boolean;
}
export interface PortalState { users: User[]; applications: Application[]; schedules: FeeSchedule[]; audits: AuditLog[]; notifications: AppNotification[]; currentUserId: string | null; recordRequests?: PersonalRecordsRequest[] }
