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

class EmergencyContactsScreen extends ConsumerStatefulWidget {
  final PatientProfile profile;

  const EmergencyContactsScreen({super.key, required this.profile});

  @override
  ConsumerState<EmergencyContactsScreen> createState() => _EmergencyContactsScreenState();
}

class _EmergencyContactsScreenState extends ConsumerState<EmergencyContactsScreen> {
  late List<EmergencyContact> _contacts;
  bool _isSaving = false;

  @override
  void initState() {
    super.initState();
    _contacts = List.from(widget.profile.emergencyContacts);
  }

  void _showAddContactDialog() {
    final formKey = GlobalKey<FormState>();
    final nameCtrl = TextEditingController();
    final relCtrl = TextEditingController();
    final mobileCtrl = TextEditingController();
    int priority = 1;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 24,
                bottom: MediaQuery.of(context).viewInsets.bottom + 24,
              ),
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          AppStrings.addContact,
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.bold,
                            color: AppColors.onBackground,
                          ),
                        ),
                        IconButton(
                          icon: const Icon(Icons.close),
                          onPressed: () => Navigator.of(context).pop(),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    CustomTextField(
                      controller: nameCtrl,
                      label: 'Contact Name',
                      hint: 'e.g., Rajesh Sharma',
                      validator: (val) {
                        if (val == null || val.trim().length < 2) return 'Name must be at least 2 characters';
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                    CustomTextField(
                      controller: relCtrl,
                      label: 'Relationship',
                      hint: 'e.g., Spouse, Father, Daughter',
                      validator: (val) {
                        if (val == null || val.trim().length < 2) return 'Relationship is required';
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                    CustomTextField(
                      controller: mobileCtrl,
                      label: 'Mobile Number',
                      prefixText: '+91 ',
                      keyboardType: TextInputType.phone,
                      inputFormatters: [
                        FilteringTextInputFormatter.digitsOnly,
                        LengthLimitingTextInputFormatter(10),
                      ],
                      validator: Validators.validateIndianMobile,
                    ),
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        const Text(
                          'Priority Level: ',
                          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(width: 8),
                        DropdownButton<int>(
                          value: priority,
                          items: [1, 2, 3, 4, 5].map((p) {
                            return DropdownMenuItem(value: p, child: Text('Priority $p ${p == 1 ? "(Primary)" : ""}'));
                          }).toList(),
                          onChanged: (p) {
                            if (p != null) setModalState(() => priority = p);
                          },
                        ),
                      ],
                    ),
                    const SizedBox(height: 24),
                    PrimaryButton(
                      label: 'Add Contact',
                      onPressed: () {
                        if (!formKey.currentState!.validate()) return;
                        final newContact = EmergencyContact(
                          name: nameCtrl.text.trim(),
                          relationship: relCtrl.text.trim(),
                          mobile: mobileCtrl.text.trim(),
                          priority: priority,
                          isActive: true,
                        );
                        setState(() {
                          _contacts.add(newContact);
                        });
                        Navigator.of(context).pop();
                        _persistContacts();
                      },
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _persistContacts() async {
    setState(() => _isSaving = true);
    final payload = {
      'emergencyContacts': _contacts.map((c) => c.toJson()).toList(),
    };

    final success = await ref.read(profileNotifierProvider.notifier).updateProfile(payload);

    if (mounted) {
      setState(() => _isSaving = false);
      if (success) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Emergency contacts updated'),
            backgroundColor: AppColors.primary,
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Failed to update emergency contacts'),
            backgroundColor: AppColors.error,
          ),
        );
      }
    }
  }

  void _removeContact(int index) {
    setState(() {
      _contacts.removeAt(index);
    });
    _persistContacts();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: Text(AppStrings.emergencyContacts),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.onBackground,
        elevation: 0,
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _showAddContactDialog,
        backgroundColor: AppColors.primary,
        icon: const Icon(Icons.add, color: Colors.white),
        label: Text(AppStrings.addContact, style: const TextStyle(color: Colors.white)),
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Info Card
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFF3E0),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: const Color(0xFFFFB74D)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.warning_amber_rounded, color: Color(0xFFE65100), size: 22),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        'Emergency contacts will be notified during critical clinical events and SOS escalation. Configure at least one primary contact.',
                        style: TextStyle(
                          fontSize: 13,
                          color: Colors.brown[900],
                          height: 1.4,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              if (_isSaving) const LinearProgressIndicator(color: AppColors.primary),

              Expanded(
                child: _contacts.isEmpty
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.contact_phone_outlined, size: 56, color: AppColors.onSurfaceVariant.withOpacity(0.4)),
                            const SizedBox(height: 16),
                            const Text(
                              'No Emergency Contacts Yet',
                              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              'Tap the button below to add your primary emergency contact.',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
                            ),
                          ],
                        ),
                      )
                    : ListView.separated(
                        itemCount: _contacts.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 12),
                        itemBuilder: (context, index) {
                          final c = _contacts[index];
                          return Container(
                            padding: const EdgeInsets.all(16),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(AppRadius.md),
                              border: Border.all(color: AppColors.outlineVariant),
                            ),
                            child: Row(
                              children: [
                                CircleAvatar(
                                  backgroundColor: AppColors.primaryContainer,
                                  child: Text(
                                    'P${c.priority}',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                      color: AppColors.primary,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 14),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        c.name,
                                        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '${c.relationship} • +91 ${c.mobile}',
                                        style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
                                      ),
                                    ],
                                  ),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.delete_outline, color: AppColors.error),
                                  tooltip: 'Remove',
                                  onPressed: () => _removeContact(index),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
