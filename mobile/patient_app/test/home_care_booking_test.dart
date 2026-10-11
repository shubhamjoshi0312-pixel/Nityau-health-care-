import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_patient_app/core/network/api_response.dart';
import 'package:nityaayu_patient_app/features/home_care/data/home_care_api_client.dart';
import 'package:nityaayu_patient_app/features/home_care/data/home_care_repository.dart';
import 'package:nityaayu_patient_app/features/home_care/domain/home_care_booking.dart';
import 'package:nityaayu_patient_app/features/home_care/domain/home_care_service_type.dart';
import 'package:nityaayu_patient_app/features/home_care/domain/home_care_shift.dart';

class FakeHomeCareApiClient implements HomeCareApiClient {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  final Map<String, dynamic> sampleBookingJson = {
    'id': 'booking-uuid-1234',
    'bookingReference': 'NA-HC-7K9M2W4X',
    'patientId': 'pat-uuid-999',
    'serviceType': 'STAFF_NURSE',
    'serviceTypeLabel': 'Staff Nurse',
    'shiftType': 'NIGHT',
    'shiftTypeLabel': 'Night Shift (08:00 PM - 08:00 AM Next Day)',
    'serviceDate': '2026-11-20',
    'startDateTime': '2026-11-20T14:30:00.000Z',
    'endDateTime': '2026-11-21T02:30:00.000Z',
    'shiftDisplay': {
      'startTime': '08:00 PM',
      'endTime': '08:00 AM (Next Day)',
      'durationHours': 12,
    },
    'address': {
      'line': 'Flat 402, Green Enclave',
      'landmark': 'Near City Hospital',
      'city': 'Noida',
      'state': 'Uttar Pradesh',
      'pincode': '201301',
    },
    'patientNotes': 'Requires aseptic wound dressing and vital monitoring',
    'careRequirements': 'Experienced bedside nurse',
    'status': 'REQUESTED',
    'statusLabel': 'Booking Requested',
    'cancellationReason': null,
    'cancelledAt': null,
    'isCancellable': true,
    'createdAt': '2026-10-06T10:00:00.000Z',
  };

  @override
  Future<ApiResponse<Map<String, dynamic>>> createBooking(Map<String, dynamic> data) async {
    return ApiResponse(
      success: true,
      data: sampleBookingJson,
    );
  }

  @override
  Future<ApiResponse<List<dynamic>>> getBookings() async {
    return ApiResponse(
      success: true,
      data: [sampleBookingJson],
    );
  }

  @override
  Future<ApiResponse<Map<String, dynamic>>> getBooking(String id) async {
    return ApiResponse(
      success: true,
      data: sampleBookingJson,
    );
  }

  @override
  Future<ApiResponse<Map<String, dynamic>>> cancelBooking(String id, String reason) async {
    final cancelled = Map<String, dynamic>.from(sampleBookingJson);
    cancelled['status'] = 'CANCELLED';
    cancelled['statusLabel'] = 'Cancelled';
    cancelled['cancellationReason'] = reason;
    cancelled['isCancellable'] = false;
    return ApiResponse(
      success: true,
      data: cancelled,
    );
  }
}

void main() {
  group('Home Care Booking Domain & Repository Tests', () {
    late FakeHomeCareApiClient fakeApiClient;
    late HomeCareRepository repository;

    setUp(() {
      fakeApiClient = FakeHomeCareApiClient();
      repository = HomeCareRepository(fakeApiClient);
    });

    test('HomeCareBooking.fromJson accurately parses reference, shift display, and address', () {
      final booking = HomeCareBooking.fromJson(fakeApiClient.sampleBookingJson);

      expect(booking.id, 'booking-uuid-1234');
      expect(booking.bookingReference, 'NA-HC-7K9M2W4X');
      expect(booking.serviceType, HomeCareServiceType.staffNurse);
      expect(booking.shiftType, HomeCareShift.night);
      expect(booking.durationHours, 12);
      expect(booking.startTimeDisplay, '08:00 PM');
      expect(booking.endTimeDisplay, '08:00 AM (Next Day)');
      expect(booking.city, 'Noida');
      expect(booking.pincode, '201301');
      expect(booking.status, HomeCareBookingStatus.requested);
      expect(booking.statusLabel, 'Booking Requested');
      expect(booking.isCancellable, true);
    });

    test('HomeCareRepository.createBooking returns parsed HomeCareBooking', async () async {
      final booking = await repository.createBooking({
        'serviceType': 'STAFF_NURSE',
        'shiftType': 'NIGHT',
      });

      expect(booking.bookingReference, 'NA-HC-7K9M2W4X');
      expect(booking.serviceType, HomeCareServiceType.staffNurse);
    });

    test('HomeCareRepository.getBookings retrieves list of patient bookings', async () async {
      final list = await repository.getBookings();

      expect(list.length, 1);
      expect(list.first.bookingReference, 'NA-HC-7K9M2W4X');
    });

    test('HomeCareRepository.cancelBooking updates status to cancelled with reason', async () async {
      final cancelled = await repository.cancelBooking('booking-uuid-1234', 'Patient discharged');

      expect(cancelled.status, HomeCareBookingStatus.cancelled);
      expect(cancelled.statusLabel, 'Cancelled');
      expect(cancelled.cancellationReason, 'Patient discharged');
      expect(cancelled.isCancellable, false);
    });

    test('HomeCareServiceType enum fallback handles invalid values gracefully', () {
      expect(HomeCareServiceType.fromString('STAFF_NURSE'), HomeCareServiceType.staffNurse);
      expect(HomeCareServiceType.fromString('GDA_CAREGIVER'), HomeCareServiceType.gdaCaregiver);
      expect(HomeCareServiceType.fromString('CRITICAL_CARE_NURSE'), HomeCareServiceType.criticalCareNurse);
      expect(HomeCareServiceType.fromString('UNKNOWN'), HomeCareServiceType.staffNurse);
      expect(HomeCareServiceType.fromString(null), HomeCareServiceType.staffNurse);
    });

    test('HomeCareShift enum correctly maps morning, evening, and night durations', () {
      expect(HomeCareShift.morning.durationHours, 6);
      expect(HomeCareShift.evening.durationHours, 6);
      expect(HomeCareShift.night.durationHours, 12);
    });
  });
}
