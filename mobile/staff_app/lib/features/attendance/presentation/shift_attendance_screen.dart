import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/error_card.dart';
import '../../../core/widgets/loading_indicator.dart';
import '../../assignments/domain/staff_assignment.dart';
import '../../assignments/presentation/assignments_notifier.dart';
import '../../care_tasks/presentation/care_task_screen.dart';
import '../../shift_summary/presentation/staff_shift_summary_screen.dart';
import 'attendance_notifier.dart';
import 'otp_verification_dialog.dart';

class ShiftAttendanceScreen extends ConsumerStatefulWidget {
  final StaffAssignment assignment;

  const ShiftAttendanceScreen({super.key, required this.assignment});

  @override
  ConsumerState<ShiftAttendanceScreen> createState() => _ShiftAttendanceScreenState();
}

class _ShiftAttendanceScreenState extends ConsumerState<ShiftAttendanceScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(attendanceNotifierProvider.notifier).loadAttendance(widget.assignment.id);
    });
  }

  Future<void> _handleStartShift() async {
    final notifier = ref.read(attendanceNotifierProvider.notifier);

    // 1. Request Start OTP from backend
    final reqSuccess = await notifier.requestStartOtp(widget.assignment.id);
    if (!reqSuccess || !mounted) {
      final err = ref.read(attendanceNotifierProvider).errorMessage;
      if (err != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err), backgroundColor: AppColors.error),
        );
      }
      return;
    }

    // 2. Open OTP Entry dialog
    final verified = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => OtpVerificationDialog(
        title: 'Start Shift Verification',
        instruction: 'Patient से Start OTP प्राप्त करें।',
        actionButtonLabel: 'Verify & Start Duty',
        onVerify: (otp) => notifier.verifyStartOtp(widget.assignment.id, otp),
      ),
    );

    if (verified == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Shift शुरू हो गया'),
          backgroundColor: Colors.green,
        ),
      );
      // Refresh assignments list so root state stays in sync
      ref.read(assignmentsNotifierProvider.notifier).loadAssignments();
    }
  }

  Future<void> _handleEndShift() async {
    final notifier = ref.read(attendanceNotifierProvider.notifier);

    // 1. Request End OTP from backend
    final reqSuccess = await notifier.requestEndOtp(widget.assignment.id);
    if (!reqSuccess || !mounted) {
      final err = ref.read(attendanceNotifierProvider).errorMessage;
      if (err != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err), backgroundColor: AppColors.error),
        );
      }
      return;
    }

    // 2. Open OTP Entry dialog
    final verified = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => OtpVerificationDialog(
        title: 'End Shift Verification',
        instruction: 'Patient से End OTP प्राप्त करें।',
        actionButtonLabel: 'Verify & Complete Duty',
        onVerify: (otp) => notifier.verifyEndOtp(widget.assignment.id, otp),
      ),
    );

    if (verified == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Shift Completed - Duty concluded'),
          backgroundColor: Colors.green,
        ),
      );
      // Refresh assignments list
      ref.read(assignmentsNotifierProvider.notifier).loadAssignments();
    }
  }

  Widget _buildStatusBadge(String status, String label) {
    Color color;
    switch (status) {
      case 'IN_PROGRESS':
        color = Colors.orange;
        break;
      case 'COMPLETED':
        color = Colors.green;
        break;
      case 'CANCELLED':
        color = AppColors.error;
        break;
      default:
        color = AppColors.primary;
        break;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: color.withOpacity(0.12),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: color.withOpacity(0.4)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 6),
          Text(
            label,
            style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.bold),
          ),
        ],
      ),
    );
  }

  Widget _buildInfoRow(String label, String value, {IconData? icon}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6.0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 16, color: AppColors.onSurfaceVariant),
            const SizedBox(width: 8),
          ],
          SizedBox(
            width: 130,
            child: Text(
              label,
              style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(attendanceNotifierProvider);
    final attendance = state.attendance;

    final isDutyInProgress = attendance?.isInProgress ?? false;
    final isDutyCompleted = attendance?.isCompleted ?? false;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: Text(widget.assignment.bookingReference),
        backgroundColor: Colors.white,
        elevation: 0,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh Duty Status',
            onPressed: () => ref
                .read(attendanceNotifierProvider.notifier)
                .loadAttendance(widget.assignment.id),
          ),
        ],
      ),
      body: SafeArea(
        child: Builder(
          builder: (context) {
            if (state.isLoading && attendance == null) {
              return const Center(child: LoadingIndicator(message: 'Loading duty status...'));
            }

            return SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Top Shift Card
                  Card(
                    elevation: 1,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    widget.assignment.serviceType,
                                    style: const TextStyle(
                                      fontSize: 17,
                                      fontWeight: FontWeight.bold,
                                      color: AppColors.onBackground,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    '${widget.assignment.shiftType} Shift • ${widget.assignment.serviceDate}',
                                    style: const TextStyle(
                                      fontSize: 13,
                                      color: AppColors.onSurfaceVariant,
                                    ),
                                  ),
                                ],
                              ),
                              _buildStatusBadge(
                                attendance?.status ?? widget.assignment.status,
                                attendance?.statusLabel ?? widget.assignment.statusLabel,
                              ),
                            ],
                          ),
                          const Divider(height: 28),
                          _buildInfoRow('Booking Ref', widget.assignment.bookingReference, icon: Icons.confirmation_number_outlined),
                          if (widget.assignment.city.isNotEmpty)
                            _buildInfoRow('Location', '${widget.assignment.city}, ${widget.assignment.state} ${widget.assignment.pincode}', icon: Icons.location_on_outlined),
                          if (attendance?.scheduledStartAt != null)
                            _buildInfoRow('Scheduled Start', attendance!.scheduledStartAt.replaceFirst('T', ' ').split('.').first, icon: Icons.schedule),
                          if (attendance?.scheduledEndAt != null)
                            _buildInfoRow('Scheduled End', attendance!.scheduledEndAt.replaceFirst('T', ' ').split('.').first, icon: Icons.schedule),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 20),

                  // State 1: Duty Completed
                  if (isDutyCompleted) ...[
                    Card(
                      elevation: 1,
                      color: Colors.green.shade50,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(color: Colors.green.shade200),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const Icon(Icons.check_circle, color: Colors.green, size: 28),
                                const SizedBox(width: 10),
                                Text(
                                  'Shift Completed',
                                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                                        fontWeight: FontWeight.bold,
                                        color: Colors.green.shade900,
                                      ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 16),
                            if (attendance?.actualStartAt != null)
                              _buildInfoRow('Actual Start', attendance!.actualStartAt!.replaceFirst('T', ' ').split('.').first, icon: Icons.login),
                            if (attendance?.actualEndAt != null)
                              _buildInfoRow('Actual End', attendance!.actualEndAt!.replaceFirst('T', ' ').split('.').first, icon: Icons.logout),
                            if (attendance?.durationMinutes != null)
                              _buildInfoRow('Duty Duration', '${attendance!.durationMinutes} Minutes', icon: Icons.timer),
                            const SizedBox(height: 12),
                            const Text(
                              'Official shift attendance verified & recorded on healthcare server.',
                              style: TextStyle(fontSize: 12, color: Colors.green, fontStyle: FontStyle.italic),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    SizedBox(
                      width: double.infinity,
                      height: 50,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                        icon: const Icon(Icons.description_outlined),
                        label: const Text(
                          'Shift Handover & Summary (शिफ्ट सारांश व हैंडओवर)',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                        ),
                        onPressed: () {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => StaffShiftSummaryScreen(
                                assignmentId: widget.assignment.id,
                                bookingReference: widget.assignment.bookingReference,
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: OutlinedButton(
                        onPressed: () => Navigator.of(context).pop(),
                        child: const Text('Back to Assignments'),
                      ),
                    ),
                  ]
                  // State 2: Duty In Progress
                  else if (isDutyInProgress) ...[
                    Card(
                      elevation: 1,
                      color: Colors.orange.shade50,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                        side: BorderSide(color: Colors.orange.shade200),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const Icon(Icons.timelapse, color: Colors.orange, size: 26),
                                const SizedBox(width: 10),
                                Text(
                                  'Duty In Progress',
                                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                                        fontWeight: FontWeight.bold,
                                        color: Colors.orange.shade900,
                                      ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 14),
                            if (attendance?.actualStartAt != null)
                              _buildInfoRow('Duty Started At', attendance!.actualStartAt!.replaceFirst('T', ' ').split('.').first, icon: Icons.login),
                            const SizedBox(height: 12),
                            const Text(
                              'Clinical shift is actively running. Conclude duty with End OTP when care schedule completes.',
                              style: TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                            ),
                            const SizedBox(height: 16),
                            SizedBox(
                              width: double.infinity,
                              child: ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.primary,
                                  foregroundColor: Colors.white,
                                  padding: const EdgeInsets.symmetric(vertical: 12),
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                ),
                                icon: const Icon(Icons.playlist_add_check, color: Colors.white),
                                label: const Text(
                                  'Care Tasks & Checklist (कार्य सूची देखें)',
                                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                                ),
                                onPressed: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(
                                      builder: (_) => CareTaskScreen(assignmentId: widget.assignment.id),
                                    ),
                                  );
                                },
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 24),

                    // End Shift Card & Action
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: AppColors.outlineVariant),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Row(
                            children: [
                              Icon(Icons.info_outline, size: 20, color: AppColors.primary),
                              const SizedBox(width: 8),
                              Text(
                                'Shift Conclusion Protocol',
                                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          const Text(
                            'Patient से End OTP प्राप्त करें।',
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                              color: AppColors.primary,
                            ),
                          ),
                          const SizedBox(height: 6),
                          const Text(
                            'Ask the patient or attendant for the 6-digit End OTP code to record duty completion.',
                            style: TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                          ),
                          const SizedBox(height: 16),
                          SizedBox(
                            width: double.infinity,
                            height: 50,
                            child: ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: AppColors.error,
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                              ),
                              icon: const Icon(Icons.stop_circle_outlined, color: Colors.white),
                              label: const Text(
                                'End Shift (समाप्त करें)',
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: 15,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              onPressed: state.isLoading || state.isSubmittingOtp ? null : _handleEndShift,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ]
                  // State 3: Duty Ready to Start (ACCEPTED)
                  else ...[
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: AppColors.outlineVariant),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Row(
                            children: [
                              Icon(Icons.verified_user_outlined, size: 22, color: AppColors.primary),
                              const SizedBox(width: 8),
                              Text(
                                'Arrival & Duty Initiation',
                                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: AppColors.primary.withOpacity(0.08),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: const Text(
                              'Patient से Start OTP प्राप्त करें।',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                                color: AppColors.primary,
                              ),
                            ),
                          ),
                          const SizedBox(height: 10),
                          const Text(
                            'Upon reaching the patient home, request the 6-digit Start OTP from the patient to begin duty tracking.',
                            style: TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant, height: 1.4),
                          ),
                          const SizedBox(height: 20),
                          SizedBox(
                            width: double.infinity,
                            height: 50,
                            child: ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: AppColors.primary,
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                              ),
                              icon: const Icon(Icons.play_circle_fill, color: Colors.white),
                              label: const Text(
                                'Start Shift (शुरू करें)',
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: 15,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              onPressed: state.isLoading || state.isSubmittingOtp ? null : _handleStartShift,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],

                  if (state.errorMessage != null) ...[
                    const SizedBox(height: 16),
                    ErrorCard(message: state.errorMessage!),
                  ],
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}
