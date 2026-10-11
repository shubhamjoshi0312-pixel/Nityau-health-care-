import 'package:flutter/material.dart';
import '../../../core/theme/app_colors.dart';

enum CareTaskStatus {
  pending,
  inProgress,
  completed,
  skipped,
  cancelled;

  static CareTaskStatus fromString(String? value) {
    switch (value?.toUpperCase()) {
      case 'IN_PROGRESS':
        return CareTaskStatus.inProgress;
      case 'COMPLETED':
        return CareTaskStatus.completed;
      case 'SKIPPED':
        return CareTaskStatus.skipped;
      case 'CANCELLED':
        return CareTaskStatus.cancelled;
      case 'PENDING':
      default:
        return CareTaskStatus.pending;
    }
  }

  String toServerString() {
    switch (this) {
      case CareTaskStatus.pending:
        return 'PENDING';
      case CareTaskStatus.inProgress:
        return 'IN_PROGRESS';
      case CareTaskStatus.completed:
        return 'COMPLETED';
      case CareTaskStatus.skipped:
        return 'SKIPPED';
      case CareTaskStatus.cancelled:
        return 'CANCELLED';
    }
  }

  String get label {
    switch (this) {
      case CareTaskStatus.pending:
        return 'Pending';
      case CareTaskStatus.inProgress:
        return 'In Progress';
      case CareTaskStatus.completed:
        return 'Completed';
      case CareTaskStatus.skipped:
        return 'Skipped';
      case CareTaskStatus.cancelled:
        return 'Cancelled';
    }
  }

  String get labelHindi {
    switch (this) {
      case CareTaskStatus.pending:
        return 'लंबित';
      case CareTaskStatus.inProgress:
        return 'प्रगति पर';
      case CareTaskStatus.completed:
        return 'पूर्ण';
      case CareTaskStatus.skipped:
        return 'छोड़ा गया';
      case CareTaskStatus.cancelled:
        return 'रद्द';
    }
  }

  Color get color {
    switch (this) {
      case CareTaskStatus.pending:
        return const Color(0xFF64748B); // Slate grey
      case CareTaskStatus.inProgress:
        return AppColors.warning; // Amber
      case CareTaskStatus.completed:
        return AppColors.success; // Green
      case CareTaskStatus.skipped:
        return const Color(0xFF94A3B8); // Muted grey
      case CareTaskStatus.cancelled:
        return AppColors.error; // Red
    }
  }

  Color get backgroundColor {
    switch (this) {
      case CareTaskStatus.pending:
        return const Color(0xFFF1F5F9);
      case CareTaskStatus.inProgress:
        return const Color(0xFFFEF3C7);
      case CareTaskStatus.completed:
        return const Color(0xFFD1FAE5);
      case CareTaskStatus.skipped:
        return const Color(0xFFF1F5F9);
      case CareTaskStatus.cancelled:
        return const Color(0xFFFEE2E2);
    }
  }

  bool get isPending => this == CareTaskStatus.pending;
  bool get isInProgress => this == CareTaskStatus.inProgress;
  bool get isCompleted => this == CareTaskStatus.completed;
  bool get isSkipped => this == CareTaskStatus.skipped;
  bool get isCancelled => this == CareTaskStatus.cancelled;
  bool get isTerminal => isCompleted || isSkipped || isCancelled;
}

enum CareTaskPriority {
  low,
  medium,
  high,
  critical;

  static CareTaskPriority fromString(String? value) {
    switch (value?.toUpperCase()) {
      case 'LOW':
        return CareTaskPriority.low;
      case 'HIGH':
        return CareTaskPriority.high;
      case 'CRITICAL':
        return CareTaskPriority.critical;
      case 'MEDIUM':
      default:
        return CareTaskPriority.medium;
    }
  }

  String get label {
    switch (this) {
      case CareTaskPriority.low:
        return 'Low';
      case CareTaskPriority.medium:
        return 'Medium';
      case CareTaskPriority.high:
        return 'High';
      case CareTaskPriority.critical:
        return 'Critical';
    }
  }

  Color get color {
    switch (this) {
      case CareTaskPriority.low:
        return const Color(0xFF10B981);
      case CareTaskPriority.medium:
        return const Color(0xFF0284C7);
      case CareTaskPriority.high:
        return const Color(0xFFEA580C);
      case CareTaskPriority.critical:
        return const Color(0xFFDC2626);
    }
  }
}

enum CareTaskCategory {
  vitalSigns,
  medication,
  hygieneCare,
  mobility,
  nutrition,
  woundCare,
  catheterCare,
  exercise,
  observation,
  other;

  static CareTaskCategory fromString(String? value) {
    switch (value?.toUpperCase()) {
      case 'VITAL_SIGNS':
        return CareTaskCategory.vitalSigns;
      case 'MEDICATION':
        return CareTaskCategory.medication;
      case 'HYGIENE_CARE':
        return CareTaskCategory.hygieneCare;
      case 'MOBILITY':
        return CareTaskCategory.mobility;
      case 'NUTRITION':
        return CareTaskCategory.nutrition;
      case 'WOUND_CARE':
        return CareTaskCategory.woundCare;
      case 'CATHETER_CARE':
        return CareTaskCategory.catheterCare;
      case 'EXERCISE':
        return CareTaskCategory.exercise;
      case 'OBSERVATION':
        return CareTaskCategory.observation;
      case 'OTHER':
      default:
        return CareTaskCategory.other;
    }
  }

  String get label {
    switch (this) {
      case CareTaskCategory.vitalSigns:
        return 'Vital Signs';
      case CareTaskCategory.medication:
        return 'Medication';
      case CareTaskCategory.hygieneCare:
        return 'Hygiene & Grooming';
      case CareTaskCategory.mobility:
        return 'Mobility & Positioning';
      case CareTaskCategory.nutrition:
        return 'Nutrition & Feeding';
      case CareTaskCategory.woundCare:
        return 'Wound Care';
      case CareTaskCategory.catheterCare:
        return 'Catheter & Elimination';
      case CareTaskCategory.exercise:
        return 'Exercise & Therapy';
      case CareTaskCategory.observation:
        return 'Observation';
      case CareTaskCategory.other:
        return 'General Care';
    }
  }

  IconData get icon {
    switch (this) {
      case CareTaskCategory.vitalSigns:
        return Icons.monitor_heart_outlined;
      case CareTaskCategory.medication:
        return Icons.medication_outlined;
      case CareTaskCategory.hygieneCare:
        return Icons.clean_hands_outlined;
      case CareTaskCategory.mobility:
        return Icons.transfer_within_a_station_outlined;
      case CareTaskCategory.nutrition:
        return Icons.restaurant_outlined;
      case CareTaskCategory.woundCare:
        return Icons.healing_outlined;
      case CareTaskCategory.catheterCare:
        return Icons.opacity_outlined;
      case CareTaskCategory.exercise:
        return Icons.fitness_center_outlined;
      case CareTaskCategory.observation:
        return Icons.visibility_outlined;
      case CareTaskCategory.other:
        return Icons.checklist_outlined;
    }
  }
}

class CareTask {
  final String id;
  final String bookingId;
  final String? assignmentId;
  final String? attendanceId;
  final String title;
  final String? description;
  final CareTaskCategory category;
  final String categoryLabel;
  final CareTaskPriority priority;
  final String priorityLabel;
  final CareTaskStatus status;
  final String statusLabel;
  final bool requiresNurse;
  final String? scheduledTime;
  final String? startedAt;
  final String? completedAt;
  final String? completedByUserId;
  final String? completionNotes;
  final String? skippedReason;
  final String createdAt;
  final String updatedAt;

  const CareTask({
    required this.id,
    required this.bookingId,
    this.assignmentId,
    this.attendanceId,
    required this.title,
    this.description,
    required this.category,
    required this.categoryLabel,
    required this.priority,
    required this.priorityLabel,
    required this.status,
    required this.statusLabel,
    required this.requiresNurse,
    this.scheduledTime,
    this.startedAt,
    this.completedAt,
    this.completedByUserId,
    this.completionNotes,
    this.skippedReason,
    required this.createdAt,
    required this.updatedAt,
  });

  factory CareTask.fromJson(Map<String, dynamic> json) {
    final category = CareTaskCategory.fromString(json['category'] as String?);
    final priority = CareTaskPriority.fromString(json['priority'] as String?);
    final status = CareTaskStatus.fromString(json['status'] as String?);

    return CareTask(
      id: json['id'] as String? ?? '',
      bookingId: json['bookingId'] as String? ?? '',
      assignmentId: json['assignmentId'] as String?,
      attendanceId: json['attendanceId'] as String?,
      title: json['title'] as String? ?? '',
      description: json['description'] as String?,
      category: category,
      categoryLabel: json['categoryLabel'] as String? ?? category.label,
      priority: priority,
      priorityLabel: json['priorityLabel'] as String? ?? priority.label,
      status: status,
      statusLabel: json['statusLabel'] as String? ?? status.label,
      requiresNurse: json['requiresNurse'] as bool? ?? false,
      scheduledTime: json['scheduledTime'] as String?,
      startedAt: json['startedAt'] as String?,
      completedAt: json['completedAt'] as String?,
      completedByUserId: json['completedByUserId'] as String?,
      completionNotes: json['completionNotes'] as String?,
      skippedReason: json['skippedReason'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'bookingId': bookingId,
      'assignmentId': assignmentId,
      'attendanceId': attendanceId,
      'title': title,
      'description': description,
      'category': category.name,
      'categoryLabel': categoryLabel,
      'priority': priority.name,
      'priorityLabel': priorityLabel,
      'status': status.toServerString(),
      'statusLabel': statusLabel,
      'requiresNurse': requiresNurse,
      'scheduledTime': scheduledTime,
      'startedAt': startedAt,
      'completedAt': completedAt,
      'completedByUserId': completedByUserId,
      'completionNotes': completionNotes,
      'skippedReason': skippedReason,
      'createdAt': createdAt,
      'updatedAt': updatedAt,
    };
  }

  CareTask copyWith({
    String? id,
    String? bookingId,
    String? assignmentId,
    String? attendanceId,
    String? title,
    String? description,
    CareTaskCategory? category,
    String? categoryLabel,
    CareTaskPriority? priority,
    String? priorityLabel,
    CareTaskStatus? status,
    String? statusLabel,
    bool? requiresNurse,
    String? scheduledTime,
    String? startedAt,
    String? completedAt,
    String? completedByUserId,
    String? completionNotes,
    String? skippedReason,
    String? createdAt,
    String? updatedAt,
  }) {
    return CareTask(
      id: id ?? this.id,
      bookingId: bookingId ?? this.bookingId,
      assignmentId: assignmentId ?? this.assignmentId,
      attendanceId: attendanceId ?? this.attendanceId,
      title: title ?? this.title,
      description: description ?? this.description,
      category: category ?? this.category,
      categoryLabel: categoryLabel ?? this.categoryLabel,
      priority: priority ?? this.priority,
      priorityLabel: priorityLabel ?? this.priorityLabel,
      status: status ?? this.status,
      statusLabel: statusLabel ?? this.statusLabel,
      requiresNurse: requiresNurse ?? this.requiresNurse,
      scheduledTime: scheduledTime ?? this.scheduledTime,
      startedAt: startedAt ?? this.startedAt,
      completedAt: completedAt ?? this.completedAt,
      completedByUserId: completedByUserId ?? this.completedByUserId,
      completionNotes: completionNotes ?? this.completionNotes,
      skippedReason: skippedReason ?? this.skippedReason,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }
}

class CareTaskSummary {
  final int total;
  final int pending;
  final int inProgress;
  final int completed;
  final int skipped;
  final int cancelled;
  final int completionPercentage;

  const CareTaskSummary({
    this.total = 0,
    this.pending = 0,
    this.inProgress = 0,
    this.completed = 0,
    this.skipped = 0,
    this.cancelled = 0,
    this.completionPercentage = 0,
  });

  factory CareTaskSummary.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const CareTaskSummary();
    return CareTaskSummary(
      total: json['total'] as int? ?? 0,
      pending: json['pending'] as int? ?? 0,
      inProgress: json['inProgress'] as int? ?? 0,
      completed: json['completed'] as int? ?? 0,
      skipped: json['skipped'] as int? ?? 0,
      cancelled: json['cancelled'] as int? ?? 0,
      completionPercentage: json['completionPercentage'] as int? ?? 0,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'total': total,
      'pending': pending,
      'inProgress': inProgress,
      'completed': completed,
      'skipped': skipped,
      'cancelled': cancelled,
      'completionPercentage': completionPercentage,
    };
  }
}

class CareTaskListData {
  final String bookingId;
  final String bookingReference;
  final String? assignmentId;
  final List<CareTask> tasks;
  final CareTaskSummary summary;

  const CareTaskListData({
    required this.bookingId,
    required this.bookingReference,
    this.assignmentId,
    required this.tasks,
    required this.summary,
  });

  factory CareTaskListData.fromJson(Map<String, dynamic> json) {
    final rawTasks = json['tasks'] as List<dynamic>? ?? [];
    final tasks = rawTasks
        .map((t) => CareTask.fromJson(t as Map<String, dynamic>))
        .toList();

    return CareTaskListData(
      bookingId: json['bookingId'] as String? ?? '',
      bookingReference: json['bookingReference'] as String? ?? '',
      assignmentId: json['assignmentId'] as String?,
      tasks: tasks,
      summary: CareTaskSummary.fromJson(json['summary'] as Map<String, dynamic>?),
    );
  }
}
