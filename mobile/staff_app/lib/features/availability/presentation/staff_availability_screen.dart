import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../auth/domain/auth_state.dart';
import '../../auth/domain/user_role.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../domain/staff_availability.dart';
import '../domain/staff_capability.dart';
import '../domain/staff_shift.dart';
import 'availability_notifier.dart';

class StaffAvailabilityScreen extends ConsumerStatefulWidget {
  const StaffAvailabilityScreen({super.key});

  @override
  ConsumerState<StaffAvailabilityScreen> createState() => _StaffAvailabilityScreenState();
}

class _StaffAvailabilityScreenState extends ConsumerState<StaffAvailabilityScreen> {
  DateTime _selectedDate = DateTime.now().add(const Duration(days: 1));
  StaffShift _selectedShift = StaffShift.morning;
  StaffCapability? _selectedCapability;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final authState = ref.read(authNotifierProvider);
      final role = authState is Authenticated ? authState.session.role : UserRole.staffNurse;
      final caps = StaffCapability.getCapabilitiesForRole(role);
      if (caps.isNotEmpty && _selectedCapability == null) {
        setState(() {
          _selectedCapability = caps.first;
        });
      }
    });
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final firstDate = now;
    final lastDate = now.add(const Duration(days: 90));

    final picked = await showDatePicker(
      context: context,
      initialDate: _selectedDate.isBefore(firstDate) ? firstDate : _selectedDate,
      firstDate: firstDate,
      lastDate: lastDate,
      helpText: 'Select Availability Date (ड्यूटी की तारीख चुनें)',
    );

    if (picked != null) {
      setState(() {
        _selectedDate = picked;
      });
    }
  }

  String _formatDate(DateTime d) {
    final year = d.year.toString();
    final month = d.month.toString().padStart(2, '0');
    final day = d.day.toString().padStart(2, '0');
    return '$year-$month-$day';
  }

  Future<void> _submitAvailability() async {
    if (_selectedCapability == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select a valid service capability')),
      );
      return;
    }

    final dateStr = _formatDate(_selectedDate);

    final success = await ref.read(availabilityNotifierProvider.notifier).createAvailability(
          serviceDate: dateStr,
          shift: _selectedShift,
          capability: _selectedCapability!,
        );

    if (mounted) {
      final state = ref.read(availabilityNotifierProvider);
      if (success) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: AppColors.primary,
            content: Text(state.successMessage ?? 'Availability declared successfully'),
          ),
        );
      } else if (state.errorMessage != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: AppColors.error,
            content: Text(state.errorMessage!),
          ),
        );
      }
    }
  }

  void _showCancelDialog(StaffAvailability item) {
    final reasonController = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          title: const Text('Cancel Availability (उपलब्धता रद्द करें)'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Date: ${item.serviceDate} • ${item.shiftTypeLabel}',
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
              ),
              const SizedBox(height: 12),
              const Text('Please state the reason for cancellation (कम से कम 3 अक्षर):'),
              const SizedBox(height: 8),
              TextField(
                controller: reasonController,
                decoration: const InputDecoration(
                  hintText: 'e.g. Hospital clinical duty conflict',
                  border: OutlineInputBorder(),
                ),
                maxLines: 2,
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('Keep (रखें)'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
              onPressed: () async {
                final reason = reasonController.text.trim();
                if (reason.length < 3) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Cancellation reason must be at least 3 characters')),
                  );
                  return;
                }
                Navigator.of(ctx).pop();
                await ref
                    .read(availabilityNotifierProvider.notifier)
                    .cancelAvailability(id: item.id, reason: reason);
              },
              child: const Text('Confirm Cancel', style: TextStyle(color: Colors.white)),
            ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authNotifierProvider);
    final userSession = authState is Authenticated ? authState.session : null;
    final role = userSession?.role ?? UserRole.staffNurse;
    final allowedCaps = StaffCapability.getCapabilitiesForRole(role);

    final availabilityState = ref.watch(availabilityNotifierProvider);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Home Care Availability (ड्यूटी उपलब्धता)'),
        backgroundColor: Colors.white,
        elevation: 0,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: () => ref.read(availabilityNotifierProvider.notifier).loadAvailabilities(),
          ),
        ],
      ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => ref.read(availabilityNotifierProvider.notifier).loadAvailabilities(),
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Declaration Card
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: AppColors.outlineVariant),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Icon(Icons.event_available, color: AppColors.primary, size: 24),
                          const SizedBox(width: 8),
                          const Text(
                            'Declare Availability Window',
                            style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Verified Role: ${role.label}',
                        style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                      ),
                      const Divider(height: 24),

                      // 1. Capability Selector
                      const Text('1. Clinical Capability (सेवा प्रकार)', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                      const SizedBox(height: 8),
                      DropdownButtonFormField<StaffCapability>(
                        value: _selectedCapability ?? (allowedCaps.isNotEmpty ? allowedCaps.first : null),
                        decoration: const InputDecoration(
                          border: OutlineInputBorder(),
                          contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        ),
                        items: allowedCaps.map((c) {
                          return DropdownMenuItem(
                            value: c,
                            child: Text(c.label, style: const TextStyle(fontSize: 13)),
                          );
                        }).toList(),
                        onChanged: (val) {
                          if (val != null) setState(() => _selectedCapability = val);
                        },
                      ),
                      const SizedBox(height: 16),

                      // 2. Date Selector
                      const Text('2. Service Date (सेवा की तारीख)', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                      const SizedBox(height: 8),
                      InkWell(
                        onTap: _pickDate,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          decoration: BoxDecoration(
                            border: Border.all(color: AppColors.outlineVariant),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                _formatDate(_selectedDate),
                                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                              ),
                              const Icon(Icons.calendar_month, color: AppColors.primary, size: 20),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),

                      // 3. Shift Selector
                      const Text('3. Shift Window (शिफ्ट का समय)', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                      const SizedBox(height: 8),
                      ...StaffShift.values.map((s) {
                        final isSelected = _selectedShift == s;
                        return InkWell(
                          onTap: () => setState(() => _selectedShift = s),
                          child: Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: isSelected ? AppColors.primary.withOpacity(0.08) : Colors.white,
                              border: Border.all(
                                color: isSelected ? AppColors.primary : AppColors.outlineVariant,
                                width: isSelected ? 1.5 : 1,
                              ),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Row(
                              children: [
                                Icon(
                                  isSelected ? Icons.radio_button_checked : Icons.radio_button_off,
                                  color: isSelected ? AppColors.primary : AppColors.onSurfaceVariant,
                                  size: 18,
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(s.label, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                                      Text('${s.timingDisplay} • ${s.durationHours} hrs', style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant)),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      }),
                      const SizedBox(height: 16),

                      // Submit Button
                      SizedBox(
                        width: double.infinity,
                        height: 48,
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                          onPressed: availabilityState.isSubmitting ? null : _submitAvailability,
                          child: availabilityState.isSubmitting
                              ? const SizedBox(
                                  height: 20,
                                  width: 20,
                                  child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                                )
                              : const Text(
                                  'Declare Availability (उपलब्धता दर्ज करें)',
                                  style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                                ),
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 24),

                // My Availabilities List Header
                const Text(
                  'My Declarations (मेरी दर्ज उपलब्धता)',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 12),

                if (availabilityState.isLoading)
                  const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator()))
                else if (availabilityState.availabilities.isEmpty)
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(24),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.outlineVariant),
                    ),
                    child: const Center(
                      child: Text(
                        'No availability windows declared yet.\nSelect date and shift above to declare availability.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: AppColors.onSurfaceVariant, fontSize: 13),
                      ),
                    ),
                  )
                else
                  ...availabilityState.availabilities.map((item) {
                    final isAvailable = item.status == 'AVAILABLE';

                    return Container(
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.outlineVariant),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                item.shiftTypeLabel,
                                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: isAvailable ? Colors.green.withOpacity(0.12) : Colors.grey.withOpacity(0.15),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Text(
                                  item.statusLabel,
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.bold,
                                    color: isAvailable ? Colors.green[800] : Colors.grey[700],
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text('Capability: ${item.serviceTypeLabel}', style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant)),
                          Text('Date: ${item.serviceDate}', style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant)),
                          Text('Hours: ${item.startTimeDisplay} – ${item.endTimeDisplay} (${item.durationHours}h)', style: const TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant)),
                          if (item.cancellationReason != null) ...[
                            const SizedBox(height: 4),
                            Text('Cancelled: "${item.cancellationReason}"', style: const TextStyle(fontSize: 11, color: AppColors.error, fontStyle: FontStyle.italic)),
                          ],
                          if (item.isCancellable) ...[
                            const SizedBox(height: 10),
                            Align(
                              alignment: Alignment.centerRight,
                              child: TextButton.icon(
                                style: TextButton.styleFrom(foregroundColor: AppColors.error),
                                icon: const Icon(Icons.cancel_outlined, size: 16),
                                label: const Text('Cancel (रद्द करें)', style: TextStyle(fontSize: 12)),
                                onPressed: () => _showCancelDialog(item),
                              ),
                            ),
                          ],
                        ],
                      ),
                    );
                  }),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
