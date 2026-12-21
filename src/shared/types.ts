// MERQO Coaching Management Suite — shared types/constants. Money is integer paisa.
export type Paisa = number;
export type Row = Record<string, any>;
export type Params = Record<string, any>;
export type ApiResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; matches?: unknown[] };

export const APP_NAME = 'MERQO Coaching Management Suite';
export const APP_SHORT_NAME = 'MERQO CM';
export const APP_VERSION = '0.1.0';
export const DEVELOPER_NAME = 'Shohan Khan';
export const DEVELOPER_EMAIL = 'helloiamshohan@gmail.com';
export const PRODUCT_EMAIL = 'merqoonline@gmail.com';
export const ABOUT = {
  appName: APP_NAME, shortName: APP_SHORT_NAME, lockup: 'MERQO CM', version: APP_VERSION,
  company: 'MERQO Online', owner: 'Shohan Khan',
  developer: DEVELOPER_NAME, email: DEVELOPER_EMAIL, productEmail: PRODUCT_EMAIL,
  productOf: 'A Product Of MERQO Online',
  tagline: 'Offline coaching & institute management for Bangladesh',
  // Same light premium design system as MERQO ES: emerald / teal / gold,
  // Ascending Ribbon logo (build/icon.svg).
  palette: { emerald: '#064E3B', deepEmerald: '#032E22', teal: '#0E9F8A', gold: '#E3B93E', goldDark: '#8A6D1A' },
} as const;
export const BRAND_COLORS = ABOUT.palette;
export const LAN_PORT = 47822;
export const LICENSE_PREFIX = 'MERQCM1';
export const DEVICE_TOKEN_PREFIX = 'MCMDEV1';

export interface LicensePayload {
  v: number; licenseId: string;
  instituteId: string; instituteName: string;
  /** Aliases kept for generator/renderer convenience. */
  businessId: string; businessName: string;
  ownerName: string; deviceFingerprint: string;
  deviceComponents?: Record<string, string> | string[];
  type: 'lifetime' | 'term'; issuedAt: string; expiresAt: string | null;
  branches?: number; users?: number;
}
export interface SessionUser {
  id: string; username: string; name: string; roleId: string; roleName: string;
  instituteId: string; branchId: string | null;
  permissions: Record<string, string[]>; active: boolean;
}
export interface SystemStatus {
  app: string; version: string; licensed: boolean; demo: boolean;
  needsSetup: boolean; license: LicensePayload | null; licenseReason?: string | null;
  deviceId: string; deviceDisplayId: string; developmentKeyWarning: boolean;
  mode: 'standalone' | 'host' | 'client'; hostUrl: string | null;
  institute: Row | null; business: Row | null; about: typeof ABOUT;
  readOnly: boolean; // true in Demo build (view-only, no login)
}
export interface ListResult<T = Row> { rows: T[]; total: number; page: number; pageSize: number }
export interface DashboardSummary {
  date: string; counts: Record<string, number>;
  finance: Record<string, number>; attendanceToday: Record<string, number>;
  todayClasses: Row[]; upcomingExams: Row[]; recentPayments: Row[];
  recentEnquiries: Row[]; notices: Row[]; enrollmentByCourse: Row[];
  monthlySeries: { month: string; collected: number; expenses: number; billed: number }[];
  attendanceSeries: { date: string; present: number; absent: number; late: number }[];
  notifications: { type: string; message: string; count: number }[];
  [k: string]: unknown;
}
export interface LanStatus {
  mode: 'standalone' | 'host' | 'client'; hosting: boolean; connected: boolean;
  host: string | null; hostUrl: string | null; hostPort: number | null; port: number;
  latencyMs: number | null; lastError: string | null; lastCheckedAt: string | null;
  transport: 'http-plaintext'; trustedNetworkWarning: boolean; warning: string;
  demo: boolean;
}
