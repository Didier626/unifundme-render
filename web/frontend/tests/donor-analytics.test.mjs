import test from 'node:test';
import assert from 'node:assert/strict';
import { donorAnalytics } from '../src/utils/donorAnalytics.ts';

const entry = (amount, createdAt, investmentStatus = 'completed', extra = {}) => ({ amount, createdAt, investmentStatus, ...extra });

test('multiple contributions on one Bolivian calendar day form one cumulative point', () => {
  const records = [entry(100, '2026-10-13T14:00:00Z'), entry(25.15, '2026-10-12T14:00:00Z'), entry(50.25, '2026-10-12T18:00:00Z')];
  const before = structuredClone(records);
  const result = donorAnalytics(records);
  assert.deepEqual(result.timeline.map(day => [day.monto, day.acumulado]), [[75.4, 75.4], [100, 175.4]]);
  assert.equal(result.average, 175.4 / 3);
  assert.deepEqual(records, before);
});

test('calendar grouping uses Bolivia and distinguishes the same date in different years', () => {
  const result = donorAnalytics([entry(10, '2026-01-01T02:00:00Z'), entry(20, '2025-12-31T20:00:00Z'), entry(40, '2026-12-31T20:00:00Z')]);
  assert.deepEqual(result.timeline.map(day => day.monto), [30, 40]);
  assert.notEqual(result.timeline[0].date, result.timeline[1].date);
});

test('only confirmed contributions enter the chart; refunds use the amount actually returned', () => {
  const result = donorAnalytics([
    entry(100, '2026-01-01T12:00:00Z'), entry(200, '2026-01-01T12:00:00Z', 'refunded', { refundedAmount: 200 }),
    entry(300, '2026-01-01T12:00:00Z', 'partially_refunded', { refundedAmount: 50 }),
    entry(400, '2026-01-01T12:00:00Z', 'pending'), entry(500, '2026-01-01T12:00:00Z', 'failed'),
  ]);
  assert.equal(result.average, 100);
  assert.deepEqual(result.timeline.map(day => day.acumulado), [100]);
  assert.equal(result.refunded, 250);
});

test('refund-only histories and older complete refunds remain useful without inventing partial amounts', () => {
  const result = donorAnalytics([entry(80, '2026-01-01T12:00:00Z', 'refunded'), entry(90, '2026-01-01T12:00:00Z', 'partially_refunded')]);
  assert.deepEqual(result, { average: 0, refunded: 80, timeline: [] });
  assert.deepEqual(donorAnalytics([]), { average: 0, refunded: 0, timeline: [] });
});
