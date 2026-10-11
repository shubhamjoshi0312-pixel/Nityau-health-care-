enum HomeCareShift {
  morning(
    'MORNING',
    'Morning Shift',
    '08:00 AM - 02:00 PM',
    6,
    'Daytime routine care, bath, medication & rehabilitation support',
  ),
  evening(
    'EVENING',
    'Evening Shift',
    '02:00 PM - 08:00 PM',
    6,
    'Afternoon & evening monitoring, exercises, wound care & dinner support',
  ),
  night(
    'NIGHT',
    'Night Shift',
    '08:00 PM - 08:00 AM (Next Day)',
    12,
    'Overnight continuous observation, turn schedule, emergency vigilance & morning handover',
  );

  final String value;
  final String label;
  final String timeRange;
  final int durationHours;
  final String description;

  const HomeCareShift(this.value, this.label, this.timeRange, this.durationHours, this.description);

  static HomeCareShift fromString(String? val) {
    if (val == null) return HomeCareShift.morning;
    final normalized = val.toUpperCase().trim();
    for (final s in HomeCareShift.values) {
      if (s.value == normalized) return s;
    }
    return HomeCareShift.morning;
  }
}
