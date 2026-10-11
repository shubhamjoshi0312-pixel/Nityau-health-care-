import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../domain/patient_shift_summary.dart';
import 'patient_summary_api_client.dart';

abstract class IPatientSummaryRepository {
  Future<PatientShiftSummary?> getSummary(String bookingIdOrRef);
}

class PatientSummaryRepository implements IPatientSummaryRepository {
  final PatientSummaryApiClient _apiClient;

  PatientSummaryRepository(this._apiClient);

  @override
  Future<PatientShiftSummary?> getSummary(String bookingIdOrRef) async {
    try {
      final response = await _apiClient.getSummary(bookingIdOrRef);
      if (response.success && response.data != null) {
        return PatientShiftSummary.fromJson(response.data!);
      }
      return null;
    } on ApiException catch (e) {
      if (e.statusCode == 404) {
        // 404 indicates shift summary has not yet been submitted by visiting staff, or booking not found
        return null;
      }
      if (e.statusCode == 401) {
        throw ServerFailure('Session समाप्त हो गया है। कृपया दोबारा लॉगिन करें।', e.code);
      }
      if (e.statusCode == 403) {
        throw ServerFailure('आपको इस बुकिंग का सारांश देखने की अनुमति नहीं है।', e.code);
      }
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }
}

final patientSummaryApiClientProvider = Provider<PatientSummaryApiClient>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return PatientSummaryApiClient(apiClient);
});

final patientSummaryRepositoryProvider = Provider<IPatientSummaryRepository>((ref) {
  final apiClient = ref.watch(patientSummaryApiClientProvider);
  return PatientSummaryRepository(apiClient);
});
