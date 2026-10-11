import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../data/profile_api_client.dart';
import '../data/profile_repository.dart';
import '../domain/patient_profile.dart';
import '../domain/profile_state.dart';

final profileApiClientProvider = Provider<ProfileApiClient>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return ProfileApiClient(apiClient);
});

final profileRepositoryProvider = Provider<IProfileRepository>((ref) {
  final apiClient = ref.watch(profileApiClientProvider);
  return ProfileRepository(apiClient);
});

final profileNotifierProvider = StateNotifierProvider<ProfileNotifier, ProfileState>((ref) {
  final repository = ref.watch(profileRepositoryProvider);
  return ProfileNotifier(repository);
});

class ProfileNotifier extends StateNotifier<ProfileState> {
  final IProfileRepository _repository;

  ProfileNotifier(this._repository) : super(const ProfileInitial());

  Future<void> loadProfile() async {
    state = const ProfileLoading('Loading your health profile...');
    try {
      final profile = await _repository.getProfile();
      state = ProfileLoaded(profile);
    } catch (e) {
      state = ProfileError(e.toString());
    }
  }

  Future<bool> updateProfile(Map<String, dynamic> data) async {
    final current = state is ProfileLoaded ? (state as ProfileLoaded).profile : null;
    if (current != null) {
      state = ProfileUpdating(current);
    } else {
      state = const ProfileLoading('Saving changes...');
    }

    try {
      final updated = await _repository.updateProfile(data);
      state = ProfileLoaded(updated);
      return true;
    } catch (e) {
      state = ProfileError(e.toString(), current);
      return false;
    }
  }
}
