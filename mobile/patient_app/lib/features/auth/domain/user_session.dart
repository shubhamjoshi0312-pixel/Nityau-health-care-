import 'user_role.dart';

class UserSession {
  final String userId;
  final String mobile;
  final UserRole role;
  final bool isNewUser;

  const UserSession({
    required this.userId,
    required this.mobile,
    required this.role,
    this.isNewUser = false,
  });

  factory UserSession.fromJson(Map<String, dynamic> json) {
    return UserSession(
      userId: json['id'] as String? ?? '',
      mobile: json['mobile'] as String? ?? '',
      role: UserRole.fromString(json['role'] as String?),
      isNewUser: json['isNewUser'] as bool? ?? false,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': userId,
      'mobile': mobile,
      'role': role.value,
      'isNewUser': isNewUser,
    };
  }
}
