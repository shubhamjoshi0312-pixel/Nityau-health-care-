enum StaffShift {
  morning('MORNING', 'Morning (सुबह)', '08:00 AM – 02:00 PM', 6),
  evening('EVENING', 'Evening (दोपहर/शाम)', '02:00 PM – 08:00 PM', 6),
  night('NIGHT', 'Night (रात)', '08:00 PM – 08:00 AM (Next Day)', 12);

  final String wireValue;
  final String label;
  final String timingDisplay;
  final int durationHours;

  const StaffShift(this.wireValue, this.label, this.timingDisplay, this.durationHours);

  static StaffShift fromString(String value) {
    for (final s in StaffShift.values) {
      if (s.wireValue == value.toUpperCase().trim()) {
        return s;
      }
    }
    return StaffShift.morning;
  }
}
