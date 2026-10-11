enum Gender {
  male('MALE', 'Male'),
  female('FEMALE', 'Female'),
  other('OTHER', 'Other'),
  preferNotToSay('PREFER_NOT_TO_SAY', 'Prefer not to say'),
  notSpecified('NOT_SPECIFIED', 'Not Specified');

  final String value;
  final String label;
  const Gender(this.value, this.label);

  static Gender fromString(String? val) {
    if (val == null) return Gender.notSpecified;
    final normalized = val.toUpperCase().trim();
    for (final g in Gender.values) {
      if (g.value == normalized) return g;
    }
    return Gender.notSpecified;
  }
}

enum BloodGroup {
  aPositive('A_POSITIVE', 'A+'),
  aNegative('A_NEGATIVE', 'A-'),
  bPositive('B_POSITIVE', 'B+'),
  bNegative('B_NEGATIVE', 'B-'),
  abPositive('AB_POSITIVE', 'AB+'),
  abNegative('AB_NEGATIVE', 'AB-'),
  oPositive('O_POSITIVE', 'O+'),
  oNegative('O_NEGATIVE', 'O-'),
  unknown('UNKNOWN', 'Unknown'),
  notSpecified('NOT_SPECIFIED', 'Not Specified');

  final String value;
  final String display;
  const BloodGroup(this.value, this.display);

  static BloodGroup fromString(String? val) {
    if (val == null) return BloodGroup.notSpecified;
    final normalized = val.toUpperCase().trim();
    for (final bg in BloodGroup.values) {
      if (bg.value == normalized || bg.display == normalized) return bg;
    }
    return BloodGroup.notSpecified;
  }
}

class EmergencyContact {
  final String name;
  final String relationship;
  final String mobile;
  final int priority;
  final bool isActive;

  const EmergencyContact({
    required this.name,
    required this.relationship,
    required this.mobile,
    this.priority = 1,
    this.isActive = true,
  });

  factory EmergencyContact.fromJson(Map<String, dynamic> json) {
    return EmergencyContact(
      name: json['name'] as String? ?? '',
      relationship: json['relationship'] as String? ?? '',
      mobile: json['mobile'] as String? ?? '',
      priority: json['priority'] as int? ?? 1,
      isActive: json['isActive'] as bool? ?? true,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'name': name,
      'relationship': relationship,
      'mobile': mobile,
      'priority': priority,
      'isActive': isActive,
    };
  }
}

class AllergyRecord {
  final String allergen;
  final String? reaction;
  final String severity; // UNKNOWN, MILD, MODERATE, SEVERE
  final String? notes;

  const AllergyRecord({
    required this.allergen,
    this.reaction,
    this.severity = 'UNKNOWN',
    this.notes,
  });

  factory AllergyRecord.fromJson(Map<String, dynamic> json) {
    return AllergyRecord(
      allergen: json['allergen'] as String? ?? '',
      reaction: json['reaction'] as String?,
      severity: json['severity'] as String? ?? 'UNKNOWN',
      notes: json['notes'] as String?,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'allergen': allergen,
      if (reaction != null) 'reaction': reaction,
      'severity': severity,
      if (notes != null) 'notes': notes,
    };
  }
}

class ImportantMedicalInfo {
  final List<String> conditions;
  final List<String> surgeries;
  final List<String> implants;
  final List<String> alerts;
  final String classification;

  const ImportantMedicalInfo({
    this.conditions = const [],
    this.surgeries = const [],
    this.implants = const [],
    this.alerts = const [],
    this.classification = 'PATIENT_REPORTED',
  });

  factory ImportantMedicalInfo.fromJson(Map<String, dynamic> json) {
    return ImportantMedicalInfo(
      conditions: (json['conditions'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [],
      surgeries: (json['surgeries'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [],
      implants: (json['implants'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [],
      alerts: (json['alerts'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [],
      classification: json['classification'] as String? ?? 'PATIENT_REPORTED',
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'conditions': conditions,
      'surgeries': surgeries,
      'implants': implants,
      'alerts': alerts,
      'classification': classification,
    };
  }
}

class PatientProfile {
  final String id;
  final String patientId;
  final String userId;
  final String mobile;
  final String? firstName;
  final String? middleName;
  final String? lastName;
  final String fullName;
  final String? dateOfBirth;
  final Gender gender;
  final BloodGroup bloodGroup;
  final String bloodGroupDisplay;
  final String? profilePhotoUrl;
  final String? addressLine1;
  final String? addressLine2;
  final String? city;
  final String? state;
  final String? pincode;
  final List<EmergencyContact> emergencyContacts;
  final List<AllergyRecord> allergies;
  final ImportantMedicalInfo importantMedicalInfo;
  final String preferredLanguage;
  final int profileCompletionPercentage;
  final bool abhaLinked;

  const PatientProfile({
    required this.id,
    required this.patientId,
    required this.userId,
    required this.mobile,
    this.firstName,
    this.middleName,
    this.lastName,
    required this.fullName,
    this.dateOfBirth,
    this.gender = Gender.notSpecified,
    this.bloodGroup = BloodGroup.notSpecified,
    required this.bloodGroupDisplay,
    this.profilePhotoUrl,
    this.addressLine1,
    this.addressLine2,
    this.city,
    this.state,
    this.pincode,
    this.emergencyContacts = const [],
    this.allergies = const [],
    this.importantMedicalInfo = const ImportantMedicalInfo(),
    this.preferredLanguage = 'en',
    this.profileCompletionPercentage = 0,
    this.abhaLinked = false,
  });

  factory PatientProfile.fromJson(Map<String, dynamic> json) {
    final addr = json['address'] as Map<String, dynamic>? ?? {};
    return PatientProfile(
      id: json['id'] as String? ?? '',
      patientId: json['patientId'] as String? ?? '',
      userId: json['userId'] as String? ?? '',
      mobile: json['mobile'] as String? ?? '',
      firstName: json['firstName'] as String?,
      middleName: json['middleName'] as String?,
      lastName: json['lastName'] as String?,
      fullName: json['fullName'] as String? ?? 'NityaAyu Patient',
      dateOfBirth: json['dateOfBirth'] as String?,
      gender: Gender.fromString(json['gender'] as String?),
      bloodGroup: BloodGroup.fromString(json['bloodGroup'] as String?),
      bloodGroupDisplay: json['bloodGroupDisplay'] as String? ?? 'Not Specified',
      profilePhotoUrl: json['profilePhotoUrl'] as String?,
      addressLine1: addr['line1'] as String?,
      addressLine2: addr['line2'] as String?,
      city: addr['city'] as String?,
      state: addr['state'] as String?,
      pincode: addr['pincode'] as String?,
      emergencyContacts: (json['emergencyContacts'] as List<dynamic>?)
              ?.map((e) => EmergencyContact.fromJson(e as Map<String, dynamic>))
              .toList() ??
          [],
      allergies: (json['allergies'] as List<dynamic>?)
              ?.map((e) => AllergyRecord.fromJson(e as Map<String, dynamic>))
              .toList() ??
          [],
      importantMedicalInfo: json['importantMedicalInfo'] != null
          ? ImportantMedicalInfo.fromJson(json['importantMedicalInfo'] as Map<String, dynamic>)
          : const ImportantMedicalInfo(),
      preferredLanguage: json['preferredLanguage'] as String? ?? 'en',
      profileCompletionPercentage: json['profileCompletionPercentage'] as int? ?? 0,
      abhaLinked: json['abhaLinked'] as bool? ?? false,
    );
  }
}
