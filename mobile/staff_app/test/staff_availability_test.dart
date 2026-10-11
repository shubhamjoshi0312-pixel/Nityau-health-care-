import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_staff_app/features/auth/domain/user_role.dart';
import 'package:nityaayu_staff_app/features/availability/domain/staff_availability.dart';
import 'package:nityaayu_staff_app/features/availability/domain/staff_capability.dart';
import 'package:nityaayu_staff_app/features/availability/domain/staff_shift.dart';

void main() {
  group('Step 3.3: Staff Availability Domain & Serialization Tests', () {
    test('StaffCapability enforces strict role capabilities', () {
      // GDA only caregiver
      final gdaCaps = StaffCapability.getCapabilitiesForRole(UserRole.gda);
      expect(gdaCaps, [StaffCapability.gdaCaregiver]);

      // Staff Nurse
      final nurseCaps = StaffCapability.getCapabilitiesForRole(UserRole.staffNurse);
      expect(nurseCaps.contains(StaffCapability.staffNurse), isTrue);
      expect(nurseCaps.contains(StaffCapability.gdaCaregiver), isTrue);
      expect(nurseCaps.contains(StaffCapability.criticalCareNurse), isFalse);

      // Critical Care / ICU Nurse
      final icuCaps = StaffCapability.getCapabilitiesForRole(UserRole.icuNurse);
      expect(icuCaps.contains(StaffCapability.criticalCareNurse), isTrue);
      expect(icuCaps.contains(StaffCapability.staffNurse), isTrue);
      expect(icuCaps.contains(StaffCapability.gdaCaregiver), isTrue);

      // Unauthorized
      expect(StaffCapability.getCapabilitiesForRole(UserRole.unauthorized), isEmpty);
    });

    test('StaffShift correctly represents authoritative shift windows', () {
      expect(StaffShift.morning.durationHours, 6);
      expect(StaffShift.morning.timingDisplay, '08:00 AM – 02:00 PM');

      expect(StaffShift.evening.durationHours, 6);
      expect(StaffShift.evening.timingDisplay, '02:00 PM – 08:00 PM');

      expect(StaffShift.night.durationHours, 12);
      expect(StaffShift.night.timingDisplay, '08:00 PM – 08:00 AM (Next Day)');
    });

    test('StaffAvailability.fromJson accurately deserializes backend response', () {
      final json = {
        'id': 'avail-uuid-999',
        'userId': 'staff-user-111',
        'professionalId': 'prof-uuid-222',
        'serviceType': 'STAFF_NURSE',
        'serviceTypeLabel': 'Staff Nurse',
        'shiftType': 'NIGHT',
        'shiftTypeLabel': 'Night Shift (08:00 PM - 08:00 AM Next Day)',
        'serviceDate': '2027-03-01',
        'startDateTime': '2027-03-01T20:00:00+05:30',
        'endDateTime': '2027-03-02T08:00:00+05:30',
        'shiftDisplay': {
          'startTime': '08:00 PM',
          'endTime': '08:00 AM (Next Day)',
          'durationHours': 12,
        },
        'status': 'AVAILABLE',
        'statusLabel': 'Available',
        'cancellationReason': null,
        'cancelledAt': null,
        'isCancellable': true,
        'createdAt': '2026-10-06T10:00:00.000Z',
      };

      final availability = StaffAvailability.fromJson(json);

      expect(availability.id, 'avail-uuid-999');
      expect(availability.userId, 'staff-user-111');
      expect(availability.professionalId, 'prof-uuid-222');
      expect(availability.serviceType, StaffCapability.staffNurse);
      expect(availability.shiftType, StaffShift.night);
      expect(availability.durationHours, 12);
      expect(availability.startTimeDisplay, '08:00 PM');
      expect(availability.endTimeDisplay, '08:00 AM (Next Day)');
      expect(availability.status, 'AVAILABLE');
      expect(availability.isCancellable, isTrue);
    });
  });
}
