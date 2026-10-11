import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/widgets/error_card.dart';
import '../../../core/widgets/loading_indicator.dart';
import '../domain/patient_shift_summary.dart';
import 'patient_shift_summary_notifier.dart';

class PatientShiftSummaryScreen extends ConsumerWidget {
  final String bookingId;
  final String? bookingReference;

  const PatientShiftSummaryScreen({
    super.key,
    required this.bookingId,
    this.bookingReference,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(patientShiftSummaryNotifierProvider(bookingId));
    final refText = widget.bookingReference ?? 'Booking Details';

    return Scaffold(
      appBar: AppBar(
        title: const Text('Shift Handover & Summary'),
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh',
            onPressed: () {
              ref.read(patientShiftSummaryNotifierProvider(bookingId).notifier).loadSummary(bookingId);
            },
          ),
        ],
      ),
      body: state.isLoading
          ? const Center(child: LoadingIndicator(message: 'Loading shift summary...'))
          : state.errorMessage != null
              ? Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: ErrorCard(
                    message: state.errorMessage!,
                    onRetry: () => ref
                        .read(patientShiftSummaryNotifierProvider(bookingId).notifier)
                        .loadSummary(bookingId),
                  ),
                )
              : state.isNotFound || state.summary == null
                  ? _buildNotYetAvailable(context, refText)
                  : SingleChildScrollView(
                      padding: const EdgeInsets.all(16.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          _buildHeaderCard(context, state.summary!, refText),
                          const SizedBox(height: 16),
                          _buildSummaryContent(state.summary!),
                        ],
                      ),
                    ),
    );
  }

  Widget _buildNotYetAvailable(BuildContext context, String refText) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24.0),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: AppColors.primary.withOpacity(0.08),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.assignment_late_outlined,
                size: 54,
                color: AppColors.primary,
              ),
            ),
            const SizedBox(height: 20),
            Text(
              'Summary Pending (सारांश प्रतीक्षारत)',
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.bold,
                    color: AppColors.onBackground,
                  ),
            ),
            const SizedBox(height: 8),
            Text(
              'इस बुकिंग ($refText) के लिए विज़िटिंग केयरगिवर / नर्स द्वारा ड्यूटी समाप्त होने पर शिफ्ट सारांश दर्ज किया जाएगा।',
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant, height: 1.4),
            ),
            const SizedBox(height: 24),
            OutlinedButton.icon(
              icon: const Icon(Icons.arrow_back),
              label: const Text('Back to Booking Details'),
              onPressed: () => Navigator.of(context).pop(),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildHeaderCard(BuildContext context, PatientShiftSummary summary, String refText) {
    return Card(
      elevation: 0,
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        side: BorderSide(color: AppColors.outlineVariant),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF2E7D32).withOpacity(0.12),
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.verified_outlined, color: Color(0xFF2E7D32)),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    summary.bookingReference.isNotEmpty ? summary.bookingReference : refText,
                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Submitted: ${summary.submittedAt.toLocal().toString().split('.').first}',
                    style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                  ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              decoration: BoxDecoration(
                color: summary.isFinalized
                    ? const Color(0xFF2E7D32).withOpacity(0.12)
                    : Colors.blue.withOpacity(0.12),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: summary.isFinalized
                      ? const Color(0xFF2E7D32).withOpacity(0.4)
                      : Colors.blue.withOpacity(0.4),
                ),
              ),
              child: Text(
                summary.statusLabel,
                style: TextStyle(
                  color: summary.isFinalized ? const Color(0xFF2E7D32) : Colors.blue.shade800,
                  fontSize: 12,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSummaryContent(PatientShiftSummary summary) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // 1. Shift Duty Summary (Required)
        _buildInfoCard(
          title: 'Care & Duty Summary (सेवा सारांश)',
          icon: Icons.notes,
          content: summary.summary,
        ),
        const SizedBox(height: 12),

        // 2. Handover Notes
        if (summary.hasHandoverNotes) ...[
          _buildInfoCard(
            title: 'Care Instructions & Handover (देखभाल संबंधी निर्देश)',
            icon: Icons.forward_to_inbox,
            content: summary.handoverNotes!,
          ),
          const SizedBox(height: 12),
        ],

        // 3. Service Highlights
        if (summary.hasServiceHighlights) ...[
          _buildInfoCard(
            title: 'Service Highlights (मुख्य सेवाएं व अवलोकन)',
            icon: Icons.star_outline,
            content: summary.serviceHighlights!,
          ),
          const SizedBox(height: 12),
        ],

        // 4. Pending Items
        if (summary.hasPendingItems) ...[
          _buildInfoCard(
            title: 'Upcoming / Pending Follow-up (आगामी बिंदु)',
            icon: Icons.pending_actions,
            content: summary.pendingItems!,
          ),
          const SizedBox(height: 12),
        ],

        const SizedBox(height: 16),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(AppRadius.sm),
            border: Border.all(color: AppColors.outlineVariant.withOpacity(0.5)),
          ),
          child: const Row(
            children: [
              Icon(Icons.security, size: 16, color: AppColors.primary),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Verified clinical record submitted by authorized healthcare caregiver.',
                  style: TextStyle(fontSize: 11, color: AppColors.onSurfaceVariant),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildInfoCard({
    required String title,
    required IconData icon,
    required String content,
  }) {
    return Card(
      elevation: 0,
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        side: BorderSide(color: AppColors.outlineVariant),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(icon, size: 18, color: AppColors.primary),
                const SizedBox(width: 8),
                Text(
                  title,
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 14,
                    color: AppColors.primary,
                  ),
                ),
              ],
            ),
            const Divider(height: 20),
            Text(
              content,
              style: const TextStyle(fontSize: 14, height: 1.4, color: AppColors.onSurface),
            ),
          ],
        ),
      ),
    );
  }
}
