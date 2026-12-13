package com.example.data.remote

/**
 * Typed request and response DTOs for NityaAyu staff home-care operations
 * (`/api/v1/staff/home-care/...`).
 */
data class CreateStaffAvailabilityRequest(
  val serviceDate: String,
  val servicePincode: String,
  val shiftType: String,
  val serviceType: String
)

data class RemoteStaffAvailabilityDto(
  val id: String,
  val userId: String,
  val professionalId: String,
  val serviceType: String,
  val serviceTypeLabel: String,
  val shiftType: String,
  val shiftTypeLabel: String,
  val serviceDate: String,
  val servicePincode: String? = null,
  val startDateTime: String,
  val endDateTime: String,
  val shiftDisplay: RemoteShiftDisplayDto,
  val status: String,
  val statusLabel: String,
  val cancellationReason: String? = null,
  val cancelledAt: String? = null,
  val isCancellable: Boolean,
  val createdAt: String,
  val updatedAt: String
)

data class CreateStaffAssignmentRequest(
  val bookingId: String,
  val staffUserId: String,
  val availabilityId: String
)

data class RemoteStaffAssignmentDto(
  val id: String,
  val bookingId: String,
  val staffUserId: String,
  val availabilityId: String,
  val status: String,
  val rejectionReason: String? = null,
  val acceptedAt: String? = null,
  val rejectedAt: String? = null,
  val createdAt: String,
  val updatedAt: String
)

data class RemoteMatchingCandidatesDto(
  val bookingId: String,
  val candidates: List<RemoteStaffAvailabilityDto>
)

data class RemoteShiftOtpDispatchDto(
  val assignmentId: String,
  val otpSent: Boolean,
  val otpProviderStatus: String,
  val testOtp: String? = null
)

data class RemoteShiftAttendanceDto(
  val id: String,
  val assignmentId: String,
  val status: String,
  val startedAt: String? = null,
  val completedAt: String? = null
)

data class CreateRemoteCareTaskRequest(
  val title: String,
  val category: String,
  val description: String? = null
)

data class UpdateRemoteCareTaskStatusRequest(
  val status: String,
  val completionNotes: String? = null,
  val skippedReason: String? = null
)

data class RemoteCareTaskDto(
  val id: String,
  val assignmentId: String,
  val title: String,
  val category: String,
  val description: String? = null,
  val status: String,
  val completionNotes: String? = null,
  val skippedReason: String? = null,
  val completedByUserId: String? = null,
  val startedAt: String? = null,
  val completedAt: String? = null,
  val createdAt: String,
  val updatedAt: String
)

data class CreateShiftHandoverRequest(
  val outgoingShift: String,
  val incomingShift: String,
  val handoverNotes: String
)

data class RemoteShiftHandoverDto(
  val id: String,
  val assignmentId: String,
  val outgoingShift: String,
  val incomingShift: String,
  val handoverNotes: String,
  val recordedByUserId: String,
  val attendanceStatus: String,
  val recordedAt: String
)
