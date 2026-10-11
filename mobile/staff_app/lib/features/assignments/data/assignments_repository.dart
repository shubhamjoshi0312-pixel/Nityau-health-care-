import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../domain/staff_assignment.dart';
import 'assignments_api_client.dart';

abstract class IAssignmentsRepository {
  Future<List<StaffAssignment>> listAssignments({String? status});
  Future<StaffAssignment> getAssignmentById(String id);
  Future<StaffAssignment> acceptAssignment(String id);
  Future<StaffAssignment> rejectAssignment({
    required String id,
    required String rejectionReason,
  });
}

class AssignmentsRepository implements IAssignmentsRepository {
  final AssignmentsApiClient _apiClient;

  AssignmentsRepository(this._apiClient);

  @override
  Future<List<StaffAssignment>> listAssignments({String? status}) async {
    try {
      final response = await _apiClient.listAssignments(status: status);
      if (response.success && response.data != null) {
        return response.data!
            .map((item) => StaffAssignment.fromJson(item as Map<String, dynamic>))
            .toList();
      }
      throw ServerFailure(response.error?.message ?? 'Failed to load assignments');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<StaffAssignment> getAssignmentById(String id) async {
    try {
      final response = await _apiClient.getAssignmentById(id);
      if (response.success && response.data != null) {
        return StaffAssignment.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Assignment not found');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<StaffAssignment> acceptAssignment(String id) async {
    try {
      final response = await _apiClient.acceptAssignment(id);
      if (response.success && response.data != null) {
        return StaffAssignment.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to accept assignment');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<StaffAssignment> rejectAssignment({
    required String id,
    required String rejectionReason,
  }) async {
    try {
      final response = await _apiClient.rejectAssignment(
        id: id,
        rejectionReason: rejectionReason,
      );
      if (response.success && response.data != null) {
        return StaffAssignment.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to reject assignment');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }
}

final assignmentsApiClientProvider = Provider<AssignmentsApiClient>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return AssignmentsApiClient(apiClient);
});

final assignmentsRepositoryProvider = Provider<IAssignmentsRepository>((ref) {
  final apiClient = ref.watch(assignmentsApiClientProvider);
  return AssignmentsRepository(apiClient);
});
