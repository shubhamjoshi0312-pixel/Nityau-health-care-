import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/error_card.dart';
import '../../../core/widgets/loading_indicator.dart';
import '../../attendance/presentation/shift_attendance_screen.dart';
import '../../care_tasks/presentation/care_task_screen.dart';
import '../domain/staff_assignment.dart';
import 'assignments_notifier.dart';

class StaffAssignmentsScreen extends ConsumerStatefulWidget {
  const StaffAssignmentsScreen({super.key});

  @override
  ConsumerState<StaffAssignmentsScreen> createState() => _StaffAssignmentsScreenState();
}

class _StaffAssignmentsScreenState extends ConsumerState<StaffAssignmentsScreen> {
  final _reasonController = TextEditingController();
  final _rejectFormKey = GlobalKey<FormState>();

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  void _showRejectDialog(BuildContext context, StaffAssignment assignment) {
    _reasonController.clear();
    showDialog(
      context: context,
      builder: (dialogCtx) {
        return AlertDialog(
          title: const Text('Reject Assignment Offer'),
          content: Form(
            key: _rejectFormKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Booking Reference: ${assignment.bookingReference}',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Please provide a legitimate reason for declining this shift offer (min. 3 characters):',
                  style: TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _reasonController,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    hintText: 'e.g. Hospital shift overlap, health emergency',
                    border: OutlineInputBorder(),
                  ),
                  validator: (val) {
                    if (val == null || val.trim().length < 3) {
                      return 'Reason must be at least 3 characters';
                    }
                    if (val.trim().length > 300) {
                      return 'Reason cannot exceed 300 characters';
                    }
                    return null;
                  },
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogCtx).pop(),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
              onPressed: () async {
                if (_rejectFormKey.currentState?.validate() ?? false) {
                  final reason = _reasonController.text.trim();
                  Navigator.of(dialogCtx).pop();
                  final success = await ref
                      .read(assignmentsNotifierProvider.notifier)
                      .rejectAssignment(assignment.id, reason);
                  if (success && mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Assignment rejected')),
                    );
                  }
                }
              },
              child: const Text('Confirm Reject', style: TextStyle(color: Colors.white)),
            ),
          ],
        );
      },
    );
  }

  void _showDetailsModal(BuildContext context, StaffAssignment assignment) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) {
        return Padding(
          padding: const EdgeInsets.all(24.0),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Assignment Details',
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                  ),
                  _buildStatusChip(assignment.status, assignment.statusLabel),
                ],
              ),
              const Divider(height: 24),
              _buildDetailRow('Booking Reference', assignment.bookingReference),
              _buildDetailRow('Service Type', assignment.serviceType),
              _buildDetailRow('Shift Type', assignment.shiftType),
              _buildDetailRow('Service Date', assignment.serviceDate),
              _buildDetailRow('Assigned At', assignment.assignedAt.split('T').first),
              if (assignment.city.isNotEmpty)
                _buildDetailRow('Location', '${assignment.city}, ${assignment.state} ${assignment.pincode}'),
              if (assignment.acceptedAt != null)
                _buildDetailRow('Accepted At', assignment.acceptedAt!.split('T').first),
              if (assignment.rejectedAt != null) ...[
                _buildDetailRow('Rejected At', assignment.rejectedAt!.split('T').first),
                if (assignment.rejectionReason != null)
                  _buildDetailRow('Rejection Reason', assignment.rejectionReason!),
              ],
              const SizedBox(height: 16),
              const Text(
                'Note: Patient private medical history and full street address will be unlocked after duty arrival per clinical governance protocol.',
                style: TextStyle(fontSize: 11, color: AppColors.onSurfaceVariant, fontStyle: FontStyle.italic),
              ),
              const SizedBox(height: 24),
              if (assignment.isOffered) ...[
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: AppColors.error,
                          side: const BorderSide(color: AppColors.error),
                        ),
                        onPressed: () {
                          Navigator.pop(context);
                          _showRejectDialog(context, assignment);
                        },
                        child: const Text('Reject'),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary),
                        onPressed: () async {
                          Navigator.pop(context);
                          final ok = await ref
                              .read(assignmentsNotifierProvider.notifier)
                              .acceptAssignment(assignment.id);
                          if (ok && mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('Assignment accepted successfully!')),
                            );
                          }
                        },
                        child: const Text('Accept', style: TextStyle(color: Colors.white)),
                      ),
                    ),
                  ],
                ),
              ],
              if (assignment.isAccepted) ...[
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    icon: const Icon(Icons.play_circle_fill, color: Colors.white),
                    label: const Text(
                      'Start Shift (Patient से OTP लें)',
                      style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                    ),
                    onPressed: () {
                      Navigator.pop(context);
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => ShiftAttendanceScreen(assignment: assignment),
                        ),
                      );
                    },
                  ),
                ),
              ],
              if (assignment.status == 'IN_PROGRESS' || assignment.status == 'COMPLETED') ...[
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: assignment.status == 'IN_PROGRESS'
                          ? Colors.orange.shade800
                          : AppColors.secondary,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    icon: Icon(
                      assignment.status == 'IN_PROGRESS' ? Icons.timelapse : Icons.check_circle,
                      color: Colors.white,
                    ),
                    label: Text(
                      assignment.status == 'IN_PROGRESS' ? 'View Active Duty' : 'View Duty Record',
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                    ),
                    onPressed: () {
                      Navigator.pop(context);
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => ShiftAttendanceScreen(assignment: assignment),
                        ),
                      );
                    },
                  ),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.primary,
                      side: const BorderSide(color: AppColors.primary),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    icon: const Icon(Icons.playlist_add_check, color: AppColors.primary),
                    label: const Text(
                      'Care Tasks (कार्य सूची)',
                      style: TextStyle(fontWeight: FontWeight.bold),
                    ),
                    onPressed: () {
                      Navigator.pop(context);
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => CareTaskScreen(assignmentId: assignment.id),
                        ),
                      );
                    },
                  ),
                ),
              ],
            ],
          ),
        );
      },
    );
  }

  Widget _buildDetailRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4.0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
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

  Widget _buildStatusChip(String status, String label) {
    Color color;
    switch (status) {
      case 'ACCEPTED':
        color = Colors.green;
        break;
      case 'REJECTED':
        color = AppColors.error;
        break;
      case 'CANCELLED':
        color = Colors.grey;
        break;
      case 'OFFERED':
      default:
        color = AppColors.primary;
        break;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withOpacity(0.12),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(
        label,
        style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.bold),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(assignmentsNotifierProvider);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('My Home Care Assignments'),
        backgroundColor: Colors.white,
        elevation: 0,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh Assignments',
            onPressed: () => ref.read(assignmentsNotifierProvider.notifier).loadAssignments(),
          ),
        ],
      ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => ref.read(assignmentsNotifierProvider.notifier).loadAssignments(),
          child: Builder(
            builder: (context) {
              if (state.isLoading) {
                return const Center(child: LoadingIndicator(message: 'Loading assignments...'));
              }

              if (state.errorMessage != null && state.assignments.isEmpty) {
                return Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24.0),
                    child: ErrorCard(
                      message: state.errorMessage!,
                      onRetry: () =>
                          ref.read(assignmentsNotifierProvider.notifier).loadAssignments(),
                    ),
                  ),
                );
              }

              if (state.assignments.isEmpty) {
                return Center(
                  child: Padding(
                    padding: const EdgeInsets.all(32.0),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(
                          Icons.assignment_outlined,
                          size: 64,
                          color: AppColors.onSurfaceVariant.withOpacity(0.5),
                        ),
                        const SizedBox(height: 16),
                        const Text(
                          'No Assignments Found',
                          style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'You have no assigned home care shifts at this time. Declare your shift availability to receive patient duty offers.',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant, height: 1.4),
                        ),
                        const SizedBox(height: 20),
                        ElevatedButton.icon(
                          onPressed: () =>
                              ref.read(assignmentsNotifierProvider.notifier).loadAssignments(),
                          icon: const Icon(Icons.refresh, size: 18),
                          label: const Text('Check Again'),
                        ),
                      ],
                    ),
                  ),
                );
              }

              return ListView.separated(
                padding: const EdgeInsets.all(16),
                itemCount: state.assignments.length,
                separatorBuilder: (_, __) => const SizedBox(height: 12),
                itemBuilder: (context, index) {
                  final assignment = state.assignments[index];
                  return Card(
                    elevation: 1,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(16),
                      onTap: () => _showDetailsModal(context, assignment),
                      child: Padding(
                        padding: const EdgeInsets.all(16.0),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Row(
                                  children: [
                                    const Icon(Icons.medical_services, size: 18, color: AppColors.primary),
                                    const SizedBox(width: 6),
                                    Text(
                                      assignment.bookingReference,
                                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                                    ),
                                  ],
                                ),
                                _buildStatusChip(assignment.status, assignment.statusLabel),
                              ],
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                const Icon(Icons.calendar_today, size: 14, color: AppColors.onSurfaceVariant),
                                const SizedBox(width: 4),
                                Text(
                                  assignment.serviceDate,
                                  style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
                                ),
                                const SizedBox(width: 12),
                                const Icon(Icons.access_time, size: 14, color: AppColors.onSurfaceVariant),
                                const SizedBox(width: 4),
                                Text(
                                  assignment.shiftType,
                                  style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
                                ),
                              ],
                            ),
                            if (assignment.city.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Row(
                                children: [
                                  const Icon(Icons.location_on, size: 14, color: AppColors.onSurfaceVariant),
                                  const SizedBox(width: 4),
                                  Text(
                                    '${assignment.city}, ${assignment.state}',
                                    style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                                  ),
                                ],
                              ),
                            ],
                            if (assignment.isOffered) ...[
                              const SizedBox(height: 16),
                              Row(
                                mainAxisAlignment: MainAxisAlignment.end,
                                children: [
                                  OutlinedButton(
                                    style: OutlinedButton.styleFrom(
                                      foregroundColor: AppColors.error,
                                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                                    ),
                                    onPressed: () => _showRejectDialog(context, assignment),
                                    child: const Text('Reject', style: TextStyle(fontSize: 12)),
                                  ),
                                  const SizedBox(width: 8),
                                  ElevatedButton(
                                    style: ElevatedButton.styleFrom(
                                      backgroundColor: AppColors.primary,
                                      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
                                    ),
                                    onPressed: () async {
                                      final ok = await ref
                                          .read(assignmentsNotifierProvider.notifier)
                                          .acceptAssignment(assignment.id);
                                      if (ok && mounted) {
                                        ScaffoldMessenger.of(context).showSnackBar(
                                          const SnackBar(
                                            content: Text('Assignment accepted successfully!'),
                                          ),
                                        );
                                      }
                                    },
                                    child: const Text(
                                      'Accept Offer',
                                      style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                            if (assignment.isAccepted) ...[
                              const SizedBox(height: 14),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                decoration: BoxDecoration(
                                  color: AppColors.primary.withOpacity(0.08),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: const Row(
                                  children: [
                                    Icon(Icons.info_outline, size: 16, color: AppColors.primary),
                                    SizedBox(width: 6),
                                    Expanded(
                                      child: Text(
                                        'Patient से Start OTP प्राप्त करें।',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w600,
                                          color: AppColors.primary,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 10),
                              SizedBox(
                                width: double.infinity,
                                child: ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: AppColors.primary,
                                    padding: const EdgeInsets.symmetric(vertical: 10),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                  icon: const Icon(Icons.play_circle_fill, size: 18, color: Colors.white),
                                  label: const Text(
                                    'Start Shift',
                                    style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                                  ),
                                  onPressed: () {
                                    Navigator.of(context).push(
                                      MaterialPageRoute(
                                        builder: (_) => ShiftAttendanceScreen(assignment: assignment),
                                      ),
                                    );
                                  },
                                ),
                              ),
                            ],
                            if (assignment.status == 'IN_PROGRESS') ...[
                              const SizedBox(height: 12),
                              SizedBox(
                                width: double.infinity,
                                child: ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: Colors.orange.shade800,
                                    padding: const EdgeInsets.symmetric(vertical: 10),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                  icon: const Icon(Icons.timelapse, size: 18, color: Colors.white),
                                  label: const Text(
                                    'Duty In Progress • View / End Shift',
                                    style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                                  ),
                                  onPressed: () {
                                    Navigator.of(context).push(
                                      MaterialPageRoute(
                                        builder: (_) => ShiftAttendanceScreen(assignment: assignment),
                                      ),
                                    );
                                  },
                                ),
                              ),
                            ],
                            if (assignment.status == 'COMPLETED') ...[
                              const SizedBox(height: 12),
                              SizedBox(
                                width: double.infinity,
                                child: OutlinedButton.icon(
                                  style: OutlinedButton.styleFrom(
                                    padding: const EdgeInsets.symmetric(vertical: 10),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                  icon: const Icon(Icons.check_circle, size: 18, color: Colors.green),
                                  label: const Text(
                                    'View Completed Duty',
                                    style: TextStyle(color: Colors.green, fontWeight: FontWeight.bold),
                                  ),
                                  onPressed: () {
                                    Navigator.of(context).push(
                                      MaterialPageRoute(
                                        builder: (_) => ShiftAttendanceScreen(assignment: assignment),
                                      ),
                                    );
                                  },
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ),
    );
  }
}
