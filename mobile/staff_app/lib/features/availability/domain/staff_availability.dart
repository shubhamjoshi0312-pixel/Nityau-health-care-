import 'staff_capability.dart';
import 'staff_shift.dart';

class StaffAvailability {
  final String id;
  final String userId;
  final String? professionalId;
  final StaffCapability serviceType;
  final String serviceTypeLabel;
  final StaffShift shiftType;
  final String shiftTypeLabel;
  final String serviceDate;
  final String startDateTime;
  final String endDateTime;
  final String startTimeDisplay;
  final String endTimeDisplay;
  final int durationHours;
  final String status;
  final String statusLabel;
  final String? cancellationReason;
  final String? cancelledAt;
  final bool isCancellable;
  final String createdAt;

  const StaffAvailability({
    required this.id,
    required this.userId,
    this.professionalId,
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
    required this.status,
    required this.statusLabel,
    this.cancellationReason,
    this.cancelledAt,
    required this.isCancellable,
    required this.createdAt,
  });

  factory StaffAvailability.fromJson(Map<String, dynamic> json) {
    final shiftDisplay = json['shiftDisplay'] as Map<String, dynamic>? ?? {};

    return StaffAvailability(
      id: json['id'] as String? ?? '',
      userId: json['userId'] as String? ?? '',
      professionalId: json['professionalId'] as String?,
      serviceType: StaffCapability.fromString(json['serviceType'] as String? ?? ''),
      serviceTypeLabel: json['serviceTypeLabel'] as String? ?? '',
      shiftType: StaffShift.fromString(json['shiftType'] as String? ?? ''),
      shiftTypeLabel: json['shiftTypeLabel'] as String? ?? '',
      serviceDate: json['serviceDate'] as String? ?? '',
      startDateTime: json['startDateTime'] as String? ?? '',
      endDateTime: json['endDateTime'] as String? ?? '',
      startTimeDisplay: shiftDisplay['startTime'] as String? ?? '',
      endTimeDisplay: shiftDisplay['endTime'] as String? ?? '',
      durationHours: (shiftDisplay['durationHours'] as num?)?.toInt() ?? 6,
      status: json['status'] as String? ?? 'AVAILABLE',
      statusLabel: json['statusLabel'] as String? ?? 'Available',
      cancellationReason: json['cancellationReason'] as String?,
      cancelledAt: json['cancelledAt'] as String?,
      isCancellable: json['isCancellable'] as bool? ?? false,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}
