// Competitor-gap wave 2 (docs/COMPETITOR_GAP_CM.md §9, research 2026-12-22).
// Pure, offline, deterministic logic shared by the renderer screens and
// tests. Money is integer paisa everywhere. Nothing here sends a message,
// calls an API, or posts to the ledger — screens persist records through
// the RBAC-enforced generic CRUD, and money records stay records until a
// human creates the normal invoice/expense through existing flows.

export type Row = Record<string, any>;
const num = (v: any): number => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };
const dayMs = 86400000;
export const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(b) - Date.parse(a)) / dayMs);

// ---------- 1. Coupon / admission-offer campaigns (Biddaan) ----------
export interface CouponCheck { ok: boolean; reason: string; discountPaisa: number; used: number; }
export function couponDiscount(coupon: Row, basisPaisa: number): number {
  const basis = Math.max(0, Math.round(num(basisPaisa)));
  let d = String(coupon.kind) === 'Fixed Amount'
    ? Math.round(num(coupon.value_amount))
    : Math.round(basis * Math.min(100, Math.max(0, num(coupon.value_pct))) / 100);
  const cap = Math.round(num(coupon.max_discount));
  if (cap > 0) d = Math.min(d, cap);
  return Math.min(d, basis);
}
export function checkCoupon(coupon: Row | null, redemptions: Row[],
  opts: { today: string; basisPaisa: number; courseId?: string }): CouponCheck {
  const used = redemptions.filter(r => String(r.coupon_id) === String(coupon?.id)
    && String(r.status ?? 'Applied') === 'Applied').length;
  const fail = (reason: string): CouponCheck => ({ ok: false, reason, discountPaisa: 0, used });
  if (!coupon) return fail('Coupon not found');
  if (String(coupon.status ?? 'Active') !== 'Active') return fail('Coupon is not active');
  if (coupon.starts_on && opts.today < String(coupon.starts_on)) return fail('Coupon has not started yet');
  if (coupon.ends_on && opts.today > String(coupon.ends_on)) return fail('Coupon has expired');
  if (coupon.course_id && opts.courseId && String(coupon.course_id) !== String(opts.courseId))
    return fail('Coupon is for a different course');
  const max = num(coupon.max_uses);
  if (max > 0 && used >= max) return fail('Coupon use limit reached');
  return { ok: true, reason: 'OK', discountPaisa: couponDiscount(coupon, opts.basisPaisa), used };
}

// ---------- 2. Referral rewards (word-of-mouth tracking) ----------
export function referralSummary(referrals: Row[]) {
  const byReferrer = new Map<string, { name: string; total: number; admitted: number; duePaisa: number; paidPaisa: number }>();
  let duePaisa = 0, paidPaisa = 0, admitted = 0;
  for (const r of referrals) {
    const key = String(r.referrer_student_id || r.referrer_name || '—');
    const e = byReferrer.get(key) ?? { name: String(r.referrer_name || key), total: 0, admitted: 0, duePaisa: 0, paidPaisa: 0 };
    e.total++;
    const st = String(r.status ?? 'Pending');
    if (['Admitted', 'Reward Due', 'Reward Paid'].includes(st)) { e.admitted++; admitted++; }
    if (st === 'Reward Due') { e.duePaisa += Math.round(num(r.reward_amount)); duePaisa += Math.round(num(r.reward_amount)); }
    if (st === 'Reward Paid') { e.paidPaisa += Math.round(num(r.reward_amount)); paidPaisa += Math.round(num(r.reward_amount)); }
    byReferrer.set(key, e);
  }
  return { total: referrals.length, admitted,
    conversionPct: referrals.length ? Math.round(admitted * 1000 / referrals.length) / 10 : 0,
    duePaisa, paidPaisa,
    referrers: [...byReferrer.values()].sort((a, b) => b.admitted - a.admitted || b.total - a.total) };
}
export const isSelfReferral = (r: Row): boolean =>
  !!r.referrer_phone && !!r.referred_phone
  && String(r.referrer_phone).replace(/\D/g, '').slice(-10) === String(r.referred_phone).replace(/\D/g, '').slice(-10);

// ---------- 3. Trial / demo classes ----------
export function trialFunnel(trials: Row[]) {
  const c = (s: string) => trials.filter(t => String(t.status) === s).length;
  const booked = trials.length, attended = c('Attended') + c('Converted'),
    converted = c('Converted'), noShow = c('No-show');
  return { booked, attended, converted, noShow, cancelled: c('Cancelled'),
    attendPct: booked ? Math.round(attended * 1000 / booked) / 10 : 0,
    convertPct: attended ? Math.round(converted * 1000 / attended) / 10 : 0 };
}

// ---------- 4. Feedback surveys (anonymous-safe summary) ----------
export function feedbackSummary(responses: Row[]) {
  const groups = new Map<string, { key: string; count: number; sum: number; low: number }>();
  for (const r of responses) {
    const raw = num(r.rating);
    if (raw < 1 || raw > 5) continue; // unrated/invalid rows never skew averages
    const rating = raw;
    const key = String(r.teacher_id || r.category || 'Other');
    const g = groups.get(key) ?? { key, count: 0, sum: 0, low: 0 };
    g.count++; g.sum += rating; if (rating <= 2) g.low++;
    groups.set(key, g);
  }
  const all = [...groups.values()];
  const total = all.reduce((s, g) => s + g.count, 0);
  return { total, anonymous: responses.filter(r => r.anonymous === 1 || r.anonymous === true).length,
    average: total ? Math.round(all.reduce((s, g) => s + g.sum, 0) * 10 / total) / 10 : 0,
    groups: all.map(g => ({ key: g.key, count: g.count,
      average: Math.round(g.sum * 10 / g.count) / 10, low: g.low }))
      .sort((a, b) => b.average - a.average) };
}

// ---------- 5. Doubt-clearing queue ----------
export function doubtQueue(tickets: Row[], today: string, overdueDays = 2) {
  const open = tickets.filter(t => String(t.status ?? 'Open') === 'Open');
  const answered = tickets.filter(t => ['Answered', 'Closed'].includes(String(t.status)));
  const waits = answered.filter(t => t.asked_on && t.answered_on)
    .map(t => Math.max(0, daysBetween(String(t.asked_on), String(t.answered_on))));
  return { open: open.length,
    overdue: open.filter(t => t.asked_on && daysBetween(String(t.asked_on), today) > overdueDays),
    answered: answered.length,
    avgWaitDays: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) * 10 / waits.length) / 10 : 0 };
}

// ---------- 6. Early-warning risk score (transparent rules, not AI) ----------
export interface RiskInput { attendancePct: number | null; absenceStreak: number;
  marksAvgPct: number | null; marksTrendPct: number | null; dueDays: number; duePaisa: number; }
export function riskScore(i: RiskInput): { score: number; band: 'Low' | 'Watch' | 'High'; reasons: string[] } {
  let score = 0; const reasons: string[] = [];
  if (i.attendancePct !== null && i.attendancePct < 75) {
    score += i.attendancePct < 50 ? 35 : 20; reasons.push('Low attendance'); }
  if (i.absenceStreak >= 3) { score += i.absenceStreak >= 5 ? 25 : 15; reasons.push('Absence streak'); }
  if (i.marksAvgPct !== null && i.marksAvgPct < 40) { score += 20; reasons.push('Low marks'); }
  if (i.marksTrendPct !== null && i.marksTrendPct <= -10) { score += 10; reasons.push('Marks falling'); }
  if (i.duePaisa > 0 && i.dueDays > 30) { score += i.dueDays > 60 ? 15 : 10; reasons.push('Long-overdue fees'); }
  score = Math.min(100, score);
  return { score, band: score >= 50 ? 'High' : score >= 25 ? 'Watch' : 'Low', reasons };
}

// ---------- 7. Automatic routine generator (constraint solver) ----------
export interface RoutineNeed { batchId: string; subjectId?: string; teacherId?: string;
  roomId?: string; sessionsPerWeek: number; }
export interface RoutineSlot { day: string; start: string; end: string; }
export interface PlacedClass extends RoutineNeed { day: string; start: string; end: string; }
const overlaps = (aS: string, aE: string, bS: string, bE: string) => aS < bE && bS < aE;
export function generateRoutine(needs: RoutineNeed[], slots: RoutineSlot[],
  existing: PlacedClass[] = []): { placed: PlacedClass[]; unplaced: RoutineNeed[] } {
  const placed: PlacedClass[] = [...existing];
  const fresh: PlacedClass[] = []; const unplaced: RoutineNeed[] = [];
  const clash = (n: RoutineNeed, s: RoutineSlot) => placed.some(p => p.day === s.day
    && overlaps(s.start, s.end, p.start, p.end)
    && (p.batchId === n.batchId
      || (!!n.teacherId && p.teacherId === n.teacherId)
      || (!!n.roomId && p.roomId === n.roomId)));
  // Most-constrained first (teacher+room pinned), deterministic order.
  const ordered = [...needs].sort((a, b) =>
    ((b.teacherId ? 1 : 0) + (b.roomId ? 1 : 0)) - ((a.teacherId ? 1 : 0) + (a.roomId ? 1 : 0))
    || String(a.batchId).localeCompare(String(b.batchId)));
  for (const need of ordered) {
    let remaining = Math.max(0, Math.floor(need.sessionsPerWeek));
    const usedDays = new Set<string>();
    for (const slot of slots) {
      if (!remaining) break;
      if (usedDays.has(slot.day)) continue; // spread across days first
      if (clash(need, slot)) continue;
      const p = { ...need, day: slot.day, start: slot.start, end: slot.end };
      placed.push(p); fresh.push(p); usedDays.add(slot.day); remaining--;
    }
    for (const slot of slots) { // second pass: allow same-day repeats
      if (!remaining) break;
      if (clash(need, slot)) continue;
      const p = { ...need, day: slot.day, start: slot.start, end: slot.end };
      placed.push(p); fresh.push(p); remaining--;
    }
    if (remaining > 0) unplaced.push({ ...need, sessionsPerWeek: remaining });
  }
  return { placed: fresh, unplaced };
}

// ---------- 8. Batch transfer / promotion capacity check ----------
export function transferCheck(toBatch: Row, activeInToBatch: number):
  { ok: boolean; reason: string; seatsFree: number | null } {
  const cap = num(toBatch.capacity);
  if (!cap) return { ok: true, reason: 'OK', seatsFree: null };
  const free = cap - activeInToBatch;
  return free > 0 ? { ok: true, reason: 'OK', seatsFree: free }
    : { ok: false, reason: 'Target batch is full', seatsFree: 0 };
}

// ---------- 9. Cheque register ----------
export function chequeSummary(cheques: Row[], today: string, soonDays = 7) {
  const live = cheques.filter(c => ['Received', 'Deposited'].includes(String(c.status ?? 'Received')));
  return { live: live.length,
    livePaisa: live.reduce((s, c) => s + Math.round(num(c.amount)), 0),
    dueSoon: live.filter(c => c.presentation_date
      && daysBetween(today, String(c.presentation_date)) >= 0
      && daysBetween(today, String(c.presentation_date)) <= soonDays),
    overduePresentation: live.filter(c => c.presentation_date
      && daysBetween(String(c.presentation_date), today) > 0),
    bounced: cheques.filter(c => String(c.status) === 'Bounced'),
    clearedPaisa: cheques.filter(c => String(c.status) === 'Cleared')
      .reduce((s, c) => s + Math.round(num(c.amount)), 0) };
}

// ---------- 10. Vendors & purchase orders ----------
export function purchaseSummary(orders: Row[]) {
  const total = (o: Row) => Math.round(num(o.total)) || Math.round(num(o.qty) * num(o.unit_cost));
  const open = orders.filter(o => !['Cancelled', 'Paid'].includes(String(o.status ?? 'Ordered')));
  return { open: open.length,
    orderedPaisa: orders.filter(o => String(o.status) !== 'Cancelled')
      .reduce((s, o) => s + total(o), 0),
    payablePaisa: open.reduce((s, o) => s + Math.max(0, total(o) - Math.round(num(o.paid_amount))), 0),
    awaitingDelivery: orders.filter(o => ['Ordered', 'Partially Received'].includes(String(o.status ?? 'Ordered'))).length };
}

// ---------- 11. Visitor log ----------
export function visitorSummary(visitors: Row[], today: string) {
  const inside = visitors.filter(v => String(v.status ?? 'Inside') === 'Inside');
  return { inside: inside.length,
    today: visitors.filter(v => String(v.visit_date) === today).length,
    stillInsideFromBefore: inside.filter(v => v.visit_date && String(v.visit_date) < today) };
}

// ---------- 12. Leave balances + staff attendance ----------
const inclusiveDays = (from: string, to: string) =>
  Math.max(0, daysBetween(from, to) + 1);
export function leaveBalances(allocations: Row[], leave: Row[], year: number) {
  return allocations.filter(a => num(a.year) === year).map(a => {
    const used = leave.filter(l => String(l.person_type) === String(a.person_type)
      && String(l.person_id) === String(a.person_id)
      && String(l.leave_type) === String(a.leave_type)
      && String(l.status) === 'Approved' && l.from_date
      && String(l.from_date).startsWith(String(year)))
      .reduce((s, l) => s + inclusiveDays(String(l.from_date), String(l.to_date || l.from_date)), 0);
    const allocated = num(a.allocated_days);
    return { personType: String(a.person_type), personId: String(a.person_id),
      leaveType: String(a.leave_type), allocated, used, balance: allocated - used };
  }).sort((a, b) => a.balance - b.balance);
}
export function staffAttendanceSummary(attendance: Row[], month: string) {
  const rows = attendance.filter(a => ['Teacher', 'Staff'].includes(String(a.person_type))
    && String(a.date ?? '').startsWith(month));
  const by = new Map<string, { personType: string; personId: string; present: number; late: number; absent: number; leave: number }>();
  for (const r of rows) {
    const key = `${r.person_type}:${r.person_id}`;
    const e = by.get(key) ?? { personType: String(r.person_type), personId: String(r.person_id),
      present: 0, late: 0, absent: 0, leave: 0 };
    const st = String(r.status);
    if (st === 'Present') e.present++; else if (st === 'Late') { e.present++; e.late++; }
    else if (st === 'Absent') e.absent++; else if (st === 'Leave') e.leave++;
    by.set(key, e);
  }
  return [...by.values()].map(e => ({ ...e,
    pct: (e.present + e.absent) ? Math.round(e.present * 1000 / (e.present + e.absent)) / 10 : 0 }))
    .sort((a, b) => a.pct - b.pct);
}

// ---------- 13. Discount approval control ----------
export function discountNeedsApproval(discountPct: number, limitPct: number): boolean {
  return num(discountPct) > Math.max(0, num(limitPct));
}
export function approvalSummary(approvals: Row[]) {
  const pending = approvals.filter(a => String(a.status ?? 'Pending') === 'Pending');
  return { pending: pending.length,
    pendingPaisa: pending.reduce((s, a) => s + Math.round(num(a.discount_amount)), 0),
    approved: approvals.filter(a => String(a.status) === 'Approved').length,
    rejected: approvals.filter(a => String(a.status) === 'Rejected').length };
}

// ---------- 14. Result recheck / scrutiny ----------
export function recheckSummary(requests: Row[]) {
  const changed = requests.filter(r => String(r.status) === 'Changed');
  return { total: requests.length,
    pending: requests.filter(r => ['Requested', 'Under Review'].includes(String(r.status ?? 'Requested'))).length,
    changed: changed.length,
    unchanged: requests.filter(r => String(r.status) === 'Unchanged').length,
    feePaisa: requests.filter(r => String(r.status) !== 'Rejected')
      .reduce((s, r) => s + Math.round(num(r.fee)), 0),
    deltas: changed.map(r => ({ id: r.id, studentId: r.student_id,
      delta: num(r.revised_marks) - num(r.original_marks) })) };
}

// ---------- 15. Asset depreciation (straight line) ----------
export function depreciatedValuePaisa(costPaisa: number, purchaseDate: string,
  lifeYears: number, today: string): { valuePaisa: number; ageYears: number; fullyDepreciated: boolean } {
  const cost = Math.max(0, Math.round(num(costPaisa)));
  const life = Math.max(1, num(lifeYears) || 5);
  const ageYears = purchaseDate ? Math.max(0, daysBetween(purchaseDate, today) / 365.25) : 0;
  const value = Math.max(0, Math.round(cost * (1 - ageYears / life)));
  return { valuePaisa: value, ageYears: Math.round(ageYears * 10) / 10,
    fullyDepreciated: ageYears >= life };
}

// ---------- 16. Birthdays ----------
export function upcomingBirthdays(students: Row[], today: string, withinDays = 30) {
  const t = Date.parse(today);
  return students.filter(s => s.dob).map(s => {
    const dob = new Date(String(s.dob) + 'T00:00:00Z');
    const now = new Date(t);
    let next = Date.UTC(now.getUTCFullYear(), dob.getUTCMonth(), dob.getUTCDate());
    if (next < t) next = Date.UTC(now.getUTCFullYear() + 1, dob.getUTCMonth(), dob.getUTCDate());
    return { student: s, inDays: Math.round((next - t) / dayMs),
      turning: new Date(next).getUTCFullYear() - dob.getUTCFullYear() };
  }).filter(b => b.inDays <= withinDays).sort((a, b) => a.inDays - b.inDays);
}

// ---------- 17. Recurring expenses + budget vs actual ----------
export function nextDueDate(fromISO: string, frequency: string): string {
  const d = new Date(fromISO + 'T00:00:00Z');
  if (frequency === 'Weekly') d.setUTCDate(d.getUTCDate() + 7);
  else if (frequency === 'Quarterly') d.setUTCMonth(d.getUTCMonth() + 3);
  else if (frequency === 'Yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}
export function recurringDue(recurring: Row[], today: string, withinDays = 7) {
  return recurring.filter(r => String(r.status ?? 'Active') === 'Active' && r.next_due
    && daysBetween(today, String(r.next_due)) <= withinDays)
    .sort((a, b) => String(a.next_due).localeCompare(String(b.next_due)));
}
export function budgetVsActual(budgets: Row[], expenses: Row[]) {
  return budgets.map(b => {
    const actual = expenses.filter(e => String(e.category) === String(b.category)
      && String(e.date ?? '').startsWith(String(b.period_month ?? '')))
      .reduce((s, e) => s + Math.round(num(e.amount)), 0);
    const budget = Math.round(num(b.amount));
    return { id: b.id, name: b.name, category: b.category, period: b.period_month,
      budgetPaisa: budget, actualPaisa: actual, variancePaisa: budget - actual,
      usedPct: budget ? Math.round(actual * 1000 / budget) / 10 : 0,
      over: actual > budget };
  }).sort((a, b) => b.usedPct - a.usedPct);
}

// ---------- 18. WhatsApp click-to-chat link (no API; user clicks) ----------
export function whatsappLink(phone: string, message: string): string | null {
  let digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.startsWith('880')) { /* already international */ }
  else if (digits.startsWith('0')) digits = '880' + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('1')) digits = '880' + digits;
  if (digits.length < 12) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

// ---------- 19. Achievement badges ----------
export function badgeSummary(badges: Row[]) {
  const awarded = badges.filter(b => String(b.status ?? 'Awarded') === 'Awarded');
  const byStudent = new Map<string, number>();
  for (const b of awarded) byStudent.set(String(b.student_id), (byStudent.get(String(b.student_id)) ?? 0) + 1);
  return { awarded: awarded.length,
    students: byStudent.size,
    top: [...byStudent.entries()].map(([studentId, count]) => ({ studentId, count }))
      .sort((a, b) => b.count - a.count).slice(0, 10) };
}
