import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../domain/patient_profile.dart';
import 'profile_api_client.dart';

abstract class IProfileRepository {
  Future<PatientProfile> getProfile();
  Future<PatientProfile> updateProfile(Map<String, dynamic> data);
}

class ProfileRepository implements IProfileRepository {
  final ProfileApiClient _apiClient;

  ProfileRepository(this._apiClient);

  @override
  Future<PatientProfile> getProfile() async {
    try {
      final response = await _apiClient.getProfile();
      if (response.success && response.data != null) {
        return PatientProfile.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to retrieve profile');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<PatientProfile> updateProfile(Map<String, dynamic> data) async {
    try {
      final response = await _apiClient.updateProfile(data);
      if (response.success && response.data != null) {
        return PatientProfile.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to update profile');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }
}
