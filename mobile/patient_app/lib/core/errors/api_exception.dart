class ApiException implements Exception {
  final String code;
  final String message;
  final int? statusCode;
  final String? requestId;
  final dynamic details;

  const ApiException({
    required this.code,
    required this.message,
    this.statusCode,
    this.requestId,
    this.details,
  });

  @override
  String toString() => 'ApiException(code: $code, message: $message, status: $statusCode)';
}
