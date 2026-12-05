import test from 'node:test';
import assert from 'node:assert/strict';
import { registerZodSchema } from '../src/modules/auth/auth.schemas.js';
import { UserRole } from '../src/common/types/roles.enum.js';

const patientPayload = {
  mobile: '9876543210',
  password: 'HealthPass123',
  fullName: 'Todabhim Patient',
  role: UserRole.PATIENT,
};

test('patient registration requires the exact Todabhim PIN 321611', () => {
  const valid = registerZodSchema.safeParse({ ...patientPayload, postalCode: '321611' });
  assert.equal(valid.success, true);

  const missing = registerZodSchema.safeParse(patientPayload);
  assert.equal(missing.success, false);
  if (!missing.success) {
    assert.ok(missing.error.issues.some((issue) => issue.path.includes('postalCode')));
  }

  for (const postalCode of ['321610', '321612', '123456', '32161', '3216110', 'abcdef']) {
    const invalid = registerZodSchema.safeParse({ ...patientPayload, postalCode });
    assert.equal(invalid.success, false, `PIN ${postalCode} must be rejected`);
  }
});

test('patient role defaults to patient and still requires Todabhim PIN', () => {
  const missing = registerZodSchema.safeParse({
    mobile: '9876543210',
    password: 'HealthPass123',
    fullName: 'Todabhim Patient',
  });
  assert.equal(missing.success, false);
  const valid = registerZodSchema.safeParse({
    mobile: '9876543210',
    password: 'HealthPass123',
    fullName: 'Todabhim Patient',
    postalCode: '321611',
  });
  assert.equal(valid.success, true);
});

test('partner self-registration is not restricted by patient pilot PIN gate', () => {
  const partner = registerZodSchema.safeParse({
    mobile: '9876543210',
    password: 'HealthPass123',
    fullName: 'Local Doctor',
    role: UserRole.DOCTOR,
  });
  assert.equal(partner.success, true);
});
