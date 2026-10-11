import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/auth/domain/auth_state.dart';
import '../../features/auth/presentation/auth_notifier.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/auth/presentation/otp_screen.dart';
import '../../features/auth/presentation/splash_screen.dart';
import '../../features/availability/presentation/staff_availability_screen.dart';
import '../../features/assignments/domain/staff_assignment.dart';
import '../../features/assignments/presentation/staff_assignments_screen.dart';
import '../../features/attendance/presentation/shift_attendance_screen.dart';
import '../../features/care_tasks/presentation/care_task_screen.dart';
import '../../features/shift_summary/presentation/staff_shift_summary_screen.dart';
import '../../features/shell/presentation/staff_app_shell.dart';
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
        // Staff role guard: only authorized staff roles (Nurse, GDA, ICU) may enter Staff Console
        if (!authState.session.role.isStaffRole) {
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
        builder: (context, state) => const StaffAppShell(),
      ),
      GoRoute(
        path: AppRoutes.availability,
        builder: (context, state) => const StaffAvailabilityScreen(),
      ),
      GoRoute(
        path: AppRoutes.assignments,
        builder: (context, state) => const StaffAssignmentsScreen(),
      ),
      GoRoute(
        path: AppRoutes.attendance,
        builder: (context, state) {
          final assignment = state.extra as StaffAssignment;
          return ShiftAttendanceScreen(assignment: assignment);
        },
      ),
      GoRoute(
        path: AppRoutes.careTasks,
        builder: (context, state) {
          final assignmentId = state.extra as String? ?? (state.uri.queryParameters['assignmentId'] ?? '');
          return CareTaskScreen(assignmentId: assignmentId);
        },
      ),
      GoRoute(
        path: AppRoutes.shiftSummary,
        builder: (context, state) {
          final extraMap = state.extra is Map<String, dynamic> ? state.extra as Map<String, dynamic> : null;
          final assignmentId = extraMap?['assignmentId'] as String? ??
              (state.extra is String ? state.extra as String : state.uri.queryParameters['assignmentId'] ?? '');
          final bookingReference = extraMap?['bookingReference'] as String? ??
              state.uri.queryParameters['bookingReference'];
          return StaffShiftSummaryScreen(
            assignmentId: assignmentId,
            bookingReference: bookingReference,
          );
        },
      ),
    ],
  );
});
