import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_patient_app/core/storage/secure_token_storage.dart';

class FakeSecureTokenStorage implements ISecureTokenStorage {
  final Map<String, String> _data = {};

  @override
  Future<void> saveAccessToken(String token) async {
    _data['access_token'] = token;
  }

  @override
  Future<String?> getAccessToken() async {
    return _data['access_token'];
  }

  @override
  Future<void> saveRefreshToken(String token) async {
    _data['refresh_token'] = token;
  }

  @override
  Future<String?> getRefreshToken() async {
    return _data['refresh_token'];
  }

  @override
  Future<void> saveUserRole(String role) async {
    _data['role'] = role;
  }

  @override
  Future<String?> getUserRole() async {
    return _data['role'];
  }

  @override
  Future<void> saveUserId(String userId) async {
    _data['user_id'] = userId;
  }

  @override
  Future<String?> getUserId() async {
    return _data['user_id'];
  }

  @override
  Future<void> saveUserMobile(String mobile) async {
    _data['mobile'] = mobile;
  }

  @override
  Future<String?> getUserMobile() async {
    return _data['mobile'];
  }

  @override
  Future<void> clearAll() async {
    _data.clear();
  }
}

void main() {
  group('SecureTokenStorage Abstraction Tests', () {
    late FakeSecureTokenStorage storage;

    setUp(() {
      storage = FakeSecureTokenStorage();
    });

    test('saves and retrieves access token correctly', async () async {
      await storage.saveAccessToken('test_jwt_access_token');
      expect(await storage.getAccessToken(), 'test_jwt_access_token');
    });

    test('saves and retrieves refresh token correctly', async () async {
      await storage.saveRefreshToken('test_jwt_refresh_token');
      expect(await storage.getRefreshToken(), 'test_jwt_refresh_token');
    });

    test('saves and retrieves mobile number correctly', async () async {
      await storage.saveUserMobile('9876543210');
      expect(await storage.getUserMobile(), '9876543210');
    });

    test('clearAll safely purges all credentials on logout', async () async {
      await storage.saveAccessToken('access');
      await storage.saveRefreshToken('refresh');
      await storage.saveUserId('user123');
      await storage.saveUserRole('PATIENT');
      await storage.saveUserMobile('9876543210');

      await storage.clearAll();

      expect(await storage.getAccessToken(), isNull);
      expect(await storage.getRefreshToken(), isNull);
      expect(await storage.getUserId(), isNull);
      expect(await storage.getUserRole(), isNull);
      expect(await storage.getUserMobile(), isNull);
    });
  });
}
