/// Authorized Patient Mobile Application Roles.
/// Only PATIENT is permitted to access the Patient mobile application.
enum UserRole {
  patient('PATIENT'),
  unauthorized('UNAUTHORIZED');

  final String value;
  const UserRole(this.value);

  static UserRole fromString(String? roleString) {
    if (roleString == null) return UserRole.unauthorized;
    final normalized = roleString.toUpperCase().trim();
    if (normalized == 'PATIENT') return UserRole.patient;
    return UserRole.unauthorized;
  }

  bool get isPatient => this == UserRole.patient;
}
