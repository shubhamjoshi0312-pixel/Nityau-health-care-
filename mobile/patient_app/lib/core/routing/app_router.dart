import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/auth/domain/auth_state.dart';
import '../../features/auth/domain/user_role.dart';
import '../../features/auth/presentation/auth_notifier.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/auth/presentation/otp_screen.dart';
import '../../features/auth/presentation/splash_screen.dart';
import '../../features/home_care/presentation/patient_care_task_screen.dart';
import '../../features/home_care/presentation/patient_shift_summary_screen.dart';
import '../../features/home_care/presentation/shift_otp_screen.dart';
import '../../features/shell/presentation/patient_app_shell.dart';
import 'app_routes.dart';

final appRouterProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    initialLocation: AppRoutes.splash,
    redirect: (BuildContext context, GoRouterState state) {
      final authState = ref.read(authNotifierProvider);

      final isSplash = state.matchedLocation == AppRoutes.splash;
      final isLoggingIn = state.matchedLocation == AppRoutes.login;
      final isVerifyingOtp = state.matchedLocation == AppRoutes.otp;

      if (authState is Authenticated) {
        // Patient role guard: only PATIENT may access Patient App Shell
        if (authState.session.role != UserRole.patient) {
          return AppRoutes.login;
        }
        if (isSplash || isLoggingIn || isVerifyingOtp) {
          return AppRoutes.shell;
        }
      }

      if (authState is Unauthenticated) {
        if (!isLoggingIn && !isVerifyingOtp && !isSplash) {
          return AppRoutes.login;
        }
      }

      return null;
    },
    routes: [
      GoRoute(
        path: AppRoutes.splash,
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: AppRoutes.login,
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: AppRoutes.otp,
        builder: (context, state) {
          final mobile = state.extra as String? ?? '';
          return OtpScreen(mobile: mobile);
        },
      ),
      GoRoute(
        path: AppRoutes.shell,
        builder: (context, state) => const PatientAppShell(),
      ),
      GoRoute(
        path: AppRoutes.shiftOtp,
        builder: (context, state) {
          final extra = state.extra as Map<String, String>? ?? {};
          return ShiftOtpScreen(
            bookingId: extra['bookingId'] ?? '',
            bookingReference: extra['bookingReference'] ?? '',
          );
        },
      ),
      GoRoute(
        path: AppRoutes.careTasks,
        builder: (context, state) {
          final extra = state.extra as Map<String, String>? ?? {};
          final bookingId = extra['bookingId'] ?? (state.uri.queryParameters['bookingId'] ?? '');
          final bookingReference = extra['bookingReference'] ?? (state.uri.queryParameters['bookingReference'] ?? '');
          return PatientCareTaskScreen(
            bookingId: bookingId,
            bookingReference: bookingReference,
          );
        },
      ),
      GoRoute(
        path: AppRoutes.shiftSummary,
        builder: (context, state) {
          final extra = state.extra is Map<String, String> ? state.extra as Map<String, String> : <String, String>{};
          final bookingId = extra['bookingId'] ?? (state.uri.queryParameters['bookingId'] ?? '');
          final bookingReference = extra['bookingReference'] ?? (state.uri.queryParameters['bookingReference'] ?? '');
          return PatientShiftSummaryScreen(
            bookingId: bookingId,
            bookingReference: bookingReference,
          );
        },
      ),
    ],
  );
});
