import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../data/home_care_api_client.dart';
import '../data/home_care_repository.dart';
import '../domain/home_care_booking.dart';

final homeCareApiClientProvider = Provider<HomeCareApiClient>((ref) {
  final client = ref.watch(apiClientProvider);
  return HomeCareApiClient(client);
});

final homeCareRepositoryProvider = Provider<IHomeCareRepository>((ref) {
  final apiClient = ref.watch(homeCareApiClientProvider);
  return HomeCareRepository(apiClient);
});

sealed class HomeCareState {
  const HomeCareState();
}

class HomeCareInitial extends HomeCareState {
  const HomeCareInitial();
}

class HomeCareLoading extends HomeCareState {
  final String? message;
  const HomeCareLoading([this.message]);
}

class HomeCareLoaded extends HomeCareState {
  final List<HomeCareBooking> bookings;
  const HomeCareLoaded(this.bookings);
}

class HomeCareError extends HomeCareState {
  final String message;
  final List<HomeCareBooking>? previousBookings;
  const HomeCareError(this.message, [this.previousBookings]);
}

class HomeCareNotifier extends StateNotifier<HomeCareState> {
  final IHomeCareRepository _repository;

  HomeCareNotifier(this._repository) : super(const HomeCareInitial());

  Future<void> loadBookings() async {
    state = const HomeCareLoading('Loading your home care bookings...');
    try {
      final list = await _repository.getBookings();
      state = HomeCareLoaded(list);
    } catch (e) {
      state = HomeCareError(e.toString());
    }
  }

  Future<HomeCareBooking?> createBooking(Map<String, dynamic> data) async {
    try {
      final booking = await _repository.createBooking(data);
      // Refresh list in background if already loaded
      if (state is HomeCareLoaded) {
        final current = (state as HomeCareLoaded).bookings;
        state = HomeCareLoaded([booking, ...current]);
      }
      return booking;
    } catch (e) {
      rethrow;
    }
  }

  Future<bool> cancelBooking(String id, String reason) async {
    try {
      final updated = await _repository.cancelBooking(id, reason);
      if (state is HomeCareLoaded) {
        final current = (state as HomeCareLoaded).bookings;
        final list = current.map((b) => b.id == id ? updated : b).toList();
        state = HomeCareLoaded(list);
      }
      return true;
    } catch (e) {
      return false;
    }
  }
}

final homeCareNotifierProvider = StateNotifierProvider<HomeCareNotifier, HomeCareState>((ref) {
  final repo = ref.watch(homeCareRepositoryProvider);
  return HomeCareNotifier(repo);
});
