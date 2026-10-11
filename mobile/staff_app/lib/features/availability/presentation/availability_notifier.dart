import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../data/availability_repository.dart';
import '../domain/staff_availability.dart';
import '../domain/staff_capability.dart';
import '../domain/staff_shift.dart';

class AvailabilityState {
  final List<StaffAvailability> availabilities;
  final bool isLoading;
  final bool isSubmitting;
  final String? errorMessage;
  final String? successMessage;

  const AvailabilityState({
    this.availabilities = const [],
    this.isLoading = false,
    this.isSubmitting = false,
    this.errorMessage,
    this.successMessage,
  });

  AvailabilityState copyWith({
    List<StaffAvailability>? availabilities,
    bool? isLoading,
    bool? isSubmitting,
    String? errorMessage,
    String? successMessage,
    bool clearError = false,
    bool clearSuccess = false,
  }) {
    return AvailabilityState(
      availabilities: availabilities ?? this.availabilities,
      isLoading: isLoading ?? this.isLoading,
      isSubmitting: isSubmitting ?? this.isSubmitting,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      successMessage: clearSuccess ? null : (successMessage ?? this.successMessage),
    );
  }
}

class AvailabilityNotifier extends StateNotifier<AvailabilityState> {
  final IAvailabilityRepository _repository;

  AvailabilityNotifier(this._repository) : super(const AvailabilityState()) {
    loadAvailabilities();
  }

  Future<void> loadAvailabilities() async {
    state = state.copyWith(isLoading: true, clearError: true, clearSuccess: true);
    try {
      final list = await _repository.listAvailabilities();
      state = state.copyWith(
        isLoading: false,
        availabilities: list,
      );
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
    }
  }

  Future<bool> createAvailability({
    required String serviceDate,
    required StaffShift shift,
    required StaffCapability capability,
  }) async {
    state = state.copyWith(isSubmitting: true, clearError: true, clearSuccess: true);
    try {
      final created = await _repository.createAvailability(
        serviceDate: serviceDate,
        shiftType: shift.wireValue,
        serviceType: capability.wireValue,
      );
      state = state.copyWith(
        isSubmitting: false,
        availabilities: [created, ...state.availabilities],
        successMessage: 'Shift availability declared successfully (${created.shiftTypeLabel})',
      );
      return true;
    } catch (e) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      return false;
    }
  }

  Future<bool> cancelAvailability({
    required String id,
    required String reason,
  }) async {
    state = state.copyWith(isSubmitting: true, clearError: true, clearSuccess: true);
    try {
      final updated = await _repository.cancelAvailability(id: id, reason: reason);
      state = state.copyWith(
        isSubmitting: false,
        availabilities: state.availabilities
            .map((a) => a.id == id ? updated : a)
            .toList(),
        successMessage: 'Shift availability cancelled successfully',
      );
      return true;
    } catch (e) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      return false;
    }
  }

  void clearMessages() {
    state = state.copyWith(clearError: true, clearSuccess: true);
  }
}

final availabilityNotifierProvider =
    StateNotifierProvider<AvailabilityNotifier, AvailabilityState>((ref) {
  final repository = ref.watch(availabilityRepositoryProvider);
  return AvailabilityNotifier(repository);
});
