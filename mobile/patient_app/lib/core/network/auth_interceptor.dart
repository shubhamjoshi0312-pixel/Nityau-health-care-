import 'package:dio/dio.dart';
import '../storage/secure_token_storage.dart';

class AuthInterceptor extends Interceptor {
  final ISecureTokenStorage _tokenStorage;
  final void Function()? onSessionExpired;

  AuthInterceptor(this._tokenStorage, {this.onSessionExpired});

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final token = await _tokenStorage.getAccessToken();
    if (token != null && token.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $token';
    }
    handler.next(options);
  }

  @override
  Future<void> onError(DioException err, ErrorInterceptorHandler handler) async {
    if (err.response?.statusCode == 401) {
      // Refresh token rotation endpoint (/auth/refresh-token) is planned for Phase 2.
      // Current verified behavior safely terminates invalid session and redirects to login.
      await _tokenStorage.clearAll();
      onSessionExpired?.call();
    }
    handler.next(err);
  }
}
