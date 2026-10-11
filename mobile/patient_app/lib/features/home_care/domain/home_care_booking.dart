import 'home_care_service_type.dart';
import 'home_care_shift.dart';

enum HomeCareBookingStatus {
  requested('REQUESTED', 'Booking Requested'),
  paymentPending('PAYMENT_PENDING', 'Payment Pending'),
  paid('PAID', 'Payment Confirmed'),
  assigning('ASSIGNING', 'Assigning Healthcare Staff'),
  assigned('ASSIGNED', 'Staff Assigned'),
  accepted('ACCEPTED', 'Staff Confirmed'),
  arriving('ARRIVING', 'Staff Arriving'),
  startOtpVerified('START_OTP_VERIFIED', 'Duty Started'),
  inProgress('IN_PROGRESS', 'Care In Progress'),
  completed('COMPLETED', 'Care Completed'),
  settlementPending('SETTLEMENT_PENDING', 'Settlement Pending'),
  settled('SETTLED', 'Settled'),
  cancelled('CANCELLED', 'Cancelled'),
  refunded('REFUNDED', 'Refunded'),
  disputed('DISPUTED', 'Under Dispute');

  final String value;
  final String label;

  const HomeCareBookingStatus(this.value, this.label);

  static HomeCareBookingStatus fromString(String? val) {
    if (val == null) return HomeCareBookingStatus.requested;
    final normalized = val.toUpperCase().trim();
    for (final s in HomeCareBookingStatus.values) {
      if (s.value == normalized) return s;
    }
    return HomeCareBookingStatus.requested;
  }
}

class HomeCareBooking {
  final String id;
  final String bookingReference;
  final String patientId;
  final HomeCareServiceType serviceType;
  final String serviceTypeLabel;
  final HomeCareShift shiftType;
  final String shiftTypeLabel;
  final String serviceDate;
  final String startDateTime;
  final String endDateTime;
  final String startTimeDisplay;
  final String endTimeDisplay;
  final int durationHours;
  final String addressLine;
  final String? landmark;
  final String city;
  final String state;
  final String pincode;
  final String? patientNotes;
  final String? careRequirements;
  final HomeCareBookingStatus status;
  final String statusLabel;
  final String? cancellationReason;
  final String? cancelledAt;
  final bool isCancellable;
  final String createdAt;

  bool get hasActiveShiftOtp =>
      status == HomeCareBookingStatus.accepted ||
      status == HomeCareBookingStatus.arriving ||
      status == HomeCareBookingStatus.startOtpVerified ||
      status == HomeCareBookingStatus.inProgress;

  const HomeCareBooking({
    required this.id,
    required this.bookingReference,
    required this.patientId,
    required this.serviceType,
    required this.serviceTypeLabel,
    required this.shiftType,
    required this.shiftTypeLabel,
    required this.serviceDate,
    required this.startDateTime,
    required this.endDateTime,
    required this.startTimeDisplay,
    required this.endTimeDisplay,
    required this.durationHours,
    required this.addressLine,
    this.landmark,
    required this.city,
    required this.state,
    required this.pincode,
    this.patientNotes,
    this.careRequirements,
    required this.status,
    required this.statusLabel,
    this.cancellationReason,
    this.cancelledAt,
    required this.isCancellable,
    required this.createdAt,
  });

  factory HomeCareBooking.fromJson(Map<String, dynamic> json) {
    final addr = json['address'] as Map<String, dynamic>? ?? {};
    final shiftDisp = json['shiftDisplay'] as Map<String, dynamic>? ?? {};

    return HomeCareBooking(
      id: json['id'] as String? ?? '',
      bookingReference: json['bookingReference'] as String? ?? '',
      patientId: json['patientId'] as String? ?? '',
      serviceType: HomeCareServiceType.fromString(json['serviceType'] as String?),
      serviceTypeLabel: json['serviceTypeLabel'] as String? ?? 'Home Care',
      shiftType: HomeCareShift.fromString(json['shiftType'] as String?),
      shiftTypeLabel: json['shiftTypeLabel'] as String? ?? 'Shift',
      serviceDate: json['serviceDate'] as String? ?? '',
      startDateTime: json['startDateTime'] as String? ?? '',
      endDateTime: json['endDateTime'] as String? ?? '',
      startTimeDisplay: shiftDisp['startTime'] as String? ?? '08:00 AM',
      endTimeDisplay: shiftDisp['endTime'] as String? ?? '02:00 PM',
      durationHours: shiftDisp['durationHours'] as int? ?? 6,
      addressLine: addr['line'] as String? ?? '',
      landmark: addr['landmark'] as String?,
      city: addr['city'] as String? ?? '',
      state: addr['state'] as String? ?? '',
      pincode: addr['pincode'] as String? ?? '',
      patientNotes: json['patientNotes'] as String?,
      careRequirements: json['careRequirements'] as String?,
      status: HomeCareBookingStatus.fromString(json['status'] as String?),
      statusLabel: json['statusLabel'] as String? ?? 'Requested',
      cancellationReason: json['cancellationReason'] as String?,
      cancelledAt: json['cancelledAt'] as String?,
      isCancellable: json['isCancellable'] as bool? ?? false,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}
