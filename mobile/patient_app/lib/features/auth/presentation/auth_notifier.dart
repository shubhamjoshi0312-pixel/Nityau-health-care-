import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/storage/secure_token_storage.dart';
import '../data/auth_api_client.dart';
import '../data/auth_repository.dart';
import '../domain/auth_state.dart';

final secureTokenStorageProvider = Provider<ISecureTokenStorage>((ref) {
  return SecureTokenStorage();
});

final authApiClientProvider = Provider<AuthApiClient>((ref) {
  final storage = ref.watch(secureTokenStorageProvider);
  return AuthApiClient(ApiClient(tokenStorage: storage));
});

final authRepositoryProvider = Provider<IAuthRepository>((ref) {
  final apiClient = ref.watch(authApiClientProvider);
  final tokenStorage = ref.watch(secureTokenStorageProvider);
  return AuthRepository(apiClient: apiClient, tokenStorage: tokenStorage);
});

final authNotifierProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  final repo = ref.watch(authRepositoryProvider);
  return AuthNotifier(repo);
});

final apiClientProvider = Provider<ApiClient>((ref) {
  final storage = ref.watch(secureTokenStorageProvider);
  return ApiClient(
    tokenStorage: storage,
    onSessionExpired: () {
      ref.read(authNotifierProvider.notifier).handleSessionExpired();
    },
  );
});

class AuthNotifier extends StateNotifier<AuthState> {
  final IAuthRepository _repository;

  AuthNotifier(this._repository) : super(const AuthInitial());

  Future<void> checkSession() async {
    state = const AuthLoading('Checking active session...');
    try {
      final session = await _repository.checkCurrentSession();
      if (session != null) {
        state = Authenticated(session);
      } else {
        state = const Unauthenticated();
      }
    } catch (_) {
      state = const Unauthenticated();
    }
  }

  Future<void> requestOtp(String mobile, {String role = 'PATIENT'}) async {
    state = const AuthLoading('Sending verification code...');
    try {
      final expiresIn = await _repository.requestOtp(mobile, role: role);
      state = AuthOtpSent(mobile: mobile, expiresInSeconds: expiresIn);
    } catch (e) {
      state = AuthError(message: e.toString());
    }
  }

  Future<void> verifyOtp(String mobile, String otp) async {
    state = const AuthLoading('Verifying code...');
    try {
      final session = await _repository.verifyOtp(mobile, otp);
      state = Authenticated(session);
    } catch (e) {
      state = AuthError(message: e.toString());
    }
  }

  Future<void> loginWithPassword(String mobile, String password) async {
    state = const AuthLoading('Logging in...');
    try {
      final session = await _repository.loginWithPassword(mobile, password);
      state = Authenticated(session);
    } catch (e) {
      state = AuthError(message: e.toString());
    }
  }

  Future<void> logout() async {
    await _repository.logout();
    state = const Unauthenticated('Logged out successfully');
  }

  void handleSessionExpired() {
    state = const Unauthenticated('Your session has expired. Please log in again.');
  }

  void resetError() {
    if (state is AuthError) {
      state = const Unauthenticated();
    }
  }
}
