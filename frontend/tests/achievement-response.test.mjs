import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAchievementDate,
  getAchievementErrorMessage,
  getAchievementRequestStatus,
  normalizeAchievementsResponse,
} from '../src/lib/achievement-response.ts';

test('empty, null, and blank responses normalize to an empty list', () => {
  assert.deepEqual(normalizeAchievementsResponse(undefined), []);
  assert.deepEqual(normalizeAchievementsResponse(null), []);
  assert.deepEqual(normalizeAchievementsResponse(''), []);
  assert.deepEqual(normalizeAchievementsResponse('   '), []);
  assert.deepEqual(normalizeAchievementsResponse([]), []);
});

test('one and multiple records preserve their available fields', () => {
  const one = [{ id: 7, title: 'Award', description: 'Placed first' }];
  const many = [...one, { id: 8, title: 'Certificate', issuer: 'SBIT', issue_date: '2026-02-10' }];

  assert.deepEqual(normalizeAchievementsResponse(one), one);
  assert.deepEqual(normalizeAchievementsResponse(many), many);
  assert.deepEqual(normalizeAchievementsResponse({ items: many }), many);
});

test('missing optional fields remain valid', () => {
  const record = { id: 9, title: 'Participation' };
  assert.deepEqual(normalizeAchievementsResponse([record]), [record]);
});

test('unexpected response shapes and invalid records are actual errors', () => {
  assert.throws(() => normalizeAchievementsResponse({ data: [] }), /unexpected response/);
  assert.throws(() => normalizeAchievementsResponse([null]), /invalid achievement record/);
  assert.throws(() => normalizeAchievementsResponse([{ id: 1 }]), /invalid achievement record/);
});

test('date formatting safely handles missing and invalid dates', () => {
  assert.equal(formatAchievementDate(null), null);
  assert.equal(formatAchievementDate('not-a-date'), null);
  assert.ok(formatAchievementDate('2026-02-10'));
});

test('authentication and backend failures remain distinguishable', () => {
  assert.equal(getAchievementRequestStatus({ response: { status: 401 } }), 401);
  assert.match(getAchievementErrorMessage({ response: { status: 401 } }), /session has expired/i);
  assert.match(getAchievementErrorMessage({ response: { status: 403 } }), /not allowed/i);
  assert.equal(
    getAchievementErrorMessage({ response: { status: 500, data: { detail: 'Database unavailable' } } }),
    'Database unavailable',
  );
  assert.match(getAchievementErrorMessage(new Error('Network failed')), /Network failed/);
});

