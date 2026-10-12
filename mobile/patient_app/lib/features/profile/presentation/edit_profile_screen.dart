import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/app_strings.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/custom_text_field.dart';
import '../../../core/widgets/primary_button.dart';
import '../domain/patient_profile.dart';
import 'profile_notifier.dart';

class EditProfileScreen extends ConsumerStatefulWidget {
  final PatientProfile profile;

  const EditProfileScreen({super.key, required this.profile});

  @override
  ConsumerState<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends ConsumerState<EditProfileScreen> {
  final _formKey = GlobalKey<FormState>();

  late TextEditingController _firstNameController;
  late TextEditingController _lastNameController;
  late TextEditingController _addressLine1Controller;
  late TextEditingController _addressLine2Controller;
  late TextEditingController _cityController;
  late TextEditingController _stateController;
  late TextEditingController _pincodeController;

  late Gender _selectedGender;
  late BloodGroup _selectedBloodGroup;
  DateTime? _selectedDob;
  late String _selectedLanguage;
  bool _isSaving = false;

  @override
  void initState() {
    super.initState();
    _firstNameController = TextEditingController(text: widget.profile.firstName ?? '');
    _lastNameController = TextEditingController(text: widget.profile.lastName ?? '');
    _addressLine1Controller = TextEditingController(text: widget.profile.addressLine1 ?? '');
    _addressLine2Controller = TextEditingController(text: widget.profile.addressLine2 ?? '');
    _cityController = TextEditingController(text: widget.profile.city ?? '');
    _stateController = TextEditingController(text: widget.profile.state ?? '');
    _pincodeController = TextEditingController(text: widget.profile.pincode ?? '');

    _selectedGender = widget.profile.gender;
    _selectedBloodGroup = widget.profile.bloodGroup;
    if (widget.profile.dateOfBirth != null) {
      _selectedDob = DateTime.tryParse(widget.profile.dateOfBirth!);
    }
    _selectedLanguage = widget.profile.preferredLanguage;
  }

  @override
  void dispose() {
    _firstNameController.dispose();
    _lastNameController.dispose();
    _addressLine1Controller.dispose();
    _addressLine2Controller.dispose();
    _cityController.dispose();
    _stateController.dispose();
    _pincodeController.dispose();
    super.dispose();
  }

  Future<void> _pickDob() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _selectedDob ?? DateTime(1995, 1, 1),
      firstDate: DateTime(now.year - 120),
      lastDate: now,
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
      setState(() => _selectedDob = picked);
    }
  }

  Future<void> _handleSave() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() => _isSaving = true);

    final payload = <String, dynamic>{
      'firstName': _firstNameController.text.trim(),
      'lastName': _lastNameController.text.trim(),
      if (_selectedDob != null)
        'dateOfBirth': '${_selectedDob!.year.toString().padLeft(4, '0')}-${_selectedDob!.month.toString().padLeft(2, '0')}-${_selectedDob!.day.toString().padLeft(2, '0')}',
      'gender': _selectedGender.value,
      'bloodGroup': _selectedBloodGroup.value,
      'addressLine1': _addressLine1Controller.text.trim(),
      'addressLine2': _addressLine2Controller.text.trim(),
      'city': _cityController.text.trim(),
      'state': _stateController.text.trim(),
      'pincode': _pincodeController.text.trim(),
      'preferredLanguage': _selectedLanguage,
    };

    final success = await ref.read(profileNotifierProvider.notifier).updateProfile(payload);

    if (mounted) {
      setState(() => _isSaving = false);
      if (success) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Profile updated successfully'),
            backgroundColor: AppColors.primary,
          ),
        );
        Navigator.of(context).pop();
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Failed to update profile. Please check inputs and retry.'),
            backgroundColor: AppColors.error,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: Text(AppStrings.editProfile),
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
                // Patient ID Readonly Card
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: AppColors.primaryContainer,
                    borderRadius: BorderRadius.circular(AppRadius.md),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.badge_outlined, color: AppColors.primary),
                      const SizedBox(width: 12),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'IMMUTABLE PATIENT ID',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.bold,
                              color: AppColors.primary,
                              letterSpacing: 1.0,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            widget.profile.patientId,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                              color: AppColors.onPrimaryContainer,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // Name Fields
                const Text(
                  'Name & Demographics',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _firstNameController,
                  label: AppStrings.firstName,
                  validator: (val) {
                    if (val == null || val.trim().isEmpty) return 'First name is required';
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _lastNameController,
                  label: AppStrings.lastName,
                  validator: (val) {
                    if (val == null || val.trim().isEmpty) return 'Last name is required';
                    return null;
                  },
                ),
                const SizedBox(height: 16),

                // Date of Birth
                const Text(
                  'Date of Birth',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.onSurfaceVariant),
                ),
                const SizedBox(height: 6),
                InkWell(
                  onTap: _pickDob,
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
                        Text(
                          _selectedDob != null
                              ? '${_selectedDob!.day.toString().padLeft(2, '0')}/${_selectedDob!.month.toString().padLeft(2, '0')}/${_selectedDob!.year}'
                              : 'Select Date of Birth',
                          style: TextStyle(
                            fontSize: 15,
                            color: _selectedDob != null ? AppColors.onBackground : AppColors.onSurfaceVariant,
                          ),
                        ),
                        const Icon(Icons.calendar_today, size: 18, color: AppColors.primary),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),

                // Gender Selection
                const Text(
                  'Gender',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.onSurfaceVariant),
                ),
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: AppColors.outlineVariant),
                  ),
                  child: DropdownButtonHideUnderline(
                    child: DropdownButton<Gender>(
                      value: _selectedGender,
                      isExpanded: true,
                      onChanged: (g) {
                        if (g != null) setState(() => _selectedGender = g);
                      },
                      items: Gender.values.map((g) {
                        return DropdownMenuItem(
                          value: g,
                          child: Text(g.label),
                        );
                      }).toList(),
                    ),
                  ),
                ),
                const SizedBox(height: 16),

                // Blood Group Selection
                const Text(
                  'Blood Group',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.onSurfaceVariant),
                ),
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: AppColors.outlineVariant),
                  ),
                  child: DropdownButtonHideUnderline(
                    child: DropdownButton<BloodGroup>(
                      value: _selectedBloodGroup,
                      isExpanded: true,
                      onChanged: (bg) {
                        if (bg != null) setState(() => _selectedBloodGroup = bg);
                      },
                      items: BloodGroup.values.map((bg) {
                        return DropdownMenuItem(
                          value: bg,
                          child: Text(bg.display),
                        );
                      }).toList(),
                    ),
                  ),
                ),
                const SizedBox(height: 24),

                // Address Section
                const Text(
                  'Address Information',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _addressLine1Controller,
                  label: AppStrings.addressLine1,
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _addressLine2Controller,
                  label: 'Address Line 2 (Optional)',
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: CustomTextField(
                        controller: _cityController,
                        label: AppStrings.city,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: CustomTextField(
                        controller: _stateController,
                        label: AppStrings.state,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                CustomTextField(
                  controller: _pincodeController,
                  label: AppStrings.pincode,
                  keyboardType: TextInputType.number,
                  inputFormatters: [
                    FilteringTextInputFormatter.digitsOnly,
                    LengthLimitingTextInputFormatter(6),
                  ],
                  validator: (val) {
                    if (val != null && val.isNotEmpty && !RegExp(r'^[1-9][0-9]{5}$').hasMatch(val)) {
                      return 'Enter valid 6-digit Indian PIN';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 32),

                // Save Action Button
                PrimaryButton(
                  label: AppStrings.saveChanges,
                  isLoading: _isSaving,
                  icon: Icons.check,
                  onPressed: _handleSave,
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
