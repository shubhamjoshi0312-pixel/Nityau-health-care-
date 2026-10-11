enum HomeCareServiceType {
  staffNurse(
    'STAFF_NURSE',
    'Staff Nurse',
    'Professional bedside nursing, medication administration, vitals monitoring & aseptic wound dressing.',
  ),
  gdaCaregiver(
    'GDA_CAREGIVER',
    'GDA / Caregiver',
    'General Duty Assistant for patient hygiene, mobility support, feeding & daily living assistance.',
  ),
  criticalCareNurse(
    'CRITICAL_CARE_NURSE',
    'Critical Care Nurse',
    'ICU/CCU trained specialist for tracheostomy, invasive lines, ventilator monitoring & high-dependency care.',
  );

  final String value;
  final String label;
  final String description;

  const HomeCareServiceType(this.value, this.label, this.description);

  static HomeCareServiceType fromString(String? val) {
    if (val == null) return HomeCareServiceType.staffNurse;
    final normalized = val.toUpperCase().trim();
    for (final s in HomeCareServiceType.values) {
      if (s.value == normalized) return s;
    }
    return HomeCareServiceType.staffNurse;
  }
}
