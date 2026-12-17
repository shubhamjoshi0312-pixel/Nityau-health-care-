import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PartnerCredentialType } from '@prisma/client';
import {
  decodeAndVerifyPartnerCredential,
  parsePartnerCredentialUpload,
  sanitizePartnerCredentialFileName,
} from '../src/modules/partner-credentials/partner-credentials.schemas.js';

const validPdf = Buffer.from('%PDF-1.7\\ncredential evidence\\n%%EOF', 'utf8');

describe('Partner credential upload validation', () => {
  it('accepts supported credential metadata and a future expiry date', () => {
    const parsed = parsePartnerCredentialUpload({
      credentialType: PartnerCredentialType.PHARMACY_RETAIL_DRUG_LICENSE,
      fileName: 'retail-license.pdf',
      mimeType: 'application/pdf',
      fileContentBase64: validPdf.toString('base64'),
      expiresAt: '2030-01-01T00:00:00.000Z',
    });
    assert.equal(parsed.credentialType, PartnerCredentialType.PHARMACY_RETAIL_DRUG_LICENSE);
  });

  it('rejects an already expired credential', () => {
    assert.throws(
      () => parsePartnerCredentialUpload({
        credentialType: PartnerCredentialType.DELIVERY_IDENTITY_PROOF,
        fileName: 'identity.pdf',
        mimeType: 'application/pdf',
        fileContentBase64: validPdf.toString('base64'),
        expiresAt: '2000-01-01T00:00:00.000Z',
      }),
      /expiry date must be in the future/i
    );
  });

  it('normalizes path-like filenames and forces the MIME extension', () => {
    assert.equal(
      sanitizePartnerCredentialFileName('../../license scan.png', 'application/pdf'),
      'license_scan.pdf'
    );
  });

  it('rejects executable double extensions', () => {
    assert.throws(
      () => sanitizePartnerCredentialFileName('license.pdf.exe', 'application/pdf'),
      /extensions are not allowed/i
    );
  });

  it('checks the PDF magic signature and returns a SHA-256 checksum', () => {
    const verified = decodeAndVerifyPartnerCredential(validPdf.toString('base64'), 'application/pdf');
    assert.equal(verified.fileBuffer.toString('utf8'), validPdf.toString('utf8'));
    assert.equal(verified.fileSizeBytes, validPdf.length);
    assert.match(verified.checksumSha256, /^[a-f0-9]{64}$/);
  });

  it('rejects content whose signature does not match its MIME type', () => {
    assert.throws(
      () => decodeAndVerifyPartnerCredential(Buffer.from('not a pdf').toString('base64'), 'application/pdf'),
      /signature does not match/i
    );
  });

  it('rejects malformed base64', () => {
    assert.throws(
      () => decodeAndVerifyPartnerCredential('%%%invalid%%%', 'application/pdf'),
      /invalid base64/i
    );
  });
});
