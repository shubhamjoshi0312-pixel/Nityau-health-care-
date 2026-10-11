/// ==============================================================================
/// NITYAAYU HEALTHCARE - STAFF OFFLINE STORAGE FOUNDATION
/// CLASSIFICATION: FOUNDATION ARCHITECTURE ONLY / NOT YET IMPLEMENTED
/// ==============================================================================
/// Outlines contracts for future offline shift attendance, bedside vitals queue,
/// and MAR administration synchronization.
/// No clinical observations or patient records are cached offline in this step.
/// ==============================================================================

abstract class IStaffEncryptedStorage {
  Future<void> writeEncrypted(String key, String value);
  Future<String?> readEncrypted(String key);
  Future<void> deleteKey(String key);
  Future<void> clearVault();
}

enum ShiftSyncStatus { pending, inSync, completed, conflict, failed }

class StaffOfflineTaskQueueItem {
  final String taskId;
  final String shiftId;
  final String endpoint;
  final String method;
  final Map<String, dynamic> clinicalPayload;
  final DateTime capturedAt;
  final ShiftSyncStatus status;

  const StaffOfflineTaskQueueItem({
    required this.taskId,
    required this.shiftId,
    required this.endpoint,
    required this.method,
    required this.clinicalPayload,
    required this.capturedAt,
    this.status = ShiftSyncStatus.pending,
  });
}

abstract class IStaffOfflineSyncEngine {
  Future<void> enqueueTask(StaffOfflineTaskQueueItem item);
  Future<List<StaffOfflineTaskQueueItem>> getPendingShiftTasks(String shiftId);
  Future<void> syncPendingRecords();
}
