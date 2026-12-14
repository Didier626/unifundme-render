import test from 'node:test';
import assert from 'node:assert/strict';
import { administrativeRole, administrativeDestination } from '../src/utils/administrativeAccount.ts';

const values = new Map();
globalThis.localStorage = { getItem: key => values.get(key) ?? null };
function session(role, level) {
  values.clear(); values.set('accessToken', 'confirmed-session'); values.set('userRole', role);
  if (level) values.set('adminAccessLevel', level);
}

test('old admin sessions with a donor role still open administrative profile and settings', () => {
  session('investor', 'admin');
  assert.equal(administrativeRole(), 'admin');
  assert.equal(administrativeDestination('/profile'), '/admin/profile');
  assert.equal(administrativeDestination('/account-settings'), '/admin/account-settings');
  assert.equal(administrativeDestination('/notifications'), '/admin/notifications');
  for (const path of ['/dashboard', '/campaign-invitations', '/shared-campaigns', '/saved-campaigns', '/explore', '/donatok']) {
    assert.equal(administrativeDestination(path), '/admin');
  }
});

test('superadmin keeps its own home while both administrative roles retain account recovery routes', () => {
  session('super_admin');
  assert.equal(administrativeDestination('/'), '/superadmin');
  assert.equal(administrativeDestination('/superadmin'), null);
  for (const role of ['admin', 'super_admin']) {
    session(role);
    assert.equal(administrativeDestination('/chat'), '/admin/chat');
    assert.equal(administrativeDestination('/chat/conversation'), '/admin/chat/conversation');
    assert.equal(administrativeDestination('/admin/chat/conversation'), null);
    for (const path of ['/admin', '/admin/profile', '/admin/account-settings', '/login', '/auth/callback', '/forgot-password', '/reset-password', '/verify-email']) {
      assert.equal(administrativeDestination(path), null);
    }
  }
  session('admin'); assert.equal(administrativeDestination('/superadmin'), '/admin');
});

test('a normal account or stale stored role without a token is never an administrative session', () => {
  session('investor'); assert.equal(administrativeRole(), null);
  session('entrepreneur'); assert.equal(administrativeDestination('/profile'), null);
  assert.equal(administrativeDestination('/chat/conversation'), null);
  session('admin'); values.delete('accessToken');
  assert.equal(administrativeRole(), null);
  assert.equal(administrativeDestination('/'), null);
});
