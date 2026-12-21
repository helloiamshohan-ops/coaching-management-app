// RBAC: module x action, fail-closed server-side (service.ts).
import { MODULES as ENTITY_MODULES } from './entities';
export const MODULES = [...ENTITY_MODULES] as unknown as readonly string[];
export type Module = (typeof ENTITY_MODULES)[number];
export const ACTIONS = ['view', 'create', 'edit', 'delete', 'print', 'export', 'approve', 'manage'] as const;
export type Action = (typeof ACTIONS)[number];
export type PermissionMap = Partial<Record<string, Action[]>>;
export function allPermissions(): PermissionMap {
  const out: PermissionMap = {};
  for (const m of MODULES) out[m] = [...ACTIONS];
  return out;
}
const V: Action[] = ['view'], VC: Action[] = ['view', 'create'];
const VCE: Action[] = ['view', 'create', 'edit'];
const VCED: Action[] = ['view', 'create', 'edit', 'delete'];
const FULL: Action[] = [...ACTIONS];
const VE: Action[] = ['view', 'export'];
function perms(spec: PermissionMap): PermissionMap { return spec; }

export const SEED_ROLES: { name: string; permissions: PermissionMap }[] = [
  { name: 'Owner', permissions: allPermissions() },
  { name: 'Admin', permissions: perms({ dashboard: V, admission: FULL, people: FULL, academic: FULL, exam: FULL, finance: FULL, library: FULL, admin: FULL, reports: VE, settings: FULL }) },
  { name: 'Branch Manager', permissions: perms({ dashboard: V, admission: [...VCED, 'print', 'export', 'approve'], people: VCED, academic: [...VCED, 'print'], exam: [...VCE, 'print', 'approve'], finance: [...VCE, 'print', 'export'], library: VCE, admin: VCE, reports: VE }) },
  { name: 'Academic Manager', permissions: perms({ dashboard: V, people: VCE, academic: FULL, exam: [...VCED, 'print', 'approve'], admission: V, finance: V, library: VCE, admin: VCE, reports: VE }) },
  { name: 'Admission Officer', permissions: perms({ dashboard: V, admission: [...VCED, 'print', 'export'], people: VCE, academic: V, finance: [...VC, 'print'], reports: V }) },
  { name: 'Accountant', permissions: perms({ dashboard: V, finance: FULL, admission: V, people: V, academic: V, exam: V, reports: VE }) },
  { name: 'Teacher', permissions: perms({ dashboard: V, academic: [...VCE, 'print'], exam: [...VCE, 'print'], people: V, library: V, reports: V }) },
  { name: 'Exam Controller', permissions: perms({ dashboard: V, exam: FULL, academic: VCE, people: V, reports: VE }) },
  { name: 'Attendance Officer', permissions: perms({ dashboard: V, academic: [...VCE, 'print'], people: V, reports: V }) },
  { name: 'Receptionist', permissions: perms({ dashboard: V, admission: VCE, people: VC, academic: V, finance: [...VC, 'print'], admin: V }) },
  { name: 'HR Manager', permissions: perms({ dashboard: V, people: FULL, finance: ['view', 'create', 'edit', 'print'], admin: VCE, reports: VE }) },
];
export const ROLE_NAMES = SEED_ROLES.map((r) => r.name);

/** Accepts {module:[actions]} | {module:{action:true}} | ["module:action"]. */
export function hasPermission(raw: unknown, module: string, action: string): boolean {
  if (!raw) return false;
  if (Array.isArray(raw)) return raw.includes(`${module}:${action}`) || raw.includes(`${module}:manage`);
  if (typeof raw === 'object') {
    const entry = (raw as Record<string, unknown>)[module];
    if (Array.isArray(entry)) return entry.includes(action) || entry.includes('manage');
    if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>;
      return e[action] === true || e['manage'] === true;
    }
    if (entry === true) return true;
  }
  return false;
}
/** Validate/normalise a custom-role permission map; unknown modules/actions dropped. */
export function sanitizePermissions(raw: unknown): PermissionMap {
  const out: PermissionMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const m of MODULES) {
    const entry = (raw as Record<string, unknown>)[m];
    const acts = Array.isArray(entry) ? entry
      : entry && typeof entry === 'object'
        ? Object.keys(entry as object).filter((k) => (entry as Record<string, unknown>)[k] === true)
        : [];
    const clean = ACTIONS.filter((a) => acts.includes(a));
    if (clean.length) out[m] = clean;
  }
  return out;
}
