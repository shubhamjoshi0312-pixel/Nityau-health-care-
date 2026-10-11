import 'package:flutter_secure_storage/flutter_secure_storage.dart';

abstract class ISecureTokenStorage {
  Future<void> saveAccessToken(String token);
  Future<String?> getAccessToken();
  Future<void> saveRefreshToken(String token);
  Future<String?> getRefreshToken();
  Future<void> saveUserRole(String role);
  Future<String?> getUserRole();
  Future<void> saveUserId(String userId);
  Future<String?> getUserId();
  Future<void> saveUserMobile(String mobile);
  Future<String?> getUserMobile();
  Future<void> clearAll();
}

class SecureTokenStorage implements ISecureTokenStorage {
  final FlutterSecureStorage _storage;

  static const String _keyAccessToken = 'nityaayu_staff_access_token';
  static const String _keyRefreshToken = 'nityaayu_staff_refresh_token';
  static const String _keyUserRole = 'nityaayu_staff_user_role';
  static const String _keyUserId = 'nityaayu_staff_user_id';
  static const String _keyUserMobile = 'nityaayu_staff_user_mobile';

  SecureTokenStorage([FlutterSecureStorage? storage])
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(
                encryptedSharedPreferences: true,
                resetOnError: true,
              ),
              iOptions: IOSOptions(
                accessibility: KeychainAccessibility.first_unlock,
              ),
            );

  @override
  Future<void> saveAccessToken(String token) async {
    await _storage.write(key: _keyAccessToken, value: token);
  }

  @override
  Future<String?> getAccessToken() async {
    return await _storage.read(key: _keyAccessToken);
  }

  @override
  Future<void> saveRefreshToken(String token) async {
    await _storage.write(key: _keyRefreshToken, value: token);
  }

  @override
  Future<String?> getRefreshToken() async {
    return await _storage.read(key: _keyRefreshToken);
  }

  @override
  Future<void> saveUserRole(String role) async {
    await _storage.write(key: _keyUserRole, value: role);
  }

  @override
  Future<String?> getUserRole() async {
    return await _storage.read(key: _keyUserRole);
  }

  @override
  Future<void> saveUserId(String userId) async {
    await _storage.write(key: _keyUserId, value: userId);
  }

  @override
  Future<String?> getUserId() async {
    return await _storage.read(key: _keyUserId);
  }

  @override
  Future<void> saveUserMobile(String mobile) async {
    await _storage.write(key: _keyUserMobile, value: mobile);
  }

  @override
  Future<String?> getUserMobile() async {
    return await _storage.read(key: _keyUserMobile);
  }

  @override
  Future<void> clearAll() async {
    await _storage.delete(key: _keyAccessToken);
    await _storage.delete(key: _keyRefreshToken);
    await _storage.delete(key: _keyUserRole);
    await _storage.delete(key: _keyUserId);
    await _storage.delete(key: _keyUserMobile);
  }
}
