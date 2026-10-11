import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_staff_app/core/network/api_response.dart';
import 'package:nityaayu_staff_app/features/auth/data/auth_api_client.dart';
import 'package:nityaayu_staff_app/features/auth/data/auth_repository.dart';
import 'package:nityaayu_staff_app/features/auth/domain/user_role.dart';
import 'secure_storage_test.dart';

class FakeStaffAuthApiClient implements AuthApiClient {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  Future<ApiResponse<Map<String, dynamic>>> requestOtp({
    required String mobile,
    required String role,
  }) async {
    if (mobile == '9876543210') {
      return const ApiResponse(
        success: true,
        data: {'message': 'Staff OTP dispatched', 'expiresInSeconds': 300},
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
            'id': 'prof-uuid-888',
            'mobile': '9876543210',
            'role': 'STAFF_NURSE',
            'isNewUser': false,
          },
          'tokens': {
            'accessToken': 'staff_access_jwt',
            'refreshToken': 'staff_refresh_jwt',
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
  group('Staff AuthRepository Tests', () {
    late FakeStaffAuthApiClient fakeApiClient;
    late FakeStaffTokenStorage fakeStorage;
    late AuthRepository repository;

    setUp(() {
      fakeApiClient = FakeStaffAuthApiClient();
      fakeStorage = FakeStaffTokenStorage();
      repository = AuthRepository(
        apiClient: fakeApiClient,
        tokenStorage: fakeStorage,
      );
    });

    test('requestOtp sends professional role and returns expiry', async () {
      final expiresIn = await repository.requestOtp(
        '9876543210',
        role: 'STAFF_NURSE',
      );
      expect(expiresIn, 300);
    });

    test('verifyOtp persists staff session and tokens', async () {
      final session = await repository.verifyOtp('9876543210', '123456');

      expect(session.userId, 'prof-uuid-888');
      expect(session.role, UserRole.staffNurse);
      expect(await fakeStorage.getAccessToken(), 'staff_access_jwt');
      expect(await fakeStorage.getRefreshToken(), 'staff_refresh_jwt');
      expect(await fakeStorage.getUserId(), 'prof-uuid-888');
      expect(await fakeStorage.getUserRole(), 'STAFF_NURSE');
      expect(await fakeStorage.getUserMobile(), '9876543210');
    });

    test('checkCurrentSession restores active staff session with mobile', async () async {
      await fakeStorage.saveAccessToken('existing_token');
      await fakeStorage.saveUserId('prof_999');
      await fakeStorage.saveUserRole('CRITICAL_CARE_NURSE');
      await fakeStorage.saveUserMobile('9876543210');

      final session = await repository.checkCurrentSession();
      expect(session, isNotNull);
      expect(session?.userId, 'prof_999');
      expect(session?.role, UserRole.criticalCareNurse);
      expect(session?.mobile, '9876543210');
    });

    test('logout purges staff storage', async () async {
      await fakeStorage.saveAccessToken('token');
      await repository.logout();
      expect(await fakeStorage.getAccessToken(), isNull);
    });
  });
}
