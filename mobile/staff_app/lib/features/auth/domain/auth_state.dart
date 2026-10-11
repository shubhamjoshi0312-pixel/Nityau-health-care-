import 'user_session.dart';

sealed class AuthState {
  const AuthState();
}

class AuthInitial extends AuthState {
  const AuthInitial();
}

class AuthLoading extends AuthState {
  final String? message;
  const AuthLoading([this.message]);
}

class AuthOtpSent extends AuthState {
  final String mobile;
  final String role;
  final int expiresInSeconds;
  const AuthOtpSent({
    required this.mobile,
    required this.role,
    required this.expiresInSeconds,
  });
}

class Authenticated extends AuthState {
  final UserSession session;
  const Authenticated(this.session);
}

class Unauthenticated extends AuthState {
  final String? message;
  const Unauthenticated([this.message]);
}

class AuthError extends AuthState {
  final String message;
  final String? code;
  const AuthError({required this.message, this.code});
}
