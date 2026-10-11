import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_staff_app/core/storage/secure_token_storage.dart';

class FakeStaffTokenStorage implements ISecureTokenStorage {
  final Map<String, String> _data = {};

  @override
  Future<void> saveAccessToken(String token) async {
    _data['access'] = token;
  }

  @override
  Future<String?> getAccessToken() async {
    return _data['access'];
  }

  @override
  Future<void> saveRefreshToken(String token) async {
    _data['refresh'] = token;
  }

  @override
  Future<String?> getRefreshToken() async {
    return _data['refresh'];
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
  group('Staff SecureTokenStorage Tests', () {
    late FakeStaffTokenStorage storage;

    setUp(() {
      storage = FakeStaffTokenStorage();
    });

    test('saves and reads staff tokens and professional role', async () async {
      await storage.saveAccessToken('staff_jwt_token_123');
      await storage.saveRefreshToken('staff_refresh_token_456');
      await storage.saveUserRole('CRITICAL_CARE_NURSE');
      await storage.saveUserId('prof_999');
      await storage.saveUserMobile('9876543210');

      expect(await storage.getAccessToken(), 'staff_jwt_token_123');
      expect(await storage.getRefreshToken(), 'staff_refresh_token_456');
      expect(await storage.getUserRole(), 'CRITICAL_CARE_NURSE');
      expect(await storage.getUserId(), 'prof_999');
      expect(await storage.getUserMobile(), '9876543210');
    });

    test('clearAll safely purges staff session', async () async {
      await storage.saveAccessToken('token');
      await storage.saveUserId('prof_1');
      await storage.saveUserMobile('9876543210');

      await storage.clearAll();

      expect(await storage.getAccessToken(), isNull);
      expect(await storage.getUserId(), isNull);
      expect(await storage.getUserRole(), isNull);
      expect(await storage.getUserMobile(), isNull);
    });
  });
}
