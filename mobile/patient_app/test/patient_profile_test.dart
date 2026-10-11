import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_patient_app/core/network/api_response.dart';
import 'package:nityaayu_patient_app/features/profile/data/profile_api_client.dart';
import 'package:nityaayu_patient_app/features/profile/data/profile_repository.dart';
import 'package:nityaayu_patient_app/features/profile/domain/patient_profile.dart';

class FakeProfileApiClient implements ProfileApiClient {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  final Map<String, dynamic> sampleBackendData = {
    'id': 'pat-uuid-999',
    'patientId': 'NA-P-7K9M2W4X',
    'userId': 'usr-uuid-111',
    'mobile': '9876543210',
    'firstName': 'Aarav',
    'middleName': 'K',
    'lastName': 'Sharma',
    'fullName': 'Aarav K Sharma',
    'dateOfBirth': '1990-05-15',
    'gender': 'MALE',
    'bloodGroup': 'B_POSITIVE',
    'bloodGroupDisplay': 'B+',
    'profilePhotoUrl': null,
    'address': {
      'line1': 'Flat 402, Green Enclave',
      'line2': 'Sector 62',
      'city': 'Noida',
      'state': 'Uttar Pradesh',
      'pincode': '201301',
    },
    'emergencyContacts': [
      {
        'name': 'Sunita Sharma',
        'relationship': 'Spouse',
        'mobile': '9876543211',
        'priority': 1,
        'isActive': true,
      }
    ],
    'allergies': [
      {
        'allergen': 'Penicillin',
        'reaction': 'Severe skin hives and respiratory tightness',
        'severity': 'SEVERE',
        'notes': 'Recorded during 2021 hospital admission',
      }
    ],
    'importantMedicalInfo': {
      'conditions': ['Type 2 Diabetes', 'Hypertension'],
      'surgeries': ['Appendectomy (2015)'],
      'implants': [],
      'alerts': ['Allergic to Penicillin'],
      'classification': 'PATIENT_REPORTED',
    },
    'preferredLanguage': 'en',
    'profileCompletionPercentage': 100,
    'abhaLinked': false,
  };

  @override
  Future<ApiResponse<Map<String, dynamic>>> getProfile() async {
    return ApiResponse(
      success: true,
      data: sampleBackendData,
    );
  }

  @override
  Future<ApiResponse<Map<String, dynamic>>> updateProfile(Map<String, dynamic> data) async {
    final updated = Map<String, dynamic>.from(sampleBackendData);
    if (data.containsKey('firstName')) updated['firstName'] = data['firstName'];
    if (data.containsKey('lastName')) updated['lastName'] = data['lastName'];
    if (data.containsKey('preferredLanguage')) updated['preferredLanguage'] = data['preferredLanguage'];
    return ApiResponse(
      success: true,
      data: updated,
    );
  }

  @override
  Future<ApiResponse<Map<String, dynamic>>> getCompletion() async {
    return const ApiResponse(
      success: true,
      data: {
        'percentage': 100,
        'isComplete': true,
        'completedFields': ['firstName', 'lastName'],
        'missingFields': [],
        'totalFieldsCount': 9,
      },
    );
  }
}

void main() {
  group('Patient Profile Domain & Repository Tests', () {
    late FakeProfileApiClient fakeApiClient;
    late ProfileRepository repository;

    setUp(() {
      fakeApiClient = FakeProfileApiClient();
      repository = ProfileRepository(fakeApiClient);
    });

    test('PatientProfile.fromJson correctly parses nested address, contacts, and allergies', () {
      final profile = PatientProfile.fromJson(fakeApiClient.sampleBackendData);

      expect(profile.id, 'pat-uuid-999');
      expect(profile.patientId, 'NA-P-7K9M2W4X');
      expect(profile.fullName, 'Aarav K Sharma');
      expect(profile.gender, Gender.male);
      expect(profile.bloodGroup, BloodGroup.bPositive);
      expect(profile.bloodGroupDisplay, 'B+');
      expect(profile.city, 'Noida');
      expect(profile.pincode, '201301');
      expect(profile.emergencyContacts.length, 1);
      expect(profile.emergencyContacts.first.name, 'Sunita Sharma');
      expect(profile.emergencyContacts.first.mobile, '9876543211');
      expect(profile.allergies.length, 1);
      expect(profile.allergies.first.allergen, 'Penicillin');
      expect(profile.allergies.first.severity, 'SEVERE');
      expect(profile.importantMedicalInfo.conditions, contains('Type 2 Diabetes'));
      expect(profile.profileCompletionPercentage, 100);
    });

    test('ProfileRepository.getProfile returns parsed PatientProfile', async () {
      final profile = await repository.getProfile();

      expect(profile.patientId, 'NA-P-7K9M2W4X');
      expect(profile.mobile, '9876543210');
      expect(profile.bloodGroupDisplay, 'B+');
    });

    test('ProfileRepository.updateProfile sends payload and returns updated profile', async () async {
      final updated = await repository.updateProfile({'firstName': 'Vikram'});

      expect(updated.firstName, 'Vikram');
    });

    test('Gender and BloodGroup parsing handles unexpected/null values safely', () {
      expect(Gender.fromString(null), Gender.notSpecified);
      expect(Gender.fromString('INVALID_GENDER'), Gender.notSpecified);
      expect(Gender.fromString('FEMALE'), Gender.female);

      expect(BloodGroup.fromString(null), BloodGroup.notSpecified);
      expect(BloodGroup.fromString('O+'), BloodGroup.oPositive);
      expect(BloodGroup.fromString('O_POSITIVE'), BloodGroup.oPositive);
      expect(BloodGroup.fromString('INVALID_BG'), BloodGroup.notSpecified);
    });
  });
}
