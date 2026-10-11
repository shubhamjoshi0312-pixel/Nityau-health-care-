import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/error_card.dart';
import '../../../core/widgets/loading_indicator.dart';
import '../domain/shift_summary.dart';
import 'shift_summary_notifier.dart';

class StaffShiftSummaryScreen extends ConsumerStatefulWidget {
  final String assignmentId;
  final String? bookingReference;

  const StaffShiftSummaryScreen({
    super.key,
    required this.assignmentId,
    this.bookingReference,
  });

  @override
  ConsumerState<StaffShiftSummaryScreen> createState() => _StaffShiftSummaryScreenState();
}

class _StaffShiftSummaryScreenState extends ConsumerState<StaffShiftSummaryScreen> {
  final _formKey = GlobalKey<FormState>();

  late final TextEditingController _summaryController;
  late final TextEditingController _handoverNotesController;
  late final TextEditingController _serviceHighlightsController;
  late final TextEditingController _pendingItemsController;

  @override
  void initState() {
    super.initState();
    _summaryController = TextEditingController();
    _handoverNotesController = TextEditingController();
    _serviceHighlightsController = TextEditingController();
    _pendingItemsController = TextEditingController();
  }

  @override
  void dispose() {
    _summaryController.dispose();
    _handoverNotesController.dispose();
    _serviceHighlightsController.dispose();
    _pendingItemsController.dispose();
    super.dispose();
  }

  Future<void> _handleSubmit() async {
    if (!_formKey.currentState!.validate()) return;

    final notifier = ref.read(shiftSummaryNotifierProvider(widget.assignmentId).notifier);
    final success = await notifier.submitSummary(
      assignmentId: widget.assignmentId,
      summary: _summaryController.text,
      handoverNotes: _handoverNotesController.text,
      serviceHighlights: _serviceHighlightsController.text,
      pendingItems: _pendingItemsController.text,
    );

    if (success && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Shift handover summary submitted successfully (शिफ्ट सारांश दर्ज हुआ)'),
          backgroundColor: Color(0xFF2E7D32),
        ),
      );
    }
  }

  Future<void> _handleFinalize() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Row(
          children: [
            Icon(Icons.lock_outline, color: Color(0xFF2E7D32)),
            SizedBox(width: 8),
            Text('Finalize Shift Summary'),
          ],
        ),
        content: const Text(
          'क्या आप इस शिफ्ट सारांश को अंतिम रूप (Finalize) देना चाहते हैं?\n\n'
          'Finalize करने के पश्चात यह मेडिकल रिकॉर्ड स्थायी (Immutable) हो जाएगा और इसमें कोई बदलाव संभव नहीं होगा।',
          style: TextStyle(fontSize: 14),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel (रद्द करें)'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF2E7D32),
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Confirm Finalize'),
          ),
        ],
      ),
    );

    if (confirmed == true && mounted) {
      final notifier = ref.read(shiftSummaryNotifierProvider(widget.assignmentId).notifier);
      final success = await notifier.finalizeSummary(widget.assignmentId);
      if (success && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Shift summary finalized. Record is permanently locked. (समरी अंतिम रूप से सुरक्षित)'),
            backgroundColor: Color(0xFF2E7D32),
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(shiftSummaryNotifierProvider(widget.assignmentId));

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
              ref.read(shiftSummaryNotifierProvider(widget.assignmentId).notifier)
                  .loadSummary(widget.assignmentId);
            },
          ),
        ],
      ),
      body: state.isLoading
          ? const Center(child: LoadingIndicator(message: 'Loading shift summary...'))
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16.0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Assignment & Booking Header Banner
                  _buildHeaderBanner(state.summary),
                  const SizedBox(height: 16),

                  // Conflict / Error Banners
                  if (state.isConflictError)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 16.0),
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.amber.shade50,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: Colors.amber.shade700),
                        ),
                        child: Row(
                          children: [
                            Icon(Icons.warning_amber_rounded, color: Colors.amber.shade800),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                state.errorMessage ??
                                    'A summary for this shift already exists. Duplicate submission blocked.',
                                style: TextStyle(color: Colors.amber.shade900, fontSize: 13),
                              ),
                            ),
                          ],
                        ),
                      ),
                    )
                  else if (state.isServerUnavailable)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 16.0),
                      child: ErrorCard(
                        message: 'Healthcare server / database is temporarily unavailable. Please try again shortly.',
                        onRetry: () => ref
                            .read(shiftSummaryNotifierProvider(widget.assignmentId).notifier)
                            .loadSummary(widget.assignmentId),
                      ),
                    )
                  else if (state.errorMessage != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 16.0),
                      child: ErrorCard(
                        message: state.errorMessage!,
                        onRetry: () => ref
                            .read(shiftSummaryNotifierProvider(widget.assignmentId).notifier)
                            .loadSummary(widget.assignmentId),
                      ),
                    ),

                  // Display Read-Only view if Summary already exists
                  if (state.summary != null)
                    _buildExistingSummaryView(state.summary!, state.isFinalizing)
                  else
                    // Display Submission Form
                    _buildSubmissionForm(state.isSubmitting),
                ],
              ),
            ),
    );
  }

  Widget _buildHeaderBanner(ShiftSummary? summary) {
    final refCode = summary?.bookingReference ?? widget.bookingReference ?? 'Ref: N/A';
    return Card(
      elevation: 0,
      color: AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: AppColors.outlineVariant.withOpacity(0.5)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.primary.withOpacity(0.1),
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.assignment_turned_in_outlined, color: AppColors.primary),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Booking: $refCode',
                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Assignment ID: ${widget.assignmentId.length > 18 ? "${widget.assignmentId.substring(0, 18)}..." : widget.assignmentId}',
                    style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                  ),
                ],
              ),
            ),
            if (summary != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: summary.status.color.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: summary.status.color.withOpacity(0.4)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      summary.isFinalized ? Icons.lock : Icons.check_circle_outline,
                      size: 14,
                      color: summary.status.color,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      summary.statusLabel,
                      style: TextStyle(
                        color: summary.status.color,
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildExistingSummaryView(ShiftSummary summary, bool isFinalizing) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (summary.isFinalized)
          Container(
            width: double.infinity,
            margin: const EdgeInsets.only(bottom: 16),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: Colors.green.shade50,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: Colors.green.shade300),
            ),
            child: Row(
              children: [
                const Icon(Icons.verified, color: Color(0xFF2E7D32)),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Finalized Medical Record (अंतिम रूप से सुरक्षित)',
                        style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1B5E20), fontSize: 13),
                      ),
                      Text(
                        'Finalized at: ${summary.finalizedAt?.toLocal().toString().split('.').first ?? "Verified"}. This record is strictly immutable.',
                        style: const TextStyle(color: Color(0xFF2E7D32), fontSize: 11),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          )
        else
          Container(
            width: double.infinity,
            margin: const EdgeInsets.only(bottom: 16),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: Colors.blue.shade50,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: Colors.blue.shade300),
            ),
            child: Row(
              children: [
                const Icon(Icons.info_outline, color: Color(0xFF006699)),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text(
                    'Shift summary submitted. You may review clinical notes and finalize when ready.',
                    style: TextStyle(color: Color(0xFF004466), fontSize: 12),
                  ),
                ),
              ],
            ),
          ),

        // 1. Shift Duty Summary
        _buildDisplayCard(
          title: 'Shift Duty Summary (कर्तव्य सारांश)',
          icon: Icons.notes,
          content: summary.summary,
        ),
        const SizedBox(height: 12),

        // 2. Handover Notes
        if (summary.hasHandoverNotes) ...[
          _buildDisplayCard(
            title: 'Clinical Handover Notes (देखभाल व हैंडओवर निर्देश)',
            icon: Icons.forward_to_inbox,
            content: summary.handoverNotes!,
          ),
          const SizedBox(height: 12),
        ],

        // 3. Service Highlights
        if (summary.hasServiceHighlights) ...[
          _buildDisplayCard(
            title: 'Service Highlights (मुख्य सेवाएं व अवलोकन)',
            icon: Icons.star_border,
            content: summary.serviceHighlights!,
          ),
          const SizedBox(height: 12),
        ],

        // 4. Pending Items
        if (summary.hasPendingItems) ...[
          _buildDisplayCard(
            title: 'Pending Items / Next Steps (आगामी देखभाल बिंदु)',
            icon: Icons.pending_actions,
            content: summary.pendingItems!,
          ),
          const SizedBox(height: 16),
        ],

        // Action: Finalize button if not yet finalized
        if (!summary.isFinalized) ...[
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            height: 50,
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF2E7D32),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
              icon: isFinalizing
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                    )
                  : const Icon(Icons.lock_outline),
              label: Text(
                isFinalizing ? 'Finalizing Record...' : 'Finalize Shift Summary (अंतिम रूप दें)',
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
              ),
              onPressed: isFinalizing ? null : _handleFinalize,
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildDisplayCard({
    required String title,
    required IconData icon,
    required String content,
  }) {
    return Card(
      elevation: 0,
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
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

  Widget _buildSubmissionForm(bool isSubmitting) {
    return Form(
      key: _formKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Duty Handover Documentation',
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16, color: AppColors.onBackground),
          ),
          const SizedBox(height: 4),
          const Text(
            'Shift समाप्त होने के उपरांत पूर्ण की गई सेवा, देखभाल व अगले स्टाफ के लिए हैंडओवर विवरण दर्ज करें।',
            style: TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
          ),
          const SizedBox(height: 16),

          // 1. Summary (Required)
          TextFormField(
            controller: _summaryController,
            enabled: !isSubmitting,
            maxLines: 4,
            maxLength: 2000,
            decoration: InputDecoration(
              labelText: 'Shift Summary (कर्तव्य सारांश) *',
              hintText: 'e.g. Morning shift completed. Assisted patient with vitals, medication, breakfast, and balcony mobility.',
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
              alignLabelWithHint: true,
            ),
            validator: (value) {
              if (value == null || value.trim().isEmpty) {
                return 'Shift summary is required (सारांश भरना अनिवार्य है)';
              }
              if (value.trim().length < 5) {
                return 'Summary must be at least 5 characters (न्यूनतम 5 अक्षर)';
              }
              if (value.trim().length > 2000) {
                return 'Summary cannot exceed 2000 characters (अधिकतम 2000 अक्षर)';
              }
              return null;
            },
          ),
          const SizedBox(height: 16),

          // 2. Handover Notes (Optional)
          TextFormField(
            controller: _handoverNotesController,
            enabled: !isSubmitting,
            maxLines: 3,
            maxLength: 2000,
            decoration: InputDecoration(
              labelText: 'Handover Notes (देखभाल व हैंडओवर निर्देश)',
              hintText: 'e.g. Patient resting comfortably. Next caregiver to assist with 2 PM medicine and hydration check.',
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
              alignLabelWithHint: true,
            ),
            validator: (value) {
              if (value != null && value.trim().length > 2000) {
                return 'Handover notes cannot exceed 2000 characters';
              }
              return null;
            },
          ),
          const SizedBox(height: 16),

          // 3. Service Highlights (Optional)
          TextFormField(
            controller: _serviceHighlightsController,
            enabled: !isSubmitting,
            maxLines: 2,
            maxLength: 1000,
            decoration: InputDecoration(
              labelText: 'Service Highlights (मुख्य सेवाएं व अवलोकन)',
              hintText: 'e.g. Wound dressing sanitized; patient mobility improved; vital signs normal.',
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
              alignLabelWithHint: true,
            ),
            validator: (value) {
              if (value != null && value.trim().length > 1000) {
                return 'Service highlights cannot exceed 1000 characters';
              }
              return null;
            },
          ),
          const SizedBox(height: 16),

          // 4. Pending Items (Optional)
          TextFormField(
            controller: _pendingItemsController,
            enabled: !isSubmitting,
            maxLines: 2,
            maxLength: 1000,
            decoration: InputDecoration(
              labelText: 'Pending Items / Next Steps (आगामी देखभाल बिंदु)',
              hintText: 'e.g. Evening physician consultation scheduled at 6 PM.',
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
              alignLabelWithHint: true,
            ),
            validator: (value) {
              if (value != null && value.trim().length > 1000) {
                return 'Pending items cannot exceed 1000 characters';
              }
              return null;
            },
          ),
          const SizedBox(height: 24),

          // Submit Action Button
          SizedBox(
            width: double.infinity,
            height: 50,
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
              icon: isSubmitting
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                    )
                  : const Icon(Icons.send_rounded),
              label: Text(
                isSubmitting ? 'Submitting Summary...' : 'Submit Shift Summary (सारांश जमा करें)',
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
              ),
              onPressed: isSubmitting ? null : _handleSubmit,
            ),
          ),
        ],
      ),
    );
  }
}
