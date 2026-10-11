/// ==============================================================================
/// NITYAAYU HEALTHCARE - OFFLINE STORAGE FOUNDATION
/// CLASSIFICATION: FOUNDATION ARCHITECTURE ONLY / NOT YET IMPLEMENTED
/// ==============================================================================
/// This abstraction outlines the contracts for future local encrypted caching,
/// offline queue dispatching, and synchronization conflict resolution.
/// No medical records or clinical data are stored offline in this step.
/// ==============================================================================

abstract class IEncryptedLocalStorage {
  Future<void> writeEncrypted(String key, String value);
  Future<String?> readEncrypted(String key);
  Future<void> deleteKey(String key);
  Future<void> clearVault();
}

enum SyncStatus { pending, syncing, completed, conflicted, failed }

class OfflineQueueItem {
  final String id;
  final String endpoint;
  final String method;
  final Map<String, dynamic> payload;
  final DateTime createdAt;
  final SyncStatus status;
  final int retryCount;

  const OfflineQueueItem({
    required this.id,
    required this.endpoint,
    required this.method,
    required this.payload,
    required this.createdAt,
    this.status = SyncStatus.pending,
    this.retryCount = 0,
  });
}

abstract class IOfflineSyncEngine {
  Future<void> enqueue(OfflineQueueItem item);
  Future<List<OfflineQueueItem>> getPendingQueue();
  Future<void> processSyncQueue();
  Future<void> resolveConflict(String queueItemId, Map<String, dynamic> serverState);
}
