class PatientCareTask {
  final String id;
  final String bookingId;
  final String title;
  final String? description;
  final String category;
  final String categoryLabel;
  final String priority;
  final String priorityLabel;
  final String status;
  final String statusLabel;
  final bool requiresNurse;
  final String? scheduledTime;
  final String? startedAt;
  final String? completedAt;
  final String? completionNotes;
  final String? skippedReason;

  const PatientCareTask({
    required this.id,
    required this.bookingId,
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
    this.completionNotes,
    this.skippedReason,
  });

  factory PatientCareTask.fromJson(Map<String, dynamic> json) {
    return PatientCareTask(
      id: json['id'] as String? ?? '',
      bookingId: json['bookingId'] as String? ?? '',
      title: json['title'] as String? ?? '',
      description: json['description'] as String?,
      category: json['category'] as String? ?? 'OTHER',
      categoryLabel: json['categoryLabel'] as String? ?? 'General Care',
      priority: json['priority'] as String? ?? 'MEDIUM',
      priorityLabel: json['priorityLabel'] as String? ?? 'Medium',
      status: json['status'] as String? ?? 'PENDING',
      statusLabel: json['statusLabel'] as String? ?? 'Pending',
      requiresNurse: json['requiresNurse'] as bool? ?? false,
      scheduledTime: json['scheduledTime'] as String?,
      startedAt: json['startedAt'] as String?,
      completedAt: json['completedAt'] as String?,
      completionNotes: json['completionNotes'] as String?,
      skippedReason: json['skippedReason'] as String?,
    );
  }

  bool get isCompleted => status.toUpperCase() == 'COMPLETED';
  bool get isInProgress => status.toUpperCase() == 'IN_PROGRESS';
  bool get isSkipped => status.toUpperCase() == 'SKIPPED';
  bool get isPending => status.toUpperCase() == 'PENDING';
}

class PatientCareTaskSummary {
  final int total;
  final int pending;
  final int inProgress;
  final int completed;
  final int skipped;
  final int cancelled;
  final int completionPercentage;

  const PatientCareTaskSummary({
    this.total = 0,
    this.pending = 0,
    this.inProgress = 0,
    this.completed = 0,
    this.skipped = 0,
    this.cancelled = 0,
    this.completionPercentage = 0,
  });

  factory PatientCareTaskSummary.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const PatientCareTaskSummary();
    return PatientCareTaskSummary(
      total: json['total'] as int? ?? 0,
      pending: json['pending'] as int? ?? 0,
      inProgress: json['inProgress'] as int? ?? 0,
      completed: json['completed'] as int? ?? 0,
      skipped: json['skipped'] as int? ?? 0,
      cancelled: json['cancelled'] as int? ?? 0,
      completionPercentage: json['completionPercentage'] as int? ?? 0,
    );
  }
}

class PatientCareTaskListData {
  final String bookingId;
  final String bookingReference;
  final List<PatientCareTask> tasks;
  final PatientCareTaskSummary summary;

  const PatientCareTaskListData({
    required this.bookingId,
    required this.bookingReference,
    required this.tasks,
    required this.summary,
  });

  factory PatientCareTaskListData.fromJson(Map<String, dynamic> json) {
    final rawTasks = json['tasks'] as List<dynamic>? ?? [];
    final tasks = rawTasks
        .map((t) => PatientCareTask.fromJson(t as Map<String, dynamic>))
        .toList();

    return PatientCareTaskListData(
      bookingId: json['bookingId'] as String? ?? '',
      bookingReference: json['bookingReference'] as String? ?? '',
      tasks: tasks,
      summary: PatientCareTaskSummary.fromJson(json['summary'] as Map<String, dynamic>?),
    );
  }
}
