import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { UserRole } from '../src/common/types/roles.enum.js';
import { createManagedUserSchema, MANAGED_USER_ROLES } from '../src/modules/admin/admin.schemas.js';

const validPayload = {
  mobile: '9876543210',
  password: 'SecurePass123',
  fullName: 'Managed Test User',
};

describe('Admin managed-user role allowlist', () => {
  it('allows only the explicitly reviewed managed-user roles', () => {
    for (const role of MANAGED_USER_ROLES) {
      const parsed = createManagedUserSchema.safeParse({ ...validPayload, role });
      assert.equal(parsed.success, true, `expected ${role} to be allowed`);
    }
  });

  it('does not allow SUPER_ADMIN through generic managed-user provisioning', () => {
    const parsed = createManagedUserSchema.safeParse({
      ...validPayload,
      role: UserRole.SUPER_ADMIN,
    });
    assert.equal(parsed.success, false);
  });

  it('keeps the allowlist explicit and excludes any enum role not listed', () => {
    for (const role of Object.values(UserRole)) {
      if (MANAGED_USER_ROLES.includes(role)) continue;
      const parsed = createManagedUserSchema.safeParse({ ...validPayload, role });
      assert.equal(parsed.success, false, `expected ${role} to be blocked`);
    }
  });
});
