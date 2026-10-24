package com.example.data.remote

import org.json.JSONArray
import org.json.JSONObject

/**
 * Typed Android repository for NityaAyu patient profile and consent endpoints (`/api/v1/patient/...`).
 *
 * Security & Honesty Invariants:
 * 1. Never claims a profile or consent update succeeded on the server unless the backend returns
 *    a verified 200 response with the updated server record.
 * 2. Preserves the server-enforced `classification` (`PATIENT_REPORTED` vs `CLINICIAN_VERIFIED`)
 *    and never sends protected immutable fields (`userId`, `role`, `profileCompletionPercentage`).
 */
class BackendPatientRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  companion object {
    fun parseProfileJson(json: JSONObject): RemotePatientProfileDto {
      val addrObj = json.optJSONObject("address")
      val address = RemotePatientAddressDto(
        line1 = addrObj?.optString("line1")?.takeIf { it.isNotBlank() && it != "null" },
        line2 = addrObj?.optString("line2")?.takeIf { it.isNotBlank() && it != "null" },
        city = addrObj?.optString("city")?.takeIf { it.isNotBlank() && it != "null" },
        state = addrObj?.optString("state")?.takeIf { it.isNotBlank() && it != "null" },
        pincode = addrObj?.optString("pincode")?.takeIf { it.isNotBlank() && it != "null" }
      )

      val contactsList = mutableListOf<RemoteEmergencyContactDto>()
      val contactsArr = json.optJSONArray("emergencyContacts")
      if (contactsArr != null) {
        for (i in 0 until contactsArr.length()) {
          val c = contactsArr.optJSONObject(i) ?: continue
          contactsList.add(
            RemoteEmergencyContactDto(
              name = c.optString("name", ""),
              relationship = c.optString("relationship", "Family"),
              mobile = c.optString("mobile", ""),
              priority = c.optInt("priority", i + 1),
              isActive = c.optBoolean("isActive", true)
            )
          )
        }
      }

      val allergiesList = mutableListOf<RemoteAllergyDto>()
      val allergiesArr = json.optJSONArray("allergies")
      if (allergiesArr != null) {
        for (i in 0 until allergiesArr.length()) {
          val a = allergiesArr.optJSONObject(i) ?: continue
          allergiesList.add(
            RemoteAllergyDto(
              allergen = a.optString("allergen", ""),
              severity = a.optString("severity", "MILD"),
              reaction = a.optString("reaction").takeIf { it.isNotBlank() && it != "null" },
              notes = a.optString("notes").takeIf { it.isNotBlank() && it != "null" }
            )
          )
        }
      }

      val medObj = json.optJSONObject("importantMedicalInfo")
      val medicalInfo = RemoteImportantMedicalInfoDto(
        conditions = parseStringArray(medObj?.optJSONArray("conditions")),
        surgeries = parseStringArray(medObj?.optJSONArray("surgeries")),
        implants = parseStringArray(medObj?.optJSONArray("implants")),
        alerts = parseStringArray(medObj?.optJSONArray("alerts")),
        classification = medObj?.optString("classification", "PATIENT_REPORTED") ?: "PATIENT_REPORTED"
      )

      return RemotePatientProfileDto(
        id = json.getString("id"),
        patientId = json.getString("patientId"),
        userId = json.getString("userId"),
        mobile = json.optString("mobile", ""),
        firstName = json.optString("firstName").takeIf { it.isNotBlank() && it != "null" },
        middleName = json.optString("middleName").takeIf { it.isNotBlank() && it != "null" },
        lastName = json.optString("lastName").takeIf { it.isNotBlank() && it != "null" },
        fullName = json.optString("fullName", ""),
        dateOfBirth = json.optString("dateOfBirth").takeIf { it.isNotBlank() && it != "null" },
        gender = json.optString("gender", "NOT_SPECIFIED"),
        bloodGroup = json.optString("bloodGroup", "NOT_SPECIFIED"),
        bloodGroupDisplay = json.optString("bloodGroupDisplay", "Not Specified"),
        profilePhotoUrl = json.optString("profilePhotoUrl").takeIf { it.isNotBlank() && it != "null" },
        address = address,
        emergencyContacts = contactsList,
        allergies = allergiesList,
        importantMedicalInfo = medicalInfo,
        preferredLanguage = json.optString("preferredLanguage", "hi"),
        profileCompletionPercentage = json.optInt("profileCompletionPercentage", 0),
        abhaLinked = json.optBoolean("abhaLinked", false),
        createdAt = json.optString("createdAt", ""),
        updatedAt = json.optString("updatedAt", "")
      )
    }

    fun parseCompletionJson(json: JSONObject): RemoteProfileCompletionDto {
      return RemoteProfileCompletionDto(
        percentage = json.optInt("percentage", 0),
        isComplete = json.optBoolean("isComplete", false),
        completedFields = parseStringArray(json.optJSONArray("completedFields")),
        missingFields = parseStringArray(json.optJSONArray("missingFields")),
        totalFieldsCount = json.optInt("totalFieldsCount", 8)
      )
    }

    fun parseConsentJson(json: JSONObject): RemotePatientConsentDto {
      return RemotePatientConsentDto(
        id = json.getString("id"),
        patientId = json.getString("patientId"),
        purpose = json.getString("purpose"),
        isGranted = json.getBoolean("isGranted"),
        consentVersion = json.optString("consentVersion", "1.0"),
        grantedAt = json.optString("grantedAt").takeIf { it.isNotBlank() && it != "null" },
        revokedAt = json.optString("revokedAt").takeIf { it.isNotBlank() && it != "null" },
        updatedAt = json.optString("updatedAt", "")
      )
    }

    private fun parseStringArray(arr: JSONArray?): List<String> {
      if (arr == null) return emptyList()
      val result = mutableListOf<String>()
      for (i in 0 until arr.length()) {
        val item = arr.optString(i)
        if (item.isNotBlank()) result.add(item)
      }
      return result
    }
  }

  suspend fun getProfile(): BackendApiResult<RemotePatientProfileDto> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/profile",
      requiresAuth = true,
      responseParser = ::parseProfileJson
    )
  }

  suspend fun updateProfile(request: UpdatePatientProfileRequest): BackendApiResult<RemotePatientProfileDto> {
    val body = JSONObject().apply {
      request.firstName?.let { put("firstName", it) }
      request.middleName?.let { put("middleName", it) }
      request.lastName?.let { put("lastName", it) }
      request.dateOfBirth?.let { put("dateOfBirth", it) }
      request.gender?.let { put("gender", it) }
      request.bloodGroup?.takeIf { it.isNotBlank() }?.let { put("bloodGroup", it) }
      request.addressLine1?.let { put("addressLine1", it) }
      request.addressLine2?.let { put("addressLine2", it) }
      request.city?.takeIf { it.isNotBlank() }?.let { put("city", it) }
      request.state?.takeIf { it.isNotBlank() }?.let { put("state", it) }
      request.pincode?.takeIf { it.isNotBlank() }?.let { put("pincode", it) }
      request.preferredLanguage?.takeIf { it.isNotBlank() }?.let { put("preferredLanguage", it) }

      request.emergencyContacts?.let { contacts ->
        val arr = JSONArray()
        contacts.forEach { c ->
          arr.put(
            JSONObject().apply {
              put("name", c.name)
              put("relationship", c.relationship)
              put("mobile", c.mobile)
              put("priority", c.priority)
              put("isActive", c.isActive)
            }
          )
        }
        put("emergencyContacts", arr)
      }

      request.allergies?.let { allergies ->
        val arr = JSONArray()
        allergies.forEach { a ->
          arr.put(
            JSONObject().apply {
              put("allergen", a.allergen)
              put("severity", a.severity)
              a.reaction?.let { put("reaction", it) }
              a.notes?.let { put("notes", it) }
            }
          )
        }
        put("allergies", arr)
      }
    }

    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/patient/profile",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseProfileJson
    )
  }

  suspend fun getProfileCompletion(): BackendApiResult<RemoteProfileCompletionDto> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/profile/completion",
      requiresAuth = true,
      responseParser = ::parseCompletionJson
    )
  }

  suspend fun listConsents(): BackendApiResult<List<RemotePatientConsentDto>> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/consents",
      requiresAuth = true,
      responseParser = { json ->
        val arr = json.optJSONArray("items") ?: JSONArray()
        val list = mutableListOf<RemotePatientConsentDto>()
        for (i in 0 until arr.length()) {
          val obj = arr.optJSONObject(i) ?: continue
          list.add(parseConsentJson(obj))
        }
        list
      }
    )
  }

  suspend fun upsertConsent(request: UpdatePatientConsentRequest): BackendApiResult<RemotePatientConsentDto> {
    val body = JSONObject().apply {
      put("purpose", request.purpose)
      put("isGranted", request.isGranted)
      request.consentVersion?.let { put("consentVersion", it) }
    }

    return backendClient.executeJsonRequest(
      method = "PUT",
      path = "/api/v1/patient/consents",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseConsentJson
    )
  }
}
