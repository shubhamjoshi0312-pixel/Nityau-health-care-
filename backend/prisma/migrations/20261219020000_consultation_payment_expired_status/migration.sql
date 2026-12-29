-- Expire unpaid consultation intents without ever touching authorized payments.
ALTER TYPE "DoctorConsultationStatus" ADD VALUE IF NOT EXISTS 'PAYMENT_EXPIRED';
