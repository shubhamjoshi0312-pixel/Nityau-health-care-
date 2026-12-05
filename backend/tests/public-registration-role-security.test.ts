import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { UserRole } from '../src/common/types/roles.enum.js';
import { validateRegisterInput } from '../src/modules/auth/auth.schemas.js';

const validPatientPayload = {
  mobile: '9876543210',
  password: 'SecurePass123',
  fullName: 'Test Patient',
};

describe('Public registration role security', () => {
  it('defaults omitted role to the patient registration path', () => {
    const parsed = validateRegisterInput(validPatientPayload);
    assert.equal(parsed.role, undefined);
  });

  it('accepts an explicitly selected PATIENT role', () => {
    const parsed = validateRegisterInput({ ...validPatientPayload, role: UserRole.PATIENT });
    assert.equal(parsed.role, UserRole.PATIENT);
  });

  it('rejects every non-patient role from public self-registration', () => {
    for (const role of Object.values(UserRole)) {
      if (role === UserRole.PATIENT) continue;
      assert.throws(
        () => validateRegisterInput({ ...validPatientPayload, role }),
        /Public self-registration is limited to PATIENT accounts/
      );
    }
  });

  it('rejects unknown future role values instead of accepting them', () => {
    assert.throws(
      () => validateRegisterInput({ ...validPatientPayload, role: 'AMBULANCE_OPERATOR' }),
      /Invalid enum value|Public self-registration is limited to PATIENT accounts/
    );
  });
});
