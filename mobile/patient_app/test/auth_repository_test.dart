import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_patient_app/core/network/api_response.dart';
import 'package:nityaayu_patient_app/features/auth/data/auth_api_client.dart';
import 'package:nityaayu_patient_app/features/auth/data/auth_repository.dart';
import 'package:nityaayu_patient_app/features/auth/domain/user_role.dart';
import 'secure_storage_test.dart';

class FakeAuthApiClient implements AuthApiClient {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  Future<ApiResponse<Map<String, dynamic>>> requestOtp({
    required String mobile,
    String role = 'PATIENT',
  }) async {
    if (mobile == '9876543210') {
      return const ApiResponse(
        success: true,
        data: {'message': 'OTP dispatched', 'expiresInSeconds': 300},
      );
    }
    return const ApiResponse(
      success: false,
      error: ApiErrorPayload(code: 'VALIDATION_ERROR', message: 'Invalid mobile'),
    );
  }

  @override
  Future<ApiResponse<Map<String, dynamic>>> verifyOtp({
    required String mobile,
    required String otp,
  }) async {
    if (mobile == '9876543210' && otp == '123456') {
      return const ApiResponse(
        success: true,
        data: {
          'user': {
            'id': 'pat-uuid-1234',
            'mobile': '9876543210',
            'role': 'PATIENT',
            'isNewUser': false,
          },
          'tokens': {
            'accessToken': 'jwt_access_token_abc',
            'refreshToken': 'jwt_refresh_token_xyz',
            'tokenType': 'Bearer',
            'expiresIn': '15m',
          },
        },
      );
    }
    return const ApiResponse(
      success: false,
      error: ApiErrorPayload(code: 'INVALID_OTP', message: 'Invalid OTP code'),
    );
  }
}

void main() {
  group('AuthRepository Integration Tests', () {
    late FakeAuthApiClient fakeApiClient;
    late FakeSecureTokenStorage fakeStorage;
    late AuthRepository repository;

    setUp(() {
      fakeApiClient = FakeAuthApiClient();
      fakeStorage = FakeSecureTokenStorage();
      repository = AuthRepository(
        apiClient: fakeApiClient,
        tokenStorage: fakeStorage,
      );
    });

    test('requestOtp succeeds and returns expiration seconds', async () {
      final expiresIn = await repository.requestOtp('9876543210');
      expect(expiresIn, 300);
    });

    test('verifyOtp persists tokens and returns user session', async () {
      final session = await repository.verifyOtp('9876543210', '123456');

      expect(session.userId, 'pat-uuid-1234');
      expect(session.role, UserRole.patient);
      expect(await fakeStorage.getAccessToken(), 'jwt_access_token_abc');
      expect(await fakeStorage.getRefreshToken(), 'jwt_refresh_token_xyz');
      expect(await fakeStorage.getUserId(), 'pat-uuid-1234');
      expect(await fakeStorage.getUserMobile(), '9876543210');
    });

    test('checkCurrentSession returns active session when token exists', async () async {
      await fakeStorage.saveAccessToken('existing_token');
      await fakeStorage.saveUserId('user_555');
      await fakeStorage.saveUserRole('PATIENT');
      await fakeStorage.saveUserMobile('9876543210');

      final session = await repository.checkCurrentSession();
      expect(session, isNotNull);
      expect(session?.userId, 'user_555');
      expect(session?.role, UserRole.patient);
      expect(session?.mobile, '9876543210');
    });

    test('logout completely purges secure token storage', async () async {
      await fakeStorage.saveAccessToken('token');
      await fakeStorage.saveUserId('user_1');

      await repository.logout();

      expect(await fakeStorage.getAccessToken(), isNull);
      expect(await fakeStorage.getUserId(), isNull);
    });
  });
}
