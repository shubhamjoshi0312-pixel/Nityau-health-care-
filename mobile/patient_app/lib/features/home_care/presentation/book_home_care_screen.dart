import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/app_strings.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/custom_text_field.dart';
import '../../../core/widgets/primary_button.dart';
import '../../profile/presentation/profile_notifier.dart';
import '../../profile/domain/profile_state.dart';
import '../domain/home_care_service_type.dart';
import '../domain/home_care_shift.dart';
import 'booking_success_screen.dart';
import 'home_care_notifier.dart';

class BookHomeCareScreen extends ConsumerStatefulWidget {
  final HomeCareServiceType selectedService;
  final HomeCareShift selectedShift;

  const BookHomeCareScreen({
    super.key,
    required this.selectedService,
    required this.selectedShift,
  });

  @override
  ConsumerState<BookHomeCareScreen> createState() => _BookHomeCareScreenState();
}

class _BookHomeCareScreenState extends ConsumerState<BookHomeCareScreen> {
  final _formKey = GlobalKey<FormState>();

  late DateTime _selectedDate;
  late TextEditingController _addressCtrl;
  late TextEditingController _landmarkCtrl;
  late TextEditingController _cityCtrl;
  late TextEditingController _stateCtrl;
  late TextEditingController _pincodeCtrl;
  late TextEditingController _notesCtrl;
  late TextEditingController _careReqCtrl;

  bool _isSubmitting = false;

  @override
  void initState() {
    super.initState();
    // Default to tomorrow in local time
    final now = DateTime.now();
    _selectedDate = now.add(const Duration(days: 1));

    _addressCtrl = TextEditingController();
    _landmarkCtrl = TextEditingController();
    _cityCtrl = TextEditingController();
    _stateCtrl = TextEditingController();
    _pincodeCtrl = TextEditingController();
    _notesCtrl = TextEditingController();
    _careReqCtrl = TextEditingController();

    // Pre-fill address from patient profile if available
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final profileState = ref.read(profileNotifierProvider);
      if (profileState is ProfileLoaded) {
        final profile = profileState.profile;
        if (_addressCtrl.text.isEmpty && profile.addressLine1 != null) {
          _addressCtrl.text = profile.addressLine1!;
        }
        if (_cityCtrl.text.isEmpty && profile.city != null) {
          _cityCtrl.text = profile.city!;
        }
        if (_stateCtrl.text.isEmpty && profile.state != null) {
          _stateCtrl.text = profile.state!;
        }
        if (_pincodeCtrl.text.isEmpty && profile.pincode != null) {
          _pincodeCtrl.text = profile.pincode!;
        }
      }
    });
  }

  @override
  void dispose() {
    _addressCtrl.dispose();
    _landmarkCtrl.dispose();
    _cityCtrl.dispose();
    _stateCtrl.dispose();
    _pincodeCtrl.dispose();
    _notesCtrl.dispose();
    _careReqCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _selectedDate,
      firstDate: now,
      lastDate: now.add(const Duration(days: 90)),
      builder: (context, child) {
        return Theme(
          data: Theme.of(context).copyWith(
            colorScheme: const ColorScheme.light(
              primary: AppColors.primary,
              onPrimary: Colors.white,
              onSurface: AppColors.onBackground,
            ),
          ),
          child: child!,
        );
      },
    );
    if (picked != null) {
      setState(() => _selectedDate = picked);
    }
  }

  Future<void> _handleSubmit() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() => _isSubmitting = true);

    final dateStr =
        '${_selectedDate.year.toString().padLeft(4, '0')}-${_selectedDate.month.toString().padLeft(2, '0')}-${_selectedDate.day.toString().padLeft(2, '0')}';

    final payload = <String, dynamic>{
      'serviceType': widget.selectedService.value,
      'shiftType': widget.selectedShift.value,
      'serviceDate': dateStr,
      'address': _addressCtrl.text.trim(),
      if (_landmarkCtrl.text.trim().isNotEmpty) 'landmark': _landmarkCtrl.text.trim(),
      'city': _cityCtrl.text.trim(),
      'state': _stateCtrl.text.trim(),
      'pincode': _pincodeCtrl.text.trim(),
      if (_notesCtrl.text.trim().isNotEmpty) 'patientNotes': _notesCtrl.text.trim(),
      if (_careReqCtrl.text.trim().isNotEmpty) 'careRequirements': _careReqCtrl.text.trim(),
    };

    try {
      final booking = await ref.read(homeCareNotifierProvider.notifier).createBooking(payload);
      if (mounted && booking != null) {
        setState(() => _isSubmitting = false);
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(builder: (_) => BookingSuccessScreen(booking: booking)),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() => _isSubmitting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Failed to submit booking: $e'),
            backgroundColor: AppColors.error,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final formattedDate =
        '${_selectedDate.day.toString().padLeft(2, '0')}/${_selectedDate.month.toString().padLeft(2, '0')}/${_selectedDate.year}';

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Book Home Care'),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.onBackground,
        elevation: 0,
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Booking Summary Card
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
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            widget.selectedService.label,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                              color: AppColors.primary,
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: AppColors.primaryContainer,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              '${widget.selectedShift.durationHours}h Shift',
                              style: const TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.bold,
                                color: AppColors.onPrimaryContainer,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '${widget.selectedShift.label} • ${widget.selectedShift.timeRange}',
                        style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // Date Picker Field
                const Text(
                  'Service Date',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                ),
                const SizedBox(height: 8),
                InkWell(
                  onTap: _pickDate,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  child: Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(AppRadius.md),
                      border: Border.all(color: AppColors.outlineVariant),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.calendar_today, size: 18, color: AppColors.primary),
                            const SizedBox(width: 12),
                            Text(
                              formattedDate,
                              style: const TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                                color: AppColors.onBackground,
                              ),
                            ),
                          ],
                        ),
                        const Icon(Icons.arrow_drop_down, color: AppColors.onSurfaceVariant),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 20),

                // Service Address Section
                const Text(
                  'Service Address',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _addressCtrl,
                  label: 'Street Address / Flat / Building',
                  hint: 'e.g. Flat 302, Green Enclave',
                  validator: (val) {
                    if (val == null || val.trim().length < 5) return 'Enter full street address (min 5 chars)';
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _landmarkCtrl,
                  label: 'Landmark (Optional)',
                  hint: 'e.g. Near Apollo Pharmacy',
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: CustomTextField(
                        controller: _cityCtrl,
                        label: 'City',
                        validator: (val) {
                          if (val == null || val.trim().length < 2) return 'City is required';
                          return null;
                        },
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: CustomTextField(
                        controller: _stateCtrl,
                        label: 'State',
                        validator: (val) {
                          if (val == null || val.trim().length < 2) return 'State is required';
                          return null;
                        },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _pincodeCtrl,
                  label: 'PIN Code',
                  keyboardType: TextInputType.number,
                  inputFormatters: [
                    FilteringTextInputFormatter.digitsOnly,
                    LengthLimitingTextInputFormatter(6),
                  ],
                  validator: (val) {
                    if (val == null || !RegExp(r'^[1-9][0-9]{5}$').hasMatch(val.trim())) {
                      return 'Enter valid 6-digit Indian PIN';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 20),

                // Care Notes Section
                const Text(
                  'Patient Care Requirements & Notes',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _careReqCtrl,
                  label: 'Special Care Needs (Optional)',
                  hint: 'e.g. Bedridden, Catheter care, Post-CABG recovery',
                  maxLines: 2,
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _notesCtrl,
                  label: 'Instructions for Visiting Staff (Optional)',
                  hint: 'e.g. Call before arrival; entrance from gate 2',
                  maxLines: 2,
                ),
                const SizedBox(height: 28),

                // Submit Button
                PrimaryButton(
                  label: 'Submit Booking Request',
                  icon: Icons.check_circle_outline,
                  isLoading: _isSubmitting,
                  onPressed: _handleSubmit,
                ),
                const SizedBox(height: 24),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
