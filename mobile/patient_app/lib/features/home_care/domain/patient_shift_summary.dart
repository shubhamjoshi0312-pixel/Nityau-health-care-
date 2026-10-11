class PatientShiftSummary {
  final String id;
  final String bookingId;
  final String bookingReference;
  final String assignmentId;
  final String attendanceId;
  final String submittedByUserId;
  final String summary;
  final String? handoverNotes;
  final String? serviceHighlights;
  final String? pendingItems;
  final String status;
  final String statusLabel;
  final DateTime submittedAt;
  final DateTime? finalizedAt;

  const PatientShiftSummary({
    required this.id,
    required this.bookingId,
    required this.bookingReference,
    required this.assignmentId,
    required this.attendanceId,
    required this.submittedByUserId,
    required this.summary,
    this.handoverNotes,
    this.serviceHighlights,
    this.pendingItems,
    required this.status,
    required this.statusLabel,
    required this.submittedAt,
    this.finalizedAt,
  });

  bool get isFinalized => status.toUpperCase() == 'FINALIZED';
  bool get hasHandoverNotes => handoverNotes != null && handoverNotes!.trim().isNotEmpty;
  bool get hasServiceHighlights => serviceHighlights != null && serviceHighlights!.trim().isNotEmpty;
  bool get hasPendingItems => pendingItems != null && pendingItems!.trim().isNotEmpty;

  factory PatientShiftSummary.fromJson(Map<String, dynamic> json) {
    return PatientShiftSummary(
      id: json['id'] as String? ?? '',
      bookingId: json['bookingId'] as String? ?? '',
      bookingReference: json['bookingReference'] as String? ?? '',
      assignmentId: json['assignmentId'] as String? ?? '',
      attendanceId: json['attendanceId'] as String? ?? '',
      submittedByUserId: json['submittedByUserId'] as String? ?? '',
      summary: json['summary'] as String? ?? '',
      handoverNotes: json['handoverNotes'] as String?,
      serviceHighlights: json['serviceHighlights'] as String?,
      pendingItems: json['pendingItems'] as String?,
      status: json['status'] as String? ?? 'SUBMITTED',
      statusLabel: json['statusLabel'] as String? ?? 'Submitted',
      submittedAt: json['submittedAt'] != null
          ? DateTime.tryParse(json['submittedAt'] as String) ?? DateTime.now()
          : DateTime.now(),
      finalizedAt: json['finalizedAt'] != null
          ? DateTime.tryParse(json['finalizedAt'] as String)
          : null,
    );
  }
}
