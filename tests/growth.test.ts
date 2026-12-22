// Competitor-gap wave 2 logic (docs/COMPETITOR_GAP_CM.md §9).
import { describe, it, expect } from 'vitest';
import {
  checkCoupon, couponDiscount, referralSummary, isSelfReferral, trialFunnel,
  feedbackSummary, doubtQueue, riskScore, generateRoutine, transferCheck,
  chequeSummary, purchaseSummary, visitorSummary, leaveBalances,
  staffAttendanceSummary, discountNeedsApproval, approvalSummary,
  recheckSummary, depreciatedValuePaisa, upcomingBirthdays, nextDueDate,
  recurringDue, budgetVsActual, whatsappLink, badgeSummary,
} from '../src/shared/growth';
import { ENTITIES } from '../src/shared/entities';

const TODAY = '2026-12-22';

describe('wave-2 entities registered with RBAC modules', () => {
  it('all new entities exist exactly once with a known module', () => {
    const keys = ['coupons', 'couponRedemptions', 'referrals', 'trialClasses',
      'feedbackResponses', 'doubtTickets', 'batchTransfers', 'cheques',
      'vendors', 'purchaseOrders', 'visitors', 'leaveAllocations',
      'discountApprovals', 'recheckRequests', 'recurringExpenses', 'budgets',
      'achievementBadges'];
    for (const k of keys) {
      const matches = ENTITIES.filter(e => e.key === k);
      expect(matches, k).toHaveLength(1);
      expect(['admission', 'people', 'academic', 'exam', 'finance', 'admin'])
        .toContain(matches[0].module);
      // BN label for every field (BN mode must not fall back to English)
      for (const f of matches[0].fields) expect(f.bn, `${k}.${f.key}`).toBeTruthy();
    }
  });
});

describe('coupons', () => {
  const coupon = { id: 'c1', code: 'EID20', kind: 'Percent', value_pct: 20,
    max_discount: 50000, starts_on: '2026-12-01', ends_on: '2026-12-31',
    max_uses: 2, status: 'Active' };
  it('percent discount capped at max_discount, integer paisa', () => {
    expect(couponDiscount(coupon, 100000)).toBe(20000);
    expect(couponDiscount(coupon, 1000000)).toBe(50000);
    expect(couponDiscount({ kind: 'Fixed Amount', value_amount: 30000 }, 20000)).toBe(20000);
  });
  it('validates window, status, course and use limit', () => {
    expect(checkCoupon(coupon, [], { today: TODAY, basisPaisa: 100000 }).ok).toBe(true);
    expect(checkCoupon(coupon, [], { today: '2027-01-05', basisPaisa: 1 }).reason)
      .toMatch(/expired/);
    expect(checkCoupon({ ...coupon, status: 'Paused' }, [],
      { today: TODAY, basisPaisa: 1 }).ok).toBe(false);
    const used = [{ coupon_id: 'c1', status: 'Applied' }, { coupon_id: 'c1', status: 'Applied' }];
    expect(checkCoupon(coupon, used, { today: TODAY, basisPaisa: 1 }).reason)
      .toMatch(/limit/);
    // cancelled redemption does not consume the limit
    expect(checkCoupon(coupon, [{ coupon_id: 'c1', status: 'Cancelled' },
      { coupon_id: 'c1', status: 'Applied' }], { today: TODAY, basisPaisa: 100000 }).ok).toBe(true);
    expect(checkCoupon(null, [], { today: TODAY, basisPaisa: 1 }).ok).toBe(false);
  });
});

describe('referrals and trials', () => {
  it('summarises conversion and reward money', () => {
    const s = referralSummary([
      { referrer_name: 'A', status: 'Reward Due', reward_amount: 50000 },
      { referrer_name: 'A', status: 'Reward Paid', reward_amount: 50000 },
      { referrer_name: 'B', status: 'Pending', reward_amount: 50000 },
      { referrer_name: 'B', status: 'Rejected', reward_amount: 50000 },
    ]);
    expect(s.total).toBe(4); expect(s.admitted).toBe(2);
    expect(s.conversionPct).toBe(50);
    expect(s.duePaisa).toBe(50000); expect(s.paidPaisa).toBe(50000);
    expect(s.referrers[0].name).toBe('A');
  });
  it('flags self-referral by phone regardless of +880 prefix', () => {
    expect(isSelfReferral({ referrer_phone: '01712345678', referred_phone: '+8801712345678' })).toBe(true);
    expect(isSelfReferral({ referrer_phone: '01712345678', referred_phone: '01812345678' })).toBe(false);
  });
  it('trial funnel counts attended incl. converted', () => {
    const f = trialFunnel([{ status: 'Booked' }, { status: 'Attended' },
      { status: 'Converted' }, { status: 'No-show' }]);
    expect(f).toMatchObject({ booked: 4, attended: 2, converted: 1, noShow: 1,
      attendPct: 50, convertPct: 50 });
  });
});

describe('feedback and doubts', () => {
  it('averages ratings per teacher/category, counts anonymous', () => {
    const s = feedbackSummary([
      { teacher_id: 't1', rating: 5, anonymous: 1 },
      { teacher_id: 't1', rating: 1 },
      { category: 'Facility', rating: 4 },
      { category: 'Facility', rating: 0 },
    ]);
    expect(s.total).toBe(3); expect(s.anonymous).toBe(1);
    expect(s.groups.find(g => g.key === 't1')).toMatchObject({ count: 2, average: 3, low: 1 });
  });
  it('doubt queue finds overdue open tickets and average wait', () => {
    const q = doubtQueue([
      { status: 'Open', asked_on: '2026-12-10' },
      { status: 'Open', asked_on: '2026-12-21' },
      { status: 'Answered', asked_on: '2026-12-01', answered_on: '2026-12-03' },
    ], TODAY);
    expect(q.open).toBe(2); expect(q.overdue).toHaveLength(1);
    expect(q.avgWaitDays).toBe(2);
  });
});

describe('early-warning risk score', () => {
  it('bands by transparent rules with reasons', () => {
    expect(riskScore({ attendancePct: 95, absenceStreak: 0, marksAvgPct: 80,
      marksTrendPct: 2, dueDays: 0, duePaisa: 0 })).toMatchObject({ score: 0, band: 'Low' });
    const high = riskScore({ attendancePct: 40, absenceStreak: 6, marksAvgPct: 30,
      marksTrendPct: -15, dueDays: 90, duePaisa: 150000 });
    expect(high.band).toBe('High'); expect(high.score).toBe(100);
    expect(high.reasons).toContain('Absence streak');
    expect(riskScore({ attendancePct: 70, absenceStreak: 0, marksAvgPct: null,
      marksTrendPct: null, dueDays: 0, duePaisa: 0 }).band).toBe('Low');
    expect(riskScore({ attendancePct: 70, absenceStreak: 3, marksAvgPct: null,
      marksTrendPct: null, dueDays: 0, duePaisa: 0 }).band).toBe('Watch');
  });
});

describe('automatic routine generator', () => {
  const slots = ['Saturday', 'Sunday', 'Monday', 'Tuesday'].map(day =>
    ({ day, start: '16:00', end: '17:00' }));
  it('places sessions spread across days, clash-free', () => {
    const r = generateRoutine([{ batchId: 'b1', teacherId: 't1', roomId: 'r1', sessionsPerWeek: 3 }], slots);
    expect(r.placed).toHaveLength(3);
    expect(new Set(r.placed.map(p => p.day)).size).toBe(3);
    expect(r.unplaced).toHaveLength(0);
  });
  it('respects existing teacher/room/batch clashes and reports unplaced', () => {
    const existing = slots.map(s => ({ batchId: 'bX', teacherId: 't1', roomId: 'rX',
      sessionsPerWeek: 0, ...s }));
    const r = generateRoutine([{ batchId: 'b1', teacherId: 't1', sessionsPerWeek: 2 }],
      slots, existing);
    expect(r.placed).toHaveLength(0);
    expect(r.unplaced[0].sessionsPerWeek).toBe(2);
  });
  it('two batches sharing a teacher do not double-book', () => {
    const r = generateRoutine([
      { batchId: 'b1', teacherId: 't1', sessionsPerWeek: 4 },
      { batchId: 'b2', teacherId: 't1', sessionsPerWeek: 4 },
    ], slots);
    const keys = r.placed.map(p => `${p.day} ${p.start}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(r.placed.length + r.unplaced.reduce((s, u) => s + u.sessionsPerWeek, 0)).toBe(8);
  });
});

describe('transfers, cheques, purchases, visitors', () => {
  it('transfer capacity check', () => {
    expect(transferCheck({ capacity: 40 }, 39)).toMatchObject({ ok: true, seatsFree: 1 });
    expect(transferCheck({ capacity: 40 }, 40).ok).toBe(false);
    expect(transferCheck({ capacity: 0 }, 999)).toMatchObject({ ok: true, seatsFree: null });
  });
  it('cheque summary buckets', () => {
    const s = chequeSummary([
      { status: 'Received', amount: 100000, presentation_date: '2026-12-25' },
      { status: 'Deposited', amount: 50000, presentation_date: '2026-12-01' },
      { status: 'Bounced', amount: 70000 },
      { status: 'Cleared', amount: 90000 },
    ], TODAY);
    expect(s.live).toBe(2); expect(s.livePaisa).toBe(150000);
    expect(s.dueSoon).toHaveLength(1); expect(s.overduePresentation).toHaveLength(1);
    expect(s.bounced).toHaveLength(1); expect(s.clearedPaisa).toBe(90000);
  });
  it('purchase payable and visitor summary', () => {
    const p = purchaseSummary([
      { status: 'Received', qty: 10, unit_cost: 10000, paid_amount: 40000 },
      { status: 'Cancelled', total: 99900 },
      { status: 'Paid', total: 50000, paid_amount: 50000 },
    ]);
    expect(p.payablePaisa).toBe(60000); expect(p.orderedPaisa).toBe(150000);
    const v = visitorSummary([
      { status: 'Inside', visit_date: TODAY },
      { status: 'Inside', visit_date: '2026-12-20' },
      { status: 'Left', visit_date: TODAY },
    ], TODAY);
    expect(v).toMatchObject({ inside: 2, today: 2 });
    expect(v.stillInsideFromBefore).toHaveLength(1);
  });
});

describe('leave, staff attendance, approvals, recheck', () => {
  it('leave balance subtracts approved leave only', () => {
    const b = leaveBalances(
      [{ person_type: 'Teacher', person_id: 't1', leave_type: 'Casual', year: 2026, allocated_days: 10 }],
      [{ person_type: 'Teacher', person_id: 't1', leave_type: 'Casual',
         status: 'Approved', from_date: '2026-03-01', to_date: '2026-03-03' },
       { person_type: 'Teacher', person_id: 't1', leave_type: 'Casual',
         status: 'Pending', from_date: '2026-04-01', to_date: '2026-04-05' }], 2026);
    expect(b[0]).toMatchObject({ allocated: 10, used: 3, balance: 7 });
  });
  it('staff attendance summary for a month', () => {
    const s = staffAttendanceSummary([
      { person_type: 'Teacher', person_id: 't1', date: '2026-12-01', status: 'Present' },
      { person_type: 'Teacher', person_id: 't1', date: '2026-12-02', status: 'Late' },
      { person_type: 'Teacher', person_id: 't1', date: '2026-12-03', status: 'Absent' },
      { person_type: 'Student', person_id: 's1', date: '2026-12-03', status: 'Absent' },
      { person_type: 'Teacher', person_id: 't1', date: '2026-11-03', status: 'Absent' },
    ], '2026-12');
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ present: 2, late: 1, absent: 1, pct: 66.7 });
  });
  it('discount authority and approval summary', () => {
    expect(discountNeedsApproval(15, 10)).toBe(true);
    expect(discountNeedsApproval(10, 10)).toBe(false);
    expect(approvalSummary([{ status: 'Pending', discount_amount: 20000 },
      { status: 'Approved', discount_amount: 1 }]))
      .toMatchObject({ pending: 1, pendingPaisa: 20000, approved: 1 });
  });
  it('recheck summary with mark deltas', () => {
    const r = recheckSummary([
      { id: '1', student_id: 's1', status: 'Changed', original_marks: 40, revised_marks: 46, fee: 20000 },
      { id: '2', status: 'Requested', fee: 20000 },
      { id: '3', status: 'Rejected', fee: 20000 },
    ]);
    expect(r).toMatchObject({ total: 3, pending: 1, changed: 1, feePaisa: 40000 });
    expect(r.deltas[0].delta).toBe(6);
  });
});

describe('depreciation, birthdays, recurring, budgets, whatsapp, badges', () => {
  it('straight-line depreciation floors at zero', () => {
    const d = depreciatedValuePaisa(10000000, '2024-12-22', 5, TODAY);
    expect(d.ageYears).toBe(2); expect(d.valuePaisa).toBeGreaterThan(5900000);
    expect(d.valuePaisa).toBeLessThan(6100000);
    expect(depreciatedValuePaisa(100000, '2010-01-01', 5, TODAY))
      .toMatchObject({ valuePaisa: 0, fullyDepreciated: true });
  });
  it('upcoming birthdays wrap the year', () => {
    const b = upcomingBirthdays([
      { name: 'A', dob: '2010-12-25' }, { name: 'B', dob: '2011-01-05' },
      { name: 'C', dob: '2010-06-01' }], TODAY, 30);
    expect(b.map(x => x.student.name)).toEqual(['A', 'B']);
    expect(b[0]).toMatchObject({ inDays: 3, turning: 16 });
  });
  it('recurring due + next date; budget vs actual', () => {
    expect(nextDueDate('2026-12-01', 'Monthly')).toBe('2027-01-01');
    expect(nextDueDate('2026-12-01', 'Weekly')).toBe('2026-12-08');
    expect(nextDueDate('2026-12-01', 'Quarterly')).toBe('2027-03-01');
    expect(recurringDue([{ status: 'Active', next_due: '2026-12-25' },
      { status: 'Paused', next_due: '2026-12-23' },
      { status: 'Active', next_due: '2027-02-01' }], TODAY)).toHaveLength(1);
    const b = budgetVsActual(
      [{ id: 'b1', name: 'Rent', category: 'Office Rent', period_month: '2026-12', amount: 3000000 }],
      [{ category: 'Office Rent', date: '2026-12-05', amount: 3200000 },
       { category: 'Office Rent', date: '2026-11-05', amount: 3000000 },
       { category: 'Printing', date: '2026-12-05', amount: 50000 }]);
    expect(b[0]).toMatchObject({ actualPaisa: 3200000, over: true, variancePaisa: -200000 });
  });
  it('whatsapp link normalises BD numbers, rejects junk', () => {
    expect(whatsappLink('01712345678', 'Hello {student}'))
      .toBe('https://wa.me/8801712345678?text=Hello%20%7Bstudent%7D');
    expect(whatsappLink('+880 1712-345678', 'hi')).toContain('wa.me/8801712345678');
    expect(whatsappLink('123', 'hi')).toBeNull();
  });
  it('badge summary', () => {
    const s = badgeSummary([{ student_id: 's1', status: 'Awarded' },
      { student_id: 's1', status: 'Awarded' },
      { student_id: 's2', status: 'Revoked' }]);
    expect(s).toMatchObject({ awarded: 2, students: 1 });
    expect(s.top[0]).toEqual({ studentId: 's1', count: 2 });
  });
});
