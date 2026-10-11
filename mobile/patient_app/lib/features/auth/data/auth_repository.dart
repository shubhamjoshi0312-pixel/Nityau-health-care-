import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../../../core/storage/secure_token_storage.dart';
import '../domain/user_role.dart';
import '../domain/user_session.dart';
import 'auth_api_client.dart';

abstract class IAuthRepository {
  Future<int> requestOtp(String mobile, {String role = 'PATIENT'});
  Future<UserSession> verifyOtp(String mobile, String otp);
  Future<UserSession?> checkCurrentSession();
  Future<void> logout();
}

class AuthRepository implements IAuthRepository {
  final AuthApiClient _apiClient;
  final ISecureTokenStorage _tokenStorage;

  AuthRepository({
    required AuthApiClient apiClient,
    required ISecureTokenStorage tokenStorage,
  })  : _apiClient = apiClient,
        _tokenStorage = tokenStorage;

  @override
  Future<int> requestOtp(String mobile, {String role = 'PATIENT'}) async {
    try {
      final response = await _apiClient.requestOtp(mobile: mobile, role: role);
      if (response.success && response.data != null) {
        return response.data!['expiresInSeconds'] as int? ?? 300;
      }
      throw ServerFailure(response.error?.message ?? 'Failed to dispatch OTP');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<UserSession> verifyOtp(String mobile, String otp) async {
    try {
      final response = await _apiClient.verifyOtp(mobile: mobile, otp: otp);
      if (response.success && response.data != null) {
        final data = response.data!;
        final userData = data['user'] as Map<String, dynamic>;
        final tokens = data['tokens'] as Map<String, dynamic>;

        final accessToken = tokens['accessToken'] as String;
        final refreshToken = tokens['refreshToken'] as String;

        final session = UserSession.fromJson(userData);

        // Securely store credentials
        await _tokenStorage.saveAccessToken(accessToken);
        await _tokenStorage.saveRefreshToken(refreshToken);
        await _tokenStorage.saveUserId(session.userId);
        await _tokenStorage.saveUserRole(session.role.value);
        await _tokenStorage.saveUserMobile(session.mobile);

        return session;
      }
      throw ServerFailure(response.error?.message ?? 'OTP verification failed');
    } on ApiException catch (e) {
      throw AuthFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw AuthFailure(e.toString());
    }
  }

  @override
  Future<UserSession?> checkCurrentSession() async {
    final token = await _tokenStorage.getAccessToken();
    final roleStr = await _tokenStorage.getUserRole();
    final userId = await _tokenStorage.getUserId();
    final mobile = await _tokenStorage.getUserMobile() ?? '';

    if (token != null && token.isNotEmpty && userId != null) {
      return UserSession(
        userId: userId,
        mobile: mobile,
        role: UserRole.fromString(roleStr),
      );
    }
    return null;
  }

  @override
  Future<void> logout() async {
    await _tokenStorage.clearAll();
  }
}
