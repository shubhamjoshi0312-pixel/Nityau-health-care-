class StaffAssignment {
  final String id;
  final String bookingId;
  final String bookingReference;
  final String staffUserId;
  final String? availabilityId;
  final String status;
  final String statusLabel;
  final String assignedAt;
  final String? acceptedAt;
  final String? rejectedAt;
  final String? rejectionReason;
  final String serviceType;
  final String shiftType;
  final String serviceDate;
  final String startDateTime;
  final String endDateTime;
  final String city;
  final String state;
  final String pincode;

  const StaffAssignment({
    required this.id,
    required this.bookingId,
    required this.bookingReference,
    required this.staffUserId,
    this.availabilityId,
    required this.status,
    required this.statusLabel,
    required this.assignedAt,
    this.acceptedAt,
    this.rejectedAt,
    this.rejectionReason,
    required this.serviceType,
    required this.shiftType,
    required this.serviceDate,
    required this.startDateTime,
    required this.endDateTime,
    required this.city,
    required this.state,
    required this.pincode,
  });

  bool get isOffered => status == 'OFFERED';
  bool get isAccepted => status == 'ACCEPTED';
  bool get isRejected => status == 'REJECTED';

  factory StaffAssignment.fromJson(Map<String, dynamic> json) {
    final summary = json['bookingSummary'] as Map<String, dynamic>? ?? {};

    return StaffAssignment(
      id: json['id'] as String? ?? '',
      bookingId: json['bookingId'] as String? ?? '',
      bookingReference: json['bookingReference'] as String? ??
          summary['bookingReference'] as String? ??
          'NA-HC',
      staffUserId: json['staffUserId'] as String? ?? '',
      availabilityId: json['availabilityId'] as String?,
      status: json['status'] as String? ?? 'OFFERED',
      statusLabel: json['statusLabel'] as String? ?? 'Offered',
      assignedAt: json['assignedAt'] as String? ?? '',
      acceptedAt: json['acceptedAt'] as String?,
      rejectedAt: json['rejectedAt'] as String?,
      rejectionReason: json['rejectionReason'] as String?,
      serviceType: summary['serviceType'] as String? ?? 'STAFF_NURSE',
      shiftType: summary['shiftType'] as String? ?? 'MORNING',
      serviceDate: summary['serviceDate'] as String? ?? '',
      startDateTime: summary['startDateTime'] as String? ?? '',
      endDateTime: summary['endDateTime'] as String? ?? '',
      city: summary['city'] as String? ?? '',
      state: summary['state'] as String? ?? '',
      pincode: summary['pincode'] as String? ?? '',
    );
  }
}
