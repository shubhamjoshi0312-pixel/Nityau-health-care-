import { apiRequest } from './client';

export interface LabCollectorAssignment {
  id: string;
  bookingId: string;
  status: string;
  createdAt: string;
  trackingStoppedAt: string | null;
  collectorLocationConsent?: boolean;
  staffMembershipId?: string;
  collectorName?: string;
}

export interface LabCollectionAvailability {
  partnerProfileId: string;
  status: 'ONLINE' | 'BUSY' | 'OFFLINE';
  canInstant: boolean;
  canSchedule: boolean;
  onlineStaffCount: number;
  busyStaffCount: number;
  etaMinutes: number | null;
  freeInMinutes: number | null;
  checkedAt: string;
}

export type LabSpecimenType = 'EDTA' | 'SERUM' | 'FLUORIDE' | 'URINE' | 'OTHER';
export interface LabSampleSpecimen {
  id: string;
  bookingId: string;
  barcode: string;
  specimenType: LabSpecimenType;
  status: string;
  collectedAt: string;
}

export interface LabCollectorAvailability {
  status: 'ONLINE' | 'BUSY' | 'OFFLINE';
  servicePinCodes: string[];
  serviceRadiusKm: number;
  etaMinutes: number | null;
  availableAt: string | null;
  lastHeartbeatAt: string | null;
}

export interface LabCollectorLocation {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  recordedAt: string;
}

export interface CollectorTracking {
  assignmentId: string;
  status: string;
  locationSharing: 'LIVE' | 'STALE' | 'NOT_AVAILABLE';
  collectorName?: string;
  location: LabCollectorLocation | null;
  etaMinutes?: number | null;
  patientLocationConsent?: boolean;
  specimens?: LabSampleSpecimen[];
}

export const labCollectorApi = {
  getLiveAvailability(pincode: string): Promise<LabCollectionAvailability[]> {
    return apiRequest(`/patient/lab-collection/availability?pincode=${encodeURIComponent(pincode)}`, { method: 'GET' });
  },
  scanSpecimenBarcode(assignmentId: string, barcode: string, specimenType: LabSpecimenType): Promise<LabSampleSpecimen> {
    return apiRequest(`/collector/lab-assignments/${assignmentId}/specimens/scan`, {
      method: 'POST',
      body: { barcode, specimenType },
    });
  },
  getMyAvailability(): Promise<LabCollectorAvailability> {
    return apiRequest('/collector/availability', { method: 'GET' });
  },
  updateMyAvailability(input: { status: 'ONLINE' | 'BUSY' | 'OFFLINE'; servicePinCodes: string[]; serviceRadiusKm: number; etaMinutes?: number }): Promise<LabCollectorAvailability> {
    return apiRequest('/collector/availability', { method: 'PUT', body: input });
  },
  heartbeatAvailability(): Promise<{ heartbeatAccepted: boolean; recordedAt: string }> {
    return apiRequest('/collector/availability/heartbeat', { method: 'POST' });
  },
  listMyAssignments(): Promise<LabCollectorAssignment[]> {
    return apiRequest('/collector/lab-assignments', { method: 'GET' });
  },
  respond(assignmentId: string, accept: boolean): Promise<{ assignmentId: string; status: string }> {
    return apiRequest(`/collector/lab-assignments/${encodeURIComponent(assignmentId)}/respond`, {
      method: 'POST', body: { accept },
    });
  },
  updateStatus(assignmentId: string, status: 'EN_ROUTE' | 'ARRIVED'): Promise<{ assignmentId: string; status: string; trackingStopped: boolean }> {
    return apiRequest(`/collector/lab-assignments/${encodeURIComponent(assignmentId)}/status`, {
      method: 'POST', body: { status },
    });
  },
  verifyPickupOtp(assignmentId: string, otp: string): Promise<{ assignmentId: string; status: string; trackingStopped: boolean; replayed: boolean }> {
    return apiRequest(`/collector/lab-assignments/${encodeURIComponent(assignmentId)}/pickup-verification/verify`, {
      method: 'POST', body: { otp },
    });
  },
  setCollectorLocationConsent(assignmentId: string, granted: boolean): Promise<{ assignmentId: string; locationSharing: string }> {
    return apiRequest(`/collector/lab-assignments/${encodeURIComponent(assignmentId)}/location-consent`, {
      method: 'POST', body: { granted },
    });
  },
  updateCollectorLocation(assignmentId: string, location: { latitude: number; longitude: number; accuracyM?: number; consentConfirmed: true }): Promise<{ assignmentId: string; recordedAt: string; status: string }> {
    return apiRequest(`/collector/lab-assignments/${encodeURIComponent(assignmentId)}/location`, {
      method: 'POST', body: location,
    });
  },
  getPatientPickupLocation(assignmentId: string): Promise<{ assignmentId: string; locationSharing: string; location: LabCollectorLocation | null }> {
    return apiRequest(`/collector/lab-assignments/${encodeURIComponent(assignmentId)}/patient-pickup-location`, { method: 'GET' });
  },
  registerLabCollector(staffMobile: string): Promise<{ id: string; isActive: boolean; approvedAt: string | null }> {
    return apiRequest('/partner/lab-staff', { method: 'POST', body: { staffMobile } });
  },
  listLabRoster(): Promise<Array<{ id: string; userId: string; fullName: string; isActive: boolean; approvedAt: string | null }>> {
    return apiRequest('/partner/lab-staff', { method: 'GET' });
  },
  listLabSpecimensForBooking(bookingId: string): Promise<LabSampleSpecimen[]> {
    return apiRequest(`/partner/lab-bookings/${encodeURIComponent(bookingId)}/specimens`, { method: 'GET' });
  },
  listLabAssignments(): Promise<LabCollectorAssignment[]> {
    return apiRequest('/partner/lab-collector-assignments', { method: 'GET' });
  },
  assignCollector(bookingId: string, staffMembershipId: string): Promise<LabCollectorAssignment> {
    return apiRequest(`/partner/lab-bookings/${encodeURIComponent(bookingId)}/collector-assignment`, {
      method: 'POST', body: { staffMembershipId },
    });
  },
  getPatientTracking(bookingId: string): Promise<CollectorTracking> {
    return apiRequest(`/patient/lab-bookings/${encodeURIComponent(bookingId)}/collector-tracking`, { method: 'GET' });
  },
  issuePickupOtp(bookingId: string): Promise<{ assignmentId: string; pickupOtp: string; expiresAt: string; channel: 'IN_APP' }> {
    return apiRequest(`/patient/lab-bookings/${encodeURIComponent(bookingId)}/pickup-verification/issue`, { method: 'POST' });
  },
  setPatientLocationConsent(bookingId: string, granted: boolean): Promise<{ bookingId: string; locationSharing: string }> {
    return apiRequest(`/patient/lab-bookings/${encodeURIComponent(bookingId)}/collector-location-consent`, {
      method: 'POST', body: { granted },
    });
  },
  updatePatientPickupLocation(bookingId: string, location: { latitude: number; longitude: number; accuracyM?: number; consentConfirmed: true }): Promise<{ bookingId: string; recordedAt: string; status: string }> {
    return apiRequest(`/patient/lab-bookings/${encodeURIComponent(bookingId)}/collector-pickup-location`, {
      method: 'POST', body: location,
    });
  },
};
