import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../domain/staff_availability.dart';
import 'availability_api_client.dart';

abstract class IAvailabilityRepository {
  Future<StaffAvailability> createAvailability({
    required String serviceDate,
    required String shiftType,
    required String serviceType,
  });
  Future<List<StaffAvailability>> listAvailabilities();
  Future<StaffAvailability> getAvailabilityById(String id);
  Future<StaffAvailability> cancelAvailability({
    required String id,
    required String reason,
  });
}

class AvailabilityRepository implements IAvailabilityRepository {
  final AvailabilityApiClient _apiClient;

  AvailabilityRepository(this._apiClient);

  @override
  Future<StaffAvailability> createAvailability({
    required String serviceDate,
    required String shiftType,
    required String serviceType,
  }) async {
    try {
      final response = await _apiClient.createAvailability(
        serviceDate: serviceDate,
        shiftType: shiftType,
        serviceType: serviceType,
      );
      if (response.success && response.data != null) {
        return StaffAvailability.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to declare availability');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<List<StaffAvailability>> listAvailabilities() async {
    try {
      final response = await _apiClient.listAvailabilities();
      if (response.success && response.data != null) {
        return response.data!
            .map((item) => StaffAvailability.fromJson(item as Map<String, dynamic>))
            .toList();
      }
      throw ServerFailure(response.error?.message ?? 'Failed to load availability declarations');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<StaffAvailability> getAvailabilityById(String id) async {
    try {
      final response = await _apiClient.getAvailabilityById(id);
      if (response.success && response.data != null) {
        return StaffAvailability.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Availability record not found');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<StaffAvailability> cancelAvailability({
    required String id,
    required String reason,
  }) async {
    try {
      final response = await _apiClient.cancelAvailability(id: id, reason: reason);
      if (response.success && response.data != null) {
        return StaffAvailability.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to cancel availability');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }
}

final availabilityApiClientProvider = Provider<AvailabilityApiClient>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return AvailabilityApiClient(apiClient);
});

final availabilityRepositoryProvider = Provider<IAvailabilityRepository>((ref) {
  final apiClient = ref.watch(availabilityApiClientProvider);
  return AvailabilityRepository(apiClient);
});
