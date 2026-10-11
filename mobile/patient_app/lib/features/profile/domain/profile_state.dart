import 'patient_profile.dart';

sealed class ProfileState {
  const ProfileState();
}

class ProfileInitial extends ProfileState {
  const ProfileInitial();
}

class ProfileLoading extends ProfileState {
  final String? message;
  const ProfileLoading([this.message]);
}

class ProfileLoaded extends ProfileState {
  final PatientProfile profile;
  const ProfileLoaded(this.profile);
}

class ProfileUpdating extends ProfileState {
  final PatientProfile currentProfile;
  const ProfileUpdating(this.currentProfile);
}

class ProfileError extends ProfileState {
  final String message;
  final PatientProfile? previousProfile;
  const ProfileError(this.message, [this.previousProfile]);
}
