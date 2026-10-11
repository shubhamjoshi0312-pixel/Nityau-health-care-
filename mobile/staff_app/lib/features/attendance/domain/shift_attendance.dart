class ShiftAttendance {
  final String id;
  final String bookingId;
  final String? bookingReference;
  final String assignmentId;
  final String staffUserId;
  final String scheduledStartAt;
  final String scheduledEndAt;
  final String? actualStartAt;
  final String? actualEndAt;
  final String status;
  final String statusLabel;
  final int? durationMinutes;
  final String createdAt;
  final String updatedAt;

  const ShiftAttendance({
    required this.id,
    required this.bookingId,
    this.bookingReference,
    required this.assignmentId,
    required this.staffUserId,
    required this.scheduledStartAt,
    required this.scheduledEndAt,
    this.actualStartAt,
    this.actualEndAt,
    required this.status,
    required this.statusLabel,
    this.durationMinutes,
    required this.createdAt,
    required this.updatedAt,
  });

  bool get isPending => status == 'PENDING';
  bool get isInProgress => status == 'IN_PROGRESS';
  bool get isCompleted => status == 'COMPLETED';
  bool get isCancelled => status == 'CANCELLED';

  factory ShiftAttendance.fromJson(Map<String, dynamic> json) {
    return ShiftAttendance(
      id: json['id'] as String? ?? '',
      bookingId: json['bookingId'] as String? ?? '',
      bookingReference: json['bookingReference'] as String?,
      assignmentId: json['assignmentId'] as String? ?? '',
      staffUserId: json['staffUserId'] as String? ?? '',
      scheduledStartAt: json['scheduledStartAt'] as String? ?? '',
      scheduledEndAt: json['scheduledEndAt'] as String? ?? '',
      actualStartAt: json['actualStartAt'] as String?,
      actualEndAt: json['actualEndAt'] as String?,
      status: json['status'] as String? ?? 'PENDING',
      statusLabel: json['statusLabel'] as String? ?? 'Pending Shift Start',
      durationMinutes: json['durationMinutes'] as int?,
      createdAt: json['createdAt'] as String? ?? '',
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'bookingId': bookingId,
      'bookingReference': bookingReference,
      'assignmentId': assignmentId,
      'staffUserId': staffUserId,
      'scheduledStartAt': scheduledStartAt,
      'scheduledEndAt': scheduledEndAt,
      'actualStartAt': actualStartAt,
      'actualEndAt': actualEndAt,
      'status': status,
      'statusLabel': statusLabel,
      'durationMinutes': durationMinutes,
      'createdAt': createdAt,
      'updatedAt': updatedAt,
    };
  }
}

class ShiftOtpRequest {
  final String assignmentId;
  final String bookingId;
  final String purpose;
  final String expiresAt;
  final int maxAttempts;
  final String message;
  final String? testOtp;

  const ShiftOtpRequest({
    required this.assignmentId,
    required this.bookingId,
    required this.purpose,
    required this.expiresAt,
    required this.maxAttempts,
    required this.message,
    this.testOtp,
  });

  bool get isStartPurpose => purpose == 'START';
  bool get isEndPurpose => purpose == 'END';

  factory ShiftOtpRequest.fromJson(Map<String, dynamic> json) {
    return ShiftOtpRequest(
      assignmentId: json['assignmentId'] as String? ?? '',
      bookingId: json['bookingId'] as String? ?? '',
      purpose: json['purpose'] as String? ?? 'START',
      expiresAt: json['expiresAt'] as String? ?? '',
      maxAttempts: json['maxAttempts'] as int? ?? 5,
      message: json['message'] as String? ?? '',
      testOtp: json['testOtp'] as String?,
    );
  }
}
