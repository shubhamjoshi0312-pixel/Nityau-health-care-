import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/app_strings.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/widgets/primary_button.dart';
import '../domain/home_care_booking.dart';
import 'home_care_notifier.dart';
import 'patient_care_task_screen.dart';
import 'patient_shift_summary_screen.dart';
import 'shift_otp_screen.dart';

class BookingDetailsScreen extends ConsumerStatefulWidget {
  final HomeCareBooking booking;

  const BookingDetailsScreen({super.key, required this.booking});

  @override
  ConsumerState<BookingDetailsScreen> createState() => _BookingDetailsScreenState();
}

class _BookingDetailsScreenState extends ConsumerState<BookingDetailsScreen> {
  late HomeCareBooking _booking;
  bool _isCancelling = false;

  @override
  void initState() {
    super.initState();
    _booking = widget.booking;
  }

  void _showCancelDialog() {
    final reasonCtrl = TextEditingController();
    final formKey = GlobalKey<FormState>();

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Cancel Booking Request'),
        content: Form(
          key: formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Are you sure you want to cancel this home care booking? Please provide a reason for cancellation.',
                style: TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: reasonCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Cancellation Reason',
                  hintText: 'e.g. Patient admitted to hospital, plans changed',
                  border: OutlineInputBorder(),
                ),
                validator: (val) {
                  if (val == null || val.trim().length < 3) return 'Please enter at least 3 characters';
                  return null;
                },
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: Text(AppStrings.cancel),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
            onPressed: () async {
              if (!formKey.currentState!.validate()) return;
              Navigator.of(ctx).pop();
              await _handleCancel(reasonCtrl.text.trim());
            },
            child: const Text('Confirm Cancellation', style: TextStyle(color: Colors.white)),
          ),
        ],
      ),
    );
  }

  Future<void> _handleCancel(String reason) async {
    setState(() => _isCancelling = true);

    final success = await ref
        .read(homeCareNotifierProvider.notifier)
        .cancelBooking(_booking.id, reason);

    if (mounted) {
      setState(() => _isCancelling = false);
      if (success) {
        setState(() {
          _booking = HomeCareBooking(
            id: _booking.id,
            bookingReference: _booking.bookingReference,
            patientId: _booking.patientId,
            serviceType: _booking.serviceType,
            serviceTypeLabel: _booking.serviceTypeLabel,
            shiftType: _booking.shiftType,
            shiftTypeLabel: _booking.shiftTypeLabel,
            serviceDate: _booking.serviceDate,
            startDateTime: _booking.startDateTime,
            endDateTime: _booking.endDateTime,
            startTimeDisplay: _booking.startTimeDisplay,
            endTimeDisplay: _booking.endTimeDisplay,
            durationHours: _booking.durationHours,
            addressLine: _booking.addressLine,
            landmark: _booking.landmark,
            city: _booking.city,
            state: _booking.state,
            pincode: _booking.pincode,
            patientNotes: _booking.patientNotes,
            careRequirements: _booking.careRequirements,
            status: HomeCareBookingStatus.cancelled,
            statusLabel: 'Cancelled',
            cancellationReason: reason,
            cancelledAt: DateTime.now().toIso8601String(),
            isCancellable: false,
            createdAt: _booking.createdAt,
          );
        });
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Booking cancelled successfully'), backgroundColor: AppColors.primary),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Failed to cancel booking'), backgroundColor: AppColors.error),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Booking Details'),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.onBackground,
        elevation: 0,
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header Card
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(AppRadius.card),
                  border: Border.all(color: AppColors.outlineVariant),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'BOOKING REFERENCE',
                              style: TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: AppColors.onSurfaceVariant),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              _booking.bookingReference,
                              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: AppColors.primary),
                            ),
                          ],
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            color: _booking.status == HomeCareBookingStatus.cancelled
                                ? const Color(0xFFFFEBEE)
                                : AppColors.primaryContainer,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            _booking.statusLabel,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                              color: _booking.status == HomeCareBookingStatus.cancelled
                                  ? AppColors.error
                                  : AppColors.primary,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const Divider(height: 24),
                    Text(
                      _booking.serviceTypeLabel,
                      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${_booking.shiftTypeLabel} (${_booking.startTimeDisplay} - ${_booking.endTimeDisplay})',
                      style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Service Schedule Card
              _buildSectionHeader('Schedule Details'),
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: AppColors.outlineVariant),
                ),
                child: Column(
                  children: [
                    _buildRow('Service Date', _booking.serviceDate),
                    const Divider(height: 18),
                    _buildRow('Shift Timing', '${_booking.startTimeDisplay} to ${_booking.endTimeDisplay}'),
                    const Divider(height: 18),
                    _buildRow('Duration', '${_booking.durationHours} Hours'),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Service Address Card
              _buildSectionHeader('Service Address'),
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: AppColors.outlineVariant),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_booking.addressLine, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                    if (_booking.landmark != null && _booking.landmark!.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text('Landmark: ${_booking.landmark}', style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant)),
                    ],
                    const SizedBox(height: 4),
                    Text('${_booking.city}, ${_booking.state} - ${_booking.pincode}',
                        style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant)),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Notes & Requirements if present
              if ((_booking.careRequirements != null && _booking.careRequirements!.isNotEmpty) ||
                  (_booking.patientNotes != null && _booking.patientNotes!.isNotEmpty)) ...[
                _buildSectionHeader('Care Notes & Requirements'),
                const SizedBox(height: 8),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: AppColors.outlineVariant),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (_booking.careRequirements != null && _booking.careRequirements!.isNotEmpty) ...[
                        const Text('Special Care Needs:', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.onSurfaceVariant)),
                        const SizedBox(height: 2),
                        Text(_booking.careRequirements!, style: const TextStyle(fontSize: 13, color: AppColors.onBackground)),
                        const SizedBox(height: 12),
                      ],
                      if (_booking.patientNotes != null && _booking.patientNotes!.isNotEmpty) ...[
                        const Text('Visiting Instructions:', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.onSurfaceVariant)),
                        const SizedBox(height: 2),
                        Text(_booking.patientNotes!, style: const TextStyle(fontSize: 13, color: AppColors.onBackground)),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 16),
              ],

              // Cancellation info if cancelled
              if (_booking.status == HomeCareBookingStatus.cancelled && _booking.cancellationReason != null) ...[
                _buildSectionHeader('Cancellation Information'),
                const SizedBox(height: 8),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFEBEE),
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: const Color(0xFFFFCDD2)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Reason for Cancellation:', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.error)),
                      const SizedBox(height: 4),
                      Text(_booking.cancellationReason!, style: const TextStyle(fontSize: 13, color: AppColors.onBackground)),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
              ],

              // View Shift OTP Action Button
              if (_booking.hasActiveShiftOtp) ...[
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  icon: const Icon(Icons.key, color: Colors.white),
                  label: const Text(
                    'View Shift OTP (ड्यूटी OTP देखें)',
                    style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15),
                  ),
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => ShiftOtpScreen(
                           bookingId: _booking.id,
                           bookingReference: _booking.bookingReference,
                        ),
                      ),
                    );
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primary,
                    minimumSize: const Size(double.infinity, 50),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                  ),
                ),
              ],

              // View Care Tasks Button (Read-Only)
              if (_booking.status != HomeCareBookingStatus.cancelled && _booking.status != HomeCareBookingStatus.requested) ...[
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  icon: const Icon(Icons.playlist_add_check, color: AppColors.primary),
                  label: const Text(
                    'View Care Tasks (कार्य सूची देखें)',
                    style: TextStyle(color: AppColors.primary, fontWeight: FontWeight.bold, fontSize: 15),
                  ),
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => PatientCareTaskScreen(
                          bookingId: _booking.id,
                          bookingReference: _booking.bookingReference,
                        ),
                      ),
                    );
                  },
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(double.infinity, 50),
                    side: const BorderSide(color: AppColors.primary, width: 1.5),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                  ),
                ),
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  icon: const Icon(Icons.description_outlined, color: Color(0xFF006699)),
                  label: const Text(
                    'View Shift Summary (शिफ्ट सारांश देखें)',
                    style: TextStyle(color: Color(0xFF006699), fontWeight: FontWeight.bold, fontSize: 15),
                  ),
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => PatientShiftSummaryScreen(
                          bookingId: _booking.id,
                          bookingReference: _booking.bookingReference,
                        ),
                      ),
                    );
                  },
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(double.infinity, 50),
                    side: const BorderSide(color: Color(0xFF006699), width: 1.5),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                  ),
                ),
              ],

              // Cancel Action Button
              if (_booking.isCancellable) ...[
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  icon: const Icon(Icons.cancel_outlined, color: AppColors.error),
                  label: _isCancelling
                      ? const SizedBox(
                          height: 18,
                          width: 18,
                          child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.error),
                        )
                      : const Text('Cancel Booking Request', style: TextStyle(color: AppColors.error)),
                  onPressed: _isCancelling ? null : _showCancelDialog,
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(double.infinity, 50),
                    side: const BorderSide(color: AppColors.error),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                  ),
                ),
              ],
              const SizedBox(height: 28),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSectionHeader(String title) {
    return Text(
      title,
      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
    );
  }

  Widget _buildRow(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant)),
        Text(value, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.onBackground)),
      ],
    );
  }
}
