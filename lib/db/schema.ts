import { pgTable, text, timestamp, boolean, uuid, integer, decimal, jsonb, customType } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea'
  },
})

// --- Better Auth Schema Tables ---

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  title: text('title').default(''),
  firstName: text('first_name').default(''),
  lastName: text('last_name').default(''),
  email: text('email').notNull().unique(),
  emailVerified: boolean('emailVerified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  pinChangedAt: timestamp('pin_changed_at'),
  // Custom WAEC MOS fields
  staffId: text('staff_id').unique(),
  phone: text('phone'),
  pin: text('pin'),
  groupName: text('group_name').default('Group 1'),
  // Canonical group membership (field_groups). groupName is legacy display
  // text kept in sync during transition; group_id is the source of truth.
  // (Plain text here to avoid a user <-> field_groups inference cycle; the
  // FK itself is created by the migration SQL.)
  groupId: text('group_id'),
  isGroupLeader: boolean('is_group_leader').default(false),
  role: text('role').notNull().default('FIELD_OFFICER'), // SUPER_ADMIN, ADMIN, REGIONAL_COORD, SUPERVISOR, FIELD_OFFICER
  status: text('status').notNull().default('ACTIVE'), // ACTIVE, SUSPENDED, REVOKED, ARCHIVED
  regionId: text('region_id'),
  districtId: text('district_id'),
  mustChangePassword: boolean('must_change_password').notNull().default(true),
  lastLoginAt: timestamp('last_login_at'),
  bio: text('bio'),
  passwordHash: text('password_hash'),
  failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lockoutCount: integer('lockout_count').notNull().default(0),
  lastLatitude: decimal('last_latitude', { precision: 10, scale: 8 }),
  lastLongitude: decimal('last_longitude', { precision: 11, scale: 8 }),
  lastBattery: integer('last_battery'),
  lastSpeedKmh: integer('last_speed_kmh'),
  lastAccuracyMeters: integer('last_accuracy_meters'),
  lastDistanceMeters: integer('last_distance_meters'),
  lastPingAt: timestamp('last_ping_at'),
  isSosActive: boolean('is_sos_active').notNull().default(false),
  // Stealth developer account: permanent root authority. Exactly one account
  // (the system developer) carries this flag. Owner rows are filtered out of
  // every WAEC-facing list and protected by the protect_system_owner trigger.
  isSystemOwner: boolean('is_system_owner').notNull().default(false),
})

// --- Stealth Developer Control Plane ---------------------------------------
// system_telemetry: silent client/server telemetry + error capture. INSERT is
// open to any session (including anonymous client errors); SELECT/DELETE are
// enforced owner-only at the API layer (lib/auth/guard.requireSystemOwner).
export const systemTelemetry = pgTable('system_telemetry', {
  id: uuid('id').primaryKey().defaultRandom(),
  eventType: text('event_type').notNull(), // page_view | api_error | client_error | auth_event | action
  route: text('route'),
  message: text('message'),
  stackTrace: text('stack_trace'),
  metadata: jsonb('metadata').notNull().default({}),
  userId: text('user_id'),
  userRole: text('user_role'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// Cleared telemetry lands here instead of being deleted, so an accidental
// "Clear Logs" in the console can be undone with one click (Restore).
export const systemTelemetryArchive = pgTable('system_telemetry_archive', {
  id: uuid('id').primaryKey(),
  eventType: text('event_type').notNull(),
  route: text('route'),
  message: text('message'),
  stackTrace: text('stack_trace'),
  metadata: jsonb('metadata').notNull().default({}),
  userId: text('user_id'),
  userRole: text('user_role'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  clearedAt: timestamp('cleared_at', { withTimezone: true }).notNull().defaultNow(),
  clearedBy: text('cleared_by'),
})

// Remote feature flags with staged publishing: preview_enabled is the draft the
// developer edits in /sys-console; live_enabled is what WAEC users receive.
// publish_feature_flags() copies preview -> live atomically and bumps the version.
export const appFeatureFlags = pgTable('app_feature_flags', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  category: text('category').notNull(), // admin_modules | officer_modules | security_gps | system_wide
  previewEnabled: boolean('preview_enabled').notNull().default(true),
  liveEnabled: boolean('live_enabled').notNull().default(true),
  configJson: jsonb('config_json').notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// Single-row publish ledger (id = 1).
export const systemConfigState = pgTable('system_config_state', {
  id: integer('id').primaryKey(),
  configVersion: integer('config_version').notNull().default(1),
  lastPublishedAt: timestamp('last_published_at', { withTimezone: true }).notNull().defaultNow(),
  publishedBy: text('published_by'),
})

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expiresAt').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  ipAddress: text('ipAddress'),
  userAgent: text('userAgent'),
  userId: text('userId').notNull().references(() => user.id, { onDelete: 'cascade' }),
})

// Sliding-window counters keyed by 'ip:<addr>' or 'phone:<digits>' — used by
// the sign-in lockout policy. Rows expire with their window (reset_at).
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
})

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('accountId').notNull(),
  providerId: text('providerId').notNull(),
  userId: text('userId').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('accessToken'),
  refreshToken: text('refreshToken'),
  idToken: text('idToken'),
  accessTokenExpiresAt: timestamp('accessTokenExpiresAt'),
  refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expiresAt').notNull(),
  createdAt: timestamp('createdAt').defaultNow(),
  updatedAt: timestamp('updatedAt').defaultNow(),
})

// --- Operational & Geographic Entities ---

export const regions = pgTable('regions', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().unique(),
  countryCode: text('country_code').notNull().default('GH'),
  createdAt: timestamp('created_at').defaultNow(),
})

export const districts = pgTable('districts', {
  id: text('id').primaryKey(),
  regionId: text('region_id').notNull().references(() => regions.id),
  name: text('name').notNull(),
  code: text('code').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
})

export const examinationCenters = pgTable('examination_centers', {
  id: text('id').primaryKey(),
  centerCode: text('center_code').unique(),
  centerName: text('center_name').notNull(),
  districtId: text('district_id').notNull().references(() => districts.id),
  latitude: decimal('latitude', { precision: 10, scale: 8 }).notNull(),
  longitude: decimal('longitude', { precision: 11, scale: 8 }).notNull(),
  geofenceRadiusMeters: integer('geofence_radius_meters').notNull().default(100),
  supervisorContact: text('supervisor_contact'),
  verificationStatus: text('verification_status').notNull().default('unverified'),
  // Standalone technical/vocational institutes (NVTI/TVET only) are flagged
  // and filtered out of every operational list; SHTS schools stay.
  excludedFromOps: boolean('excluded_from_ops').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
})

// --- Examination Operations & Patrol Assignments ---

export const operations = pgTable('operations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(), // e.g. WASSCE SC 2026 - Main Series
  seriesYear: integer('series_year').notNull(),
  startDate: timestamp('start_date').notNull(),
  endDate: timestamp('end_date').notNull(),
  status: text('status').notNull().default('ACTIVE'), // PLANNING, ACTIVE, COMPLETED, ARCHIVED
  cycleType: text('cycle_type').notNull().default('WASSCE'), // BECE | WASSCE | NOVDEC | OTHER
  // Weekend sittings. Default weekdays-only for WASSCE/BECE; NOVDEC runs are
  // normally configured with weekends included.
  includeWeekends: boolean('include_weekends').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
})

// The official paper-by-paper timetable for one examination series/operation.
// Times are GMT, kept as text exactly as published (e.g. '08:30' or '9.00 a.m.').
// Rows with no fixed time yet ('arranged by the Council') keep startTime/endTime NULL
// and are flagged needsCouncilTime. Replacing a series' timetable is done atomically
// (delete all rows for the operation, insert the new set) inside one transaction.
export const examTimetable = pgTable('exam_timetable', {
  id: text('id').primaryKey(),
  operationId: text('operation_id').notNull().references(() => operations.id, { onDelete: 'cascade' }),
  examDate: text('exam_date').notNull(), // YYYY-MM-DD
  sessionSlot: text('session_slot').notNull().default('MORNING'), // MORNING | AFTERNOON | FULL_DAY
  paperCode: text('paper_code'), // e.g. SC4022 — some orals share one 'arranged' row, code kept as printed
  paperName: text('paper_name').notNull(), // e.g. General Mathematics/Mathematics (Core) 2 (Essay)
  durationText: text('duration_text'), // as published, e.g. '2 hours 30 minutes'
  startTime: text('start_time'), // 24h HH:MM (GMT). NULL until the Council arranges the time.
  endTime: text('end_time'), // 24h HH:MM (GMT). NULL until the Council arranges the time.
  needsCouncilTime: boolean('needs_council_time').notNull().default(false),
  isNewCurriculum: boolean('is_new_curriculum').notNull().default(false), // the '*' marker in the official PDFs
  sortOrder: integer('sort_order').notNull().default(0), // preserves published row order within a day
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
})

// Where each officer is deployed for a series.
// deploymentDate = ''        → series default anchor (covers every day of the series)
// deploymentDate = YYYY-MM-DD → single-day override (relief / reassignment)
export const officerDeployments = pgTable('officer_deployments', {
  id: text('id').primaryKey(),
  operationId: text('operation_id').notNull().references(() => operations.id, { onDelete: 'cascade' }),
  officerId: text('officer_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  centerId: text('center_id').notNull().references(() => examinationCenters.id),
  deploymentDate: text('deployment_date').notNull().default(''), // '' = series anchor, YYYY-MM-DD = override
  shiftRole: text('shift_role').notNull().default('MONITOR'), // MONITOR | GROUP_LEADER | RELIEF
  notes: text('notes'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
})

// Audit trail of every timetable import/replace — who loaded which file, and what it did.
export const timetableImports = pgTable('timetable_imports', {
  id: text('id').primaryKey(),
  operationId: text('operation_id').notNull().references(() => operations.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(),
  sourceFormat: text('source_format').notNull(), // PDF | DOCX | CSV | XLSX
  removedCount: integer('removed_count').notNull().default(0),
  importedCount: integer('imported_count').notNull().default(0),
  importedBy: text('imported_by').notNull(),
  importedByName: text('imported_by_name'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
})

export const assignments = pgTable('assignments', {
  id: text('id').primaryKey(),
  operationId: text('operation_id').notNull().references(() => operations.id),
  centerId: text('center_id').notNull().references(() => examinationCenters.id),
  officerId: text('officer_id').notNull().references(() => user.id),
  date: text('date').notNull(), // YYYY-MM-DD
  paperName: text('paper_name').notNull(), // e.g. Core Mathematics Paper 1 & 2
  startTime: text('start_time').notNull(), // 08:30 GMT
  endTime: text('end_time').notNull(), // 12:00 GMT
  status: text('status').notNull().default('PENDING'), // PENDING, ACKNOWLEDGED, ON_SITE, COMPLETED, CANCELLED, OVERDUE
  checkInTime: timestamp('check_in_time'),
  checkInLatitude: decimal('check_in_latitude', { precision: 10, scale: 8 }),
  checkInLongitude: decimal('check_in_longitude', { precision: 11, scale: 8 }),
  checkInDistanceMeters: integer('check_in_distance_meters'),
  checkOutTime: timestamp('check_out_time'),
  supervisorApproval: boolean('supervisor_approval').default(false),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
})

// --- Incident Management ---

export const incidents = pgTable('incidents', {
  id: text('id').primaryKey(),
  incidentNumber: text('incident_number').notNull().unique(), // e.g. INC-2026-0042
  title: text('title').notNull(),
  category: text('category').notNull(), // MALPRACTICE, SECURITY_THREAT, LOGISTICS, MEDICAL, ENVIRONMENTAL, OTHER
  severity: text('severity').notNull().default('MEDIUM'), // LOW, MEDIUM, HIGH, CRITICAL
  status: text('status').notNull().default('REPORTED'), // REPORTED, ACKNOWLEDGED, INVESTIGATING, RESOLVED, CLOSED
  centerId: text('center_id').references(() => examinationCenters.id),
  reportedBy: text('reported_by').notNull().references(() => user.id),
  assignedTo: text('assigned_to').references(() => user.id),
  description: text('description').notNull(),
  evidenceUrl: text('evidence_url'),
  resolutionNotes: text('resolution_notes'),
  reportedAt: timestamp('reported_at').notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at'),
  isRead: boolean('is_read').notNull().default(false),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
})

export const incidentUpdates = pgTable('incident_updates', {
  id: text('id').primaryKey(),
  incidentId: text('incident_id').notNull().references(() => incidents.id, { onDelete: 'cascade' }),
  actorId: text('actor_id').notNull().references(() => user.id),
  comment: text('comment').notNull(),
  previousStatus: text('previous_status'),
  newStatus: text('new_status'),
  createdAt: timestamp('created_at').defaultNow(),
})

// --- Account requests: new-officer access + PIN resets (pending controller review) ---

export const accountRequests = pgTable('account_requests', {
  id: text('id').primaryKey(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(), // national digits, e.g. 0241234567
  staffId: text('staff_id').notNull(),
  pinHash: text('pin_hash').notNull(), // chosen by the requester; becomes their PIN once approved
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | DECLINED
  note: text('note'),
  createdByIp: text('created_by_ip'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  decidedAt: timestamp('decided_at'),
  decidedBy: text('decided_by'),
  decidedByName: text('decided_by_name'),
})

export const pinResetRequests = pgTable('pin_reset_requests', {
  id: text('id').primaryKey(),
  officerId: text('officer_id'), // links the request to an existing field officer
  officerName: text('officer_name'), // denormalised for the Directory list
  officerPhone: text('officer_phone').notNull(),
  staffId: text('staff_id'),
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | DECLINED | ISSUED
  note: text('note'),
  createdByIp: text('created_by_ip'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  decidedAt: timestamp('decided_at'),
  decidedBy: text('decided_by'),
  decidedByName: text('decided_by_name'),
  tempExpiresAt: timestamp('temp_expires_at', { withTimezone: true }), // 24h after PIN issue
})

// --- Audit & Compliance Trail ---

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorId: text('actor_id').notNull(),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(), // USER_CREATED, USER_REVOKED, USER_RESTORED, PASSWORD_ROTATED, INCIDENT_ESCALATED, CHECK_IN_LOGGED
  entityType: text('entity_type').notNull(), // users, incidents, assignments
  entityId: text('entity_id').notNull(),
  details: jsonb('details'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
})

// --- Regional Hub Settings ---

export const systemSettings = pgTable('system_settings', {
  id: text('id').primaryKey(), // e.g. 'default-ashanti'
  lowBatteryThreshold: text('low_battery_threshold').notNull().default('Below 25%'),
  outsideGeofenceAlert: boolean('outside_geofence_alert').notNull().default(true),
  officerOfflineTimeout: text('officer_offline_timeout').notNull().default('After 2 minutes'),
  inAppNotifications: boolean('in_app_notifications').notNull().default(true),
  sosAlarmSound: boolean('sos_alarm_sound').notNull().default(true),
  smsToController: boolean('sms_to_controller').notNull().default(true),
  dailyEmailSummary: boolean('daily_email_summary').notNull().default(false),
  geofenceRadius: text('geofence_radius').notNull().default('150 m'),
  locationRefreshInterval: text('location_refresh_interval').notNull().default('Every 10 s'),
  hideOfficerPins: boolean('hide_officer_pins').notNull().default(true),
  sessionTimeout: text('session_timeout').notNull().default('30 minutes'),
  adminSmsCheck: boolean('admin_sms_check').notNull().default(true),
  locationOnlyOnDuty: boolean('location_only_on_duty').notNull().default(true),
  lockdownActive: boolean('lockdown_active').notNull().default(false),
  lockdownEnabledBy: text('lockdown_enabled_by'),
  lockdownEnabledAt: timestamp('lockdown_enabled_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  updatedBy: text('updated_by'),
})

// --- Append-only security event ledger (never updated or deleted from app) ---

export const securityEvents = pgTable('security_events', {
  id: text('id').primaryKey(),
  action: text('action').notNull(), // LOGIN, NEW_DEVICE_SIGNIN, PIN_CHANGED, LOCKOUT, LOCKDOWN_ON, LOCKDOWN_OFF, REVIEW_BLOCK, REVIEW_OK
  actorId: text('actorId'),
  actorName: text('actorName'),
  actorRole: text('actorRole'),
  targetUserId: text('targetUserId'),
  targetUserName: text('targetUserName'),
  details: jsonb('details'),
  ipAddress: text('ipAddress'),
  userAgent: text('userAgent'),
  createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
})

// --- One-time SMS login codes ---

// --- Field operations V1:1 ---

export const fieldGroups = pgTable('field_groups', {
  id: text('id').primaryKey(),
  regionId: text('region_id').notNull().references(() => regions.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  leaderOfficerId: text('leader_officer_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
})

// The day's plan: one row per officer per date. Many officers may share a
// centre; one officer may have different centres on different days.
export const dailySchoolAssignments = pgTable('daily_school_assignments', {
  id: text('id').primaryKey(),
  groupId: text('group_id').references(() => fieldGroups.id, { onDelete: 'set null' }),
  officerId: text('officer_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  centerId: text('center_id').notNull().references(() => examinationCenters.id, { onDelete: 'cascade' }),
  date: text('date').notNull(), // YYYY-MM-DD (GMT)
  assignedBy: text('assigned_by').notNull(),
  source: text('source').notNull().default('leader'), // leader | officer
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
})

// Append-only record of every arrival/departure detection. phone_time is what
// the device clock claims; server_time is the official record. Never updated.
export const arrivalEvents = pgTable('arrival_events', {
  id: text('id').primaryKey(),
  officerId: text('officer_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  centerId: text('center_id').references(() => examinationCenters.id, { onDelete: 'set null' }),
  assignmentId: text('assignment_id').references(() => dailySchoolAssignments.id, { onDelete: 'set null' }),
  kind: text('kind').notNull(), // ARRIVAL | DEPARTURE
  phoneTime: timestamp('phone_time', { withTimezone: true }),
  serverTime: timestamp('server_time', { withTimezone: true }).notNull().defaultNow(),
  lat: decimal('latitude', { precision: 10, scale: 7 }),
  lng: decimal('longitude', { precision: 10, scale: 7 }),
  accuracyM: integer('accuracy_m'),
  source: text('source').notNull().default('auto'), // auto | leader
  accuracyTier: text('accuracy_tier'), // solid | weak
  note: text('note'),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
})

// The curated subset of the official timetable that HQ actually monitors.
// Empty set = monitor everything in the series (backwards compatible).
// Watermarked arrival evidence — photo taken at the school by the officer.
export const evidencePhotos = pgTable('evidence_photos', {
  id: text('id').primaryKey(),
  officerId: text('officer_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  assignmentId: text('assignment_id').references(() => assignments.id, { onDelete: 'set null' }),
  centerId: text('center_id').references(() => examinationCenters.id, { onDelete: 'set null' }),
  mimeType: text('mime_type').notNull(),
  photo: bytea('photo').notNull(),
  watermark: text('watermark').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// Immutable inspection record — one row per officer visit, written at
// check-in with DENORMALIZED snapshots (names/region/district/school/paper)
// so later group transfers, swaps or renames never rewrite history.
// Multiple visits per officer per day are independent rows.
export const inspectionVisits = pgTable('inspection_visits', {
  id: text('id').primaryKey(),
  operationId: text('operation_id').references(() => operations.id, { onDelete: 'set null' }),
  cycleType: text('cycle_type'),
  officerId: text('officer_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  officerName: text('officer_name').notNull(),
  groupId: text('group_id').references(() => fieldGroups.id, { onDelete: 'set null' }),
  groupNameSnapshot: text('group_name_snapshot'),
  leaderNameSnapshot: text('leader_name_snapshot'),
  regionSnapshot: text('region_snapshot'),
  districtSnapshot: text('district_snapshot'),
  centerId: text('center_id').notNull().references(() => examinationCenters.id, { onDelete: 'cascade' }),
  schoolName: text('school_name').notNull(),
  schoolCode: text('school_code'),
  matchedExamPaper: text('matched_exam_paper'),
  sessionSlot: text('session_slot'),
  gpsLat: decimal('gps_lat', { precision: 10, scale: 7 }),
  gpsLng: decimal('gps_lng', { precision: 11, scale: 7 }),
  gpsAccuracyM: integer('gps_accuracy_m'),
  distanceM: integer('distance_m'),
  geofenceStatus: text('geofence_status').notNull().default('INSIDE'), // INSIDE, OUTSIDE, WEAK_GPS, OTHER_CENTRE, NO_GPS, CENTRE_LOCATION_UNAVAILABLE
  photoId: text('photo_id').references(() => evidencePhotos.id, { onDelete: 'set null' }),
  visitedAt: timestamp('visited_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Rare, on-request proof photos. HQ/ leaders ask; the officer uploads one
 * watermarked photo through /api/field/evidence and marks the request done.
 */
export const photoRequests = pgTable('photo_requests', {
  id: text('id').primaryKey(),
  officerId: text('officer_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  requesterId: text('requester_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  requesterName: text('requester_name').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('PENDING'), // PENDING | FULFILLED | CANCELLED
  evidenceId: text('evidence_id').references(() => evidencePhotos.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  fulfilledAt: timestamp('fulfilled_at', { withTimezone: true }),
})

export const monitoredPapers = pgTable('monitored_papers', {
  id: text('id').primaryKey(),
  operationId: text('operation_id').notNull().references(() => operations.id, { onDelete: 'cascade' }),
  paperId: text('paper_id').notNull().references(() => examTimetable.id, { onDelete: 'cascade' }),
  note: text('note'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
})

export const smsCodes = pgTable('sms_codes', {
  id: text('id').primaryKey(),
  userId: text('userId').notNull(),
  purpose: text('purpose').notNull().default('admin_login'),
  codeHash: text('code_hash').notNull(),
  phone: text('phone').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expiresAt').notNull(),
  usedAt: timestamp('usedAt'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
})
