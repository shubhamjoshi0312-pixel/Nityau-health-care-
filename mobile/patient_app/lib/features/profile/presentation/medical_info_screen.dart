import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/app_strings.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/widgets/custom_text_field.dart';
import '../../../core/widgets/primary_button.dart';
import '../domain/patient_profile.dart';
import 'profile_notifier.dart';

class MedicalInfoScreen extends ConsumerStatefulWidget {
  final PatientProfile profile;

  const MedicalInfoScreen({super.key, required this.profile});

  @override
  ConsumerState<MedicalInfoScreen> createState() => _MedicalInfoScreenState();
}

class _MedicalInfoScreenState extends ConsumerState<MedicalInfoScreen> {
  late List<AllergyRecord> _allergies;
  late List<String> _conditions;
  late List<String> _surgeries;
  late List<String> _implants;
  late List<String> _alerts;

  bool _isSaving = false;

  @override
  void initState() {
    super.initState();
    _allergies = List.from(widget.profile.allergies);
    _conditions = List.from(widget.profile.importantMedicalInfo.conditions);
    _surgeries = List.from(widget.profile.importantMedicalInfo.surgeries);
    _implants = List.from(widget.profile.importantMedicalInfo.implants);
    _alerts = List.from(widget.profile.importantMedicalInfo.alerts);
  }

  void _showAddAllergyDialog() {
    final allergenCtrl = TextEditingController();
    final reactionCtrl = TextEditingController();
    final notesCtrl = TextEditingController();
    String severity = 'UNKNOWN';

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
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Add Allergy Alert',
                        style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                      ),
                      IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.of(context).pop()),
                    ],
                  ),
                  const SizedBox(height: 16),
                  CustomTextField(
                    controller: allergenCtrl,
                    label: 'Allergen Name',
                    hint: 'e.g., Penicillin, Peanuts, Latex',
                  ),
                  const SizedBox(height: 12),
                  CustomTextField(
                    controller: reactionCtrl,
                    label: 'Known Reaction',
                    hint: 'e.g., Rash, Anaphylaxis, Swelling',
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Text('Severity: ', style: TextStyle(fontWeight: FontWeight.w600)),
                      const SizedBox(width: 8),
                      DropdownButton<String>(
                        value: severity,
                        items: ['UNKNOWN', 'MILD', 'MODERATE', 'SEVERE'].map((s) {
                          return DropdownMenuItem(value: s, child: Text(s));
                        }).toList(),
                        onChanged: (val) {
                          if (val != null) setModalState(() => severity = val);
                        },
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  CustomTextField(
                    controller: notesCtrl,
                    label: 'Notes (Optional)',
                  ),
                  const SizedBox(height: 24),
                  PrimaryButton(
                    label: 'Save Allergy',
                    onPressed: () {
                      if (allergenCtrl.text.trim().isEmpty) return;
                      setState(() {
                        _allergies.add(
                          AllergyRecord(
                            allergen: allergenCtrl.text.trim(),
                            reaction: reactionCtrl.text.trim().isEmpty ? null : reactionCtrl.text.trim(),
                            severity: severity,
                            notes: notesCtrl.text.trim().isEmpty ? null : notesCtrl.text.trim(),
                          ),
                        );
                      });
                      Navigator.of(context).pop();
                      _persistData();
                    },
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  void _showAddItemDialog({
    required String title,
    required String hint,
    required Function(String) onAdd,
  }) {
    final ctrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: TextField(
          controller: ctrl,
          decoration: InputDecoration(hintText: hint),
          autofocus: true,
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text(AppStrings.cancel)),
          ElevatedButton(
            onPressed: () {
              if (ctrl.text.trim().isNotEmpty) {
                onAdd(ctrl.text.trim());
                Navigator.of(ctx).pop();
                _persistData();
              }
            },
            child: const Text('Add'),
          ),
        ],
      ),
    );
  }

  Future<void> _persistData() async {
    setState(() => _isSaving = true);
    final payload = {
      'allergies': _allergies.map((a) => a.toJson()).toList(),
      'importantMedicalInfo': {
        'conditions': _conditions,
        'surgeries': _surgeries,
        'implants': _implants,
        'alerts': _alerts,
      },
    };

    final success = await ref.read(profileNotifierProvider.notifier).updateProfile(payload);

    if (mounted) {
      setState(() => _isSaving = false);
      if (success) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Medical information updated'),
            backgroundColor: AppColors.primary,
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Failed to update medical details'),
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
        title: Text(AppStrings.allergiesAndMedical),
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
              // Mandatory Clinical Classification Banner
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: const Color(0xFFE8F5E9),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: const Color(0xFFA5D6A7)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.verified_user_outlined, color: Color(0xFF2E7D32), size: 22),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'PATIENT-REPORTED HEALTH INFORMATION',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF2E7D32),
                              letterSpacing: 0.8,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'This section records self-reported allergies and health background to alert visiting caregivers and staff. It does not replace formal clinical diagnosis.',
                            style: TextStyle(
                              fontSize: 12,
                              color: Colors.green[900],
                              height: 1.4,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              if (_isSaving) const LinearProgressIndicator(color: AppColors.primary),
              const SizedBox(height: 12),

              // Allergies Section
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Allergies & Sensitivities',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                  ),
                  TextButton.icon(
                    icon: const Icon(Icons.add, size: 18),
                    label: const Text('Add Allergy'),
                    onPressed: _showAddAllergyDialog,
                  ),
                ],
              ),
              const SizedBox(height: 8),

              if (_allergies.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: AppColors.outlineVariant),
                  ),
                  child: const Center(
                    child: Text(
                      'No allergies recorded. If you have known drug or food allergies, please record them here.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
                    ),
                  ),
                )
              else
                ListView.separated(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  itemCount: _allergies.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 8),
                  itemBuilder: (context, idx) {
                    final a = _allergies[idx];
                    final isSevere = a.severity == 'SEVERE';
                    return Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        border: Border.all(
                          color: isSevere ? AppColors.error.withOpacity(0.5) : AppColors.outlineVariant,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.warning_amber_rounded,
                            color: isSevere ? AppColors.error : AppColors.primary,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Text(
                                      a.allergen,
                                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
                                    ),
                                    const SizedBox(width: 8),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                      decoration: BoxDecoration(
                                        color: isSevere ? const Color(0xFFFFEBEE) : AppColors.primaryContainer,
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: Text(
                                        a.severity,
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.bold,
                                          color: isSevere ? AppColors.error : AppColors.primary,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                if (a.reaction != null) ...[
                                  const SizedBox(height: 2),
                                  Text(
                                    'Reaction: ${a.reaction}',
                                    style: const TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
                                  ),
                                ],
                              ],
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.delete_outline, color: AppColors.error, size: 20),
                            onPressed: () {
                              setState(() => _allergies.removeAt(idx));
                              _persistData();
                            },
                          ),
                        ],
                      ),
                    );
                  },
                ),

              const SizedBox(height: 24),

              // Chronic Conditions Section
              _buildTagSection(
                title: 'Chronic Medical Conditions',
                items: _conditions,
                hint: 'e.g., Hypertension, Type 2 Diabetes, Asthma',
                onAdd: (item) => setState(() => _conditions.add(item)),
                onRemove: (idx) => setState(() => _conditions.removeAt(idx)),
              ),
              const SizedBox(height: 20),

              // Past Surgeries Section
              _buildTagSection(
                title: 'Past Surgeries & Procedures',
                items: _surgeries,
                hint: 'e.g., Appendectomy (2018), Knee Replacement (2022)',
                onAdd: (item) => setState(() => _surgeries.add(item)),
                onRemove: (idx) => setState(() => _surgeries.removeAt(idx)),
              ),
              const SizedBox(height: 20),

              // Implants Section
              _buildTagSection(
                title: 'Implants & Medical Devices',
                items: _implants,
                hint: 'e.g., Pacemaker, Stent, Cochlear Implant',
                onAdd: (item) => setState(() => _implants.add(item)),
                onRemove: (idx) => setState(() => _implants.removeAt(idx)),
              ),
              const SizedBox(height: 32),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTagSection({
    required String title,
    required List<String> items,
    required String hint,
    required Function(String) onAdd,
    required Function(int) onRemove,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              title,
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.onBackground),
            ),
            TextButton.icon(
              icon: const Icon(Icons.add, size: 16),
              label: const Text('Add'),
              onPressed: () => _showAddItemDialog(
                title: 'Add to $title',
                hint: hint,
                onAdd: onAdd,
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        if (items.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(AppRadius.md),
              border: Border.all(color: AppColors.outlineVariant),
            ),
            child: const Text(
              'None recorded',
              style: TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant),
            ),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: List.generate(items.length, (idx) {
              return Chip(
                backgroundColor: AppColors.primaryContainer,
                label: Text(
                  items[idx],
                  style: const TextStyle(fontSize: 13, color: AppColors.onPrimaryContainer),
                ),
                deleteIcon: const Icon(Icons.close, size: 16, color: AppColors.primary),
                onDeleted: () {
                  onRemove(idx);
                  _persistData();
                },
              );
            }),
          ),
      ],
    );
  }
}
