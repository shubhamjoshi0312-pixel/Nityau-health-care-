import 'package:flutter/material.dart';

enum ShiftSummaryStatus {
  submitted,
  finalized;

  static ShiftSummaryStatus fromString(String? value) {
    switch (value?.toUpperCase()) {
      case 'FINALIZED':
        return ShiftSummaryStatus.finalized;
      case 'SUBMITTED':
      default:
        return ShiftSummaryStatus.submitted;
    }
  }

  String toServerString() {
    switch (this) {
      case ShiftSummaryStatus.finalized:
        return 'FINALIZED';
      case ShiftSummaryStatus.submitted:
        return 'SUBMITTED';
    }
  }

  String get label {
    switch (this) {
      case ShiftSummaryStatus.finalized:
        return 'Finalized';
      case ShiftSummaryStatus.submitted:
        return 'Submitted';
    }
  }

  String get labelHindi {
    switch (this) {
      case ShiftSummaryStatus.finalized:
        return 'अंतिम रूप दिया गया (स्थायी)';
      case ShiftSummaryStatus.submitted:
        return 'प्रस्तुत किया गया (समीक्षाधीन)';
    }
  }

  Color get color {
    switch (this) {
      case ShiftSummaryStatus.finalized:
        return const Color(0xFF2E7D32); // Deep Green
      case ShiftSummaryStatus.submitted:
        return const Color(0xFF006699); // Clinical Blue
    }
  }
}

class ShiftSummary {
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
  final ShiftSummaryStatus status;
  final String statusLabel;
  final DateTime submittedAt;
  final DateTime? finalizedAt;
  final DateTime createdAt;
  final DateTime updatedAt;

  const ShiftSummary({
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
    required this.createdAt,
    required this.updatedAt,
  });

  bool get isFinalized => status == ShiftSummaryStatus.finalized;
  bool get isSubmitted => status == ShiftSummaryStatus.submitted;

  bool get hasHandoverNotes => handoverNotes != null && handoverNotes!.trim().isNotEmpty;
  bool get hasServiceHighlights => serviceHighlights != null && serviceHighlights!.trim().isNotEmpty;
  bool get hasPendingItems => pendingItems != null && pendingItems!.trim().isNotEmpty;

  factory ShiftSummary.fromJson(Map<String, dynamic> json) {
    return ShiftSummary(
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
      status: ShiftSummaryStatus.fromString(json['status'] as String?),
      statusLabel: json['statusLabel'] as String? ?? 'Submitted',
      submittedAt: json['submittedAt'] != null
          ? DateTime.tryParse(json['submittedAt'] as String) ?? DateTime.now()
          : DateTime.now(),
      finalizedAt: json['finalizedAt'] != null
          ? DateTime.tryParse(json['finalizedAt'] as String)
          : null,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'] as String) ?? DateTime.now()
          : DateTime.now(),
      updatedAt: json['updatedAt'] != null
          ? DateTime.tryParse(json['updatedAt'] as String) ?? DateTime.now()
          : DateTime.now(),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'bookingId': bookingId,
      'bookingReference': bookingReference,
      'assignmentId': assignmentId,
      'attendanceId': attendanceId,
      'submittedByUserId': submittedByUserId,
      'summary': summary,
      'handoverNotes': handoverNotes,
      'serviceHighlights': serviceHighlights,
      'pendingItems': pendingItems,
      'status': status.toServerString(),
      'statusLabel': statusLabel,
      'submittedAt': submittedAt.toIso8601String(),
      'finalizedAt': finalizedAt?.toIso8601String(),
      'createdAt': createdAt.toIso8601String(),
      'updatedAt': updatedAt.toIso8601String(),
    };
  }
}
