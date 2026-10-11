import 'dart:developer' as developer;
import 'package:dio/dio.dart';
import '../config/env_config.dart';
import '../errors/api_exception.dart';
import '../storage/secure_token_storage.dart';
import 'api_response.dart';
import 'auth_interceptor.dart';

class ApiClient {
  late final Dio _dio;

  ApiClient({
    Dio? dio,
    ISecureTokenStorage? tokenStorage,
    void Function()? onSessionExpired,
  }) {
    _dio = dio ??
        Dio(
          BaseOptions(
            baseUrl: EnvConfig.current.apiBaseUrl,
            connectTimeout: Duration(milliseconds: EnvConfig.current.connectTimeoutMs),
            receiveTimeout: Duration(milliseconds: EnvConfig.current.receiveTimeoutMs),
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
          ),
        );

    final storage = tokenStorage ?? SecureTokenStorage();

    _dio.interceptors.addAll([
      AuthInterceptor(storage, onSessionExpired: onSessionExpired),
      InterceptorsWrapper(
        onRequest: (options, handler) {
          _logSafe('Staff HTTP Request: ${options.method} ${options.uri.path}');
          handler.next(options);
        },
        onResponse: (response, handler) {
          _logSafe('Staff HTTP Response: ${response.statusCode} ${response.requestOptions.uri.path}');
          handler.next(response);
        },
        onError: (error, handler) {
          _logSafe('Staff HTTP Error: ${error.response?.statusCode} ${error.requestOptions.uri.path}');
          handler.next(error);
        },
      ),
    ]);
  }

  Dio get dio => _dio;

  Future<ApiResponse<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    T Function(dynamic json)? fromJson,
  }) async {
    return _request(
      () => _dio.get(path, queryParameters: queryParameters),
      fromJson,
    );
  }

  Future<ApiResponse<T>> post<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    T Function(dynamic json)? fromJson,
  }) async {
    return _request(
      () => _dio.post(path, data: data, queryParameters: queryParameters),
      fromJson,
    );
  }

  Future<ApiResponse<T>> put<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    T Function(dynamic json)? fromJson,
  }) async {
    return _request(
      () => _dio.put(path, data: data, queryParameters: queryParameters),
      fromJson,
    );
  }

  Future<ApiResponse<T>> patch<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    T Function(dynamic json)? fromJson,
  }) async {
    return _request(
      () => _dio.patch(path, data: data, queryParameters: queryParameters),
      fromJson,
    );
  }

  Future<ApiResponse<T>> delete<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    T Function(dynamic json)? fromJson,
  }) async {
    return _request(
      () => _dio.delete(path, data: data, queryParameters: queryParameters),
      fromJson,
    );
  }

  Future<ApiResponse<T>> _request<T>(
    Future<Response> Function() requestCall,
    T Function(dynamic json)? fromJson,
  ) async {
    try {
      final response = await requestCall();
      final mapData = response.data as Map<String, dynamic>;
      return ApiResponse.fromJson(mapData, fromJson);
    } on DioException catch (e) {
      throw _handleDioError(e);
    } catch (e) {
      if (e is ApiException) rethrow;
      throw ApiException(
        code: 'UNKNOWN_ERROR',
        message: e.toString(),
      );
    }
  }

  ApiException _handleDioError(DioException error) {
    final response = error.response;
    if (response != null && response.data is Map<String, dynamic>) {
      final data = response.data as Map<String, dynamic>;
      if (data['error'] is Map<String, dynamic>) {
        final errObj = data['error'] as Map<String, dynamic>;
        return ApiException(
          code: errObj['code'] as String? ?? 'API_ERROR',
          message: errObj['message'] as String? ?? 'Server reported an error',
          statusCode: response.statusCode,
          requestId: errObj['requestId'] as String?,
          details: errObj['details'],
        );
      }
    }

    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return const ApiException(
          code: 'NETWORK_TIMEOUT',
          message: 'Connection timed out. Please check your network.',
        );
      case DioExceptionType.connectionError:
        return const ApiException(
          code: 'NETWORK_UNAVAILABLE',
          message: 'Unable to connect to NityaAyu server. Please verify network.',
        );
      default:
        return ApiException(
          code: 'NETWORK_ERROR',
          message: error.message ?? 'A network communication error occurred.',
          statusCode: error.response?.statusCode,
        );
    }
  }

  /// Safe logging that NEVER outputs passwords, OTPs, tokens, or health data.
  void _logSafe(String message) {
    if (EnvConfig.current.environment == Environment.dev) {
      developer.log('[NityaAyu-StaffNetwork] $message');
    }
  }
}
