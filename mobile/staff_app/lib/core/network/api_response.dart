class ApiResponse<T> {
  final bool success;
  final T? data;
  final ApiErrorPayload? error;
  final Map<String, dynamic>? meta;

  const ApiResponse({
    required this.success,
    this.data,
    this.error,
    this.meta,
  });

  factory ApiResponse.fromJson(
    Map<String, dynamic> json,
    T Function(dynamic json)? fromJsonT,
  ) {
    return ApiResponse<T>(
      success: json['success'] as bool? ?? false,
      data: json['data'] != null && fromJsonT != null ? fromJsonT(json['data']) : null,
      error: json['error'] != null ? ApiErrorPayload.fromJson(json['error'] as Map<String, dynamic>) : null,
      meta: json['meta'] as Map<String, dynamic>?,
    );
  }
}

class ApiErrorPayload {
  final String code;
  final String message;
  final String? requestId;
  final dynamic details;

  const ApiErrorPayload({
    required this.code,
    required this.message,
    this.requestId,
    this.details,
  });

  factory ApiErrorPayload.fromJson(Map<String, dynamic> json) {
    return ApiErrorPayload(
      code: json['code'] as String? ?? 'UNKNOWN_ERROR',
      message: json['message'] as String? ?? 'An unexpected error occurred',
      requestId: json['requestId'] as String?,
      details: json['details'],
    );
  }
}
