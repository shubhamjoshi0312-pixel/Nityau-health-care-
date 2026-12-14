import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { partnerApi } from '../api/partner.api';
import { useLanguage } from '../context/LanguageContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

const labSelectionStatusLabel = (value: string | null | undefined, translate: (hi: string, en: string) => string) => {
  const labels: Record<string, [string, string]> = {
    DRAFT: ['मसौदा अधूरा', 'Draft incomplete'],
    READY_FOR_REVIEW: ['मंजूरी के लिए भेजा गया', 'Submitted for approval'],
    APPROVED: ['स्वीकृत', 'Approved'],
    REJECTED: ['अस्वीकृत', 'Rejected'],
  };
  const label = value ? labels[value] : undefined;
  return label ? translate(label[0], label[1]) : translate('स्थिति अपडेट आवश्यक', 'Status update required');
};

interface LabMasterTestLibrarySectionProps {
  isVerifiedApproved: boolean;
  onCatalogChanged?: () => void;
}

export const LabMasterTestLibrarySection: React.FC<LabMasterTestLibrarySectionProps> = ({
  isVerifiedApproved,
  onCatalogChanged,
}) => {
  const { t } = useLanguage();

  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [itemTypeFilter, setItemTypeFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const debouncedSearch = useDebouncedValue(searchQuery, 300);

  const [libraryData, setLibraryData] = useState<Awaited<
    ReturnType<typeof partnerApi.getLabMasterTests>
  > | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [busyTestCode, setBusyTestCode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Per-test editable state (price in rupees, home collection fee in rupees, home collection toggle)
  const [draftInputs, setDraftInputs] = useState<
    Record<
      string,
      {
        basePriceRupees: string;
        homeVisitFeeRupees: string;
        homeCollectionAvailable: boolean;
        centerVisitAvailable: boolean;
        turnaroundHours: string;
      }
    >
  >({});

  const loadMasterTests = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await partnerApi.getLabMasterTests({
        category: categoryFilter || undefined,
        itemType: itemTypeFilter || undefined,
        search: debouncedSearch.trim() || undefined,
      });
      setLibraryData(res);

      setDraftInputs((prev) => {
        const next = { ...prev };
        for (const item of res.items) {
          const cfg = item.labConfiguration;
          next[item.testCode] = {
            basePriceRupees: cfg
              ? String(Math.round(cfg.basePricePaise / 100))
              : item.legacySelection?.basePricePaise != null
                ? String(Math.round(item.legacySelection.basePricePaise / 100))
                : '',
            homeVisitFeeRupees: String(
              Math.round(
                (cfg ? cfg.homeVisitFeePaise : 0) / 100
              )
            ),
            homeCollectionAvailable: cfg
              ? cfg.homeCollectionAvailable
              : false,
            centerVisitAvailable: cfg ? cfg.centerVisitAvailable : true,
            turnaroundHours: String(item.defaultTurnaroundHours),
          };
        }
        return next;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('टेस्ट सूची लोड नहीं हो सकी। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The test library could not be loaded. Check your connection and try again.')
      );
    } finally {
      setIsLoading(false);
    }
  }, [categoryFilter, itemTypeFilter, debouncedSearch]);

  useEffect(() => {
    void loadMasterTests();
  }, [loadMasterTests]);

  const handleSelectOrUpdateTest = async (
    testCode: string,
    isAlreadySelected: boolean,
    isEnabled?: boolean
  ) => {
    const draft = draftInputs[testCode];
    if (!draft) return;

    const basePricePaise = Math.round(Number(draft.basePriceRupees || '0') * 100);
    const homeVisitFeePaise = Math.round(Number(draft.homeVisitFeeRupees || '0') * 100);
    const turnaroundHours = Math.max(1, Number(draft.turnaroundHours || '12'));

    if (!draft.homeCollectionAvailable && !draft.centerVisitAvailable) {
      setErrorMsg(t('कम से कम एक सेवा विकल्प चुनें।', 'Choose at least one fulfillment option.'));
      return;
    }

    if (!Number.isInteger(basePricePaise) || basePricePaise < 100) {
      setErrorMsg(
        t(
          'टेस्ट शुल्क कम से कम ₹1 होना चाहिए।',
          'Test price must be at least ₹1.'
        )
      );
      return;
    }

    setBusyTestCode(testCode);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const currentItem = libraryData?.items.find((item) => item.testCode === testCode);
      const legacy = currentItem?.legacySelection;
      if (!isAlreadySelected && legacy?.status === 'DRAFT') {
        await partnerApi.updateOwnLabTestSelection(legacy.id, {
          basePricePaise,
          durationMinutes: legacy.durationMinutes ?? currentItem?.defaultDurationMinutes ?? 30,
        });
        await partnerApi.submitOwnLabTestSelectionForReview(legacy.id);
        setSuccessMsg(
          t(
            `पुरानी जाँच ${testCode} की कीमत सेव करके Admin समीक्षा के लिए भेज दी गई।`,
            `Existing test ${testCode} was updated and submitted for Admin review.`
          )
        );
      } else if (!isAlreadySelected) {
        await partnerApi.selectLabMasterTest({
          testCode,
          basePricePaise,
          homeCollectionAvailable: draft.homeCollectionAvailable,
          centerVisitAvailable: draft.centerVisitAvailable,
          homeVisitFeePaise: draft.homeCollectionAvailable ? homeVisitFeePaise : 0,
          turnaroundHours,
          isEnabled: true,
          submitForApproval: true,
        });
        setSuccessMsg(
          t(
            `टेस्ट ${testCode} आपकी लैब सूची में चुना गया और Admin की मंज़ूरी के लिए भेजा गया।`,
            `Test ${testCode} selected for your laboratory and submitted for Admin approval.`
          )
        );
      } else {
        await partnerApi.updateLabMasterTest(testCode, {
          basePricePaise,
          homeCollectionAvailable: draft.homeCollectionAvailable,
          centerVisitAvailable: draft.centerVisitAvailable,
          homeVisitFeePaise: draft.homeCollectionAvailable ? homeVisitFeePaise : 0,
          turnaroundHours,
          ...(isEnabled !== undefined ? { isEnabled } : {}),
          submitForApproval: true,
          priceChangeReason: 'Updated by Lab Partner from Central Master Test Library',
        });
        setSuccessMsg(
          t(
            `टेस्ट ${testCode} का मूल्य और उपलब्धता अपडेट कर दी गई है।`,
            `Test ${testCode} pricing and availability updated.`
          )
        );
      }
      await loadMasterTests();
      if (onCatalogChanged) {
        onCatalogChanged();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('टेस्ट सेव नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The test could not be saved. Check your connection and try again.')
      );
    } finally {
      setBusyTestCode(null);
    }
  };

  return (
    <section className="card">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <div>
          <span className="badge badge-verified">
            {t(
              `केंद्रीय लैब मास्टर टेस्ट लाइब्रेरी (${libraryData?.totalMasterTestsCount ?? 0} जाँचें • 20 श्रेणियाँ)`,
              `CENTRAL DIAGNOSTIC TEST MASTER LIBRARY (${libraryData?.totalMasterTestsCount ?? 0} TESTS • 20 CATEGORIES)`
            )}
          </span>
          <h3 style={{ margin: '0.45rem 0 0.25rem', fontSize: '1.2rem' }}>
            {t(
              'केंद्रीय लैब मास्टर टेस्ट लाइब्रेरी — टेस्ट चयन, लैब-विशिष्ट मूल्य व होम कलेक्शन',
              'Central Lab Master Test Library — Select Tests, Set Lab Price & Home Collection'
            )}
          </h3>
          <p
            style={{
              margin: 0,
              fontSize: '0.88rem',
              color: 'var(--nitya-text-secondary)',
              maxWidth: '820px',
            }}
          >
            {t(
              'प्रत्येक नई लैब को यह केंद्रीय मास्टर लाइब्रेरी स्वतः उपलब्ध होती है। केवल वही टेस्ट चुनें जो आपकी लैब वास्तव में करती है, अपना शुल्क व होम-कलेक्शन निर्धारित करें, और Admin अनुमोदन हेतु सबमिट करें।',
              'Every laboratory account automatically receives access to the central master test library. Select only the tests your lab performs, set your own price & home collection availability, and submit for Admin approval.'
            )}
          </p>
        </div>

        {libraryData && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="badge badge-gold">
              {t('मास्टर टेस्ट:', 'Master Library:')} {libraryData.totalMasterTestsCount}
            </span>
            <span className="badge badge-verified">
              {t('आपकी लैब द्वारा चयनित:', 'Selected by Lab:')}{' '}
              {libraryData.selectedByLabCount}
            </span>
          </div>
        )}
      </div>

      {!isVerifiedApproved && (
        <div className="alert alert-warning" role="status" style={{ marginBottom: '1rem' }}>
          {t(
            'आप अभी केंद्रीय मास्टर टेस्ट लाइब्रेरी और संदर्भ श्रेणियाँ देख सकते हैं। आपकी लैब प्रोफ़ाइल Owner द्वारा KYC Verified होने के तुरंत बाद आप टेस्ट चुनकर मूल्य सबमिट कर सकेंगे।',
            'You can browse the full Central Master Test Library and reference ranges now. Once the Owner verifies your Lab KYC profile, you can select tests and submit your lab-specific pricing.'
          )}
        </div>
      )}

      {errorMsg && (
        <div className="alert alert-error" role="alert">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="alert alert-success" role="status">
          {successMsg}
        </div>
      )}

      {/* Search & Category Filters */}
      <div className="grid-3" style={{ marginBottom: '1rem' }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label htmlFor="lab-master-search" className="form-label">
            {t('टेस्ट नाम / हिन्दी नाम / कोड / उपनाम खोजें', 'Search by Name, Hindi Name, Code, or Alias')}
          </label>
          <input
            id="lab-master-search"
            type="text"
            className="form-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(
              'उदा. CBC, HbA1c, थायरॉइड, LFT, किडनी, शुगर...',
              'e.g. CBC, HbA1c, Thyroid, LFT, Kidney, Vitamin D...'
            )}
          />
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label htmlFor="lab-master-cat" className="form-label">
            {t('नैदानिक श्रेणी (20 श्रेणियाँ)', 'Diagnostic Category (20 Categories)')}
          </label>
          <select
            id="lab-master-cat"
            className="form-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="">{t('सभी 20 श्रेणियाँ (All Categories)', 'All 20 Categories')}</option>
            {libraryData?.categories.map((cat) => (
              <option key={cat.code} value={cat.code}>
                {cat.nameEn} ({cat.nameHi})
              </option>
            ))}
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label htmlFor="lab-master-type" className="form-label">
            {t('टेस्ट प्रकार (Test / Profile / Package)', 'Item Type')}
          </label>
          <select
            id="lab-master-type"
            className="form-select"
            value={itemTypeFilter}
            onChange={(e) => setItemTypeFilter(e.target.value)}
          >
            <option value="">{t('सभी प्रकार (All Types)', 'All Item Types')}</option>
            <option value="INDIVIDUAL_TEST">
              {t('एकल जांच (Individual Test)', 'Individual Test')}
            </option>
            <option value="CLINICAL_PROFILE">
              {t('क्लिनिकल प्रोफाइल (Clinical Profile)', 'Clinical Profile')}
            </option>
            <option value="DIAGNOSTIC_PACKAGE">
              {t('डायग्नोस्टिक पैकेज (Diagnostic Package)', 'Diagnostic Package')}
            </option>
          </select>
        </div>
      </div>

      {isLoading ? (
        <p style={{ margin: 0 }}>
          {t('केंद्रीय मास्टर टेस्ट लाइब्रेरी लोड हो रही है...', 'Loading Central Master Test Library...')}
        </p>
      ) : !libraryData || libraryData.items.length === 0 ? (
        <p style={{ margin: 0, color: 'var(--nitya-text-secondary)' }}>
          {t('कोई मिलान करने वाला डायग्नोस्टिक टेस्ट नहीं मिला।', 'No matching diagnostic tests found.')}
        </p>
      ) : (
        <div
          style={{
            display: 'grid',
            gap: '0.85rem',
            maxHeight: '620px',
            overflowY: 'auto',
            paddingRight: '0.25rem',
          }}
        >
          {libraryData.items.map((item) => {
            const cfg = item.labConfiguration;
            const hasLegacySelection = Boolean(item.legacySelection && item.legacySelection.status !== 'REJECTED');
            const isLegacyDraft = Boolean(
              item.legacySelection?.status === 'DRAFT' && !cfg?.isSelectedByLab
            );
            const draft = draftInputs[item.testCode] || {
              basePriceRupees: '',
              homeVisitFeeRupees: '',
              homeCollectionAvailable: false,
              centerVisitAvailable: true,
              turnaroundHours: String(item.defaultTurnaroundHours),
            };

            return (
              <div
                key={item.testCode}
                style={{
                  border: cfg?.isSelectedByLab || hasLegacySelection
                    ? '2px solid var(--nitya-deep-emerald)'
                    : '1px solid var(--nitya-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.9rem 1rem',
                  backgroundColor: cfg?.isSelectedByLab || hasLegacySelection ? '#f2faf6' : 'var(--nitya-ivory)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                    marginBottom: '0.45rem',
                  }}
                >
                  <div>
                    <strong>{item.englishName}</strong>
                    <div style={{ fontSize: '0.82rem', color: 'var(--nitya-text-secondary)' }}>
                      {t('श्रेणी:', 'Category:')} <strong>{item.category}</strong> •{' '}
                      <span className={`badge ${item.clinicalReviewStatus === 'VERIFIED' ? 'badge-verified' : 'badge-warning'}`}>
                        {item.clinicalReviewStatus === 'VERIFIED'
                          ? t('विशेषज्ञ सत्यापित', 'Clinically verified')
                          : item.clinicalReviewStatus === 'REJECTED'
                            ? t('सत्यापन अस्वीकृत', 'Clinical review rejected')
                            : t('क्लिनिकल सत्यापन लंबित', 'Clinical review pending')}
                      </span> •{' '}
                      {t('प्रकार:', 'Type:')} {item.itemType} • {t('रिपोर्ट समय:', 'TAT:')}{' '}
                      {item.defaultTurnaroundHours}h
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    {cfg?.isSelectedByLab ? (
                      <>
                        <span
                          className={`badge ${
                            cfg.approvalStatus === 'APPROVED'
                              ? 'badge-verified'
                              : 'badge-warning'
                          }`}
                        >
                          {cfg.approvalStatus === 'APPROVED' ? t('स्वीकृत', 'Approved') : t('मंज़ूरी लंबित', 'Approval pending')}
                        </span>
                        <span
                          className={`badge ${
                            cfg.isEnabled ? 'badge-verified' : 'badge-warning'
                          }`}
                        >
                          {cfg.isEnabled
                            ? t('सक्रिय (Enabled)', 'Enabled')
                            : t('निष्क्रिय (Disabled)', 'Disabled')}
                        </span>
                      </>
                    ) : hasLegacySelection ? (
                      <span className="badge badge-warning">
                        {t('पहले से जोड़ा गया', 'Already added')} · {labSelectionStatusLabel(item.legacySelection?.status, t)}
                      </span>
                    ) : (
                      <span className="badge badge-warning">
                        {t('अपनी लैब का शुल्क भरें', 'Enter your lab price')}
                      </span>
                    )}
                  </div>
                </div>

                {item.clinicalReviewStatus === 'VERIFIED' && item.specimenGuide?.status === 'VERIFIED' ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.6rem', padding: '0.65rem', border: '1px solid var(--nitya-border)', borderRadius: '8px', background: 'var(--nitya-ivory)' }}>
                    <strong>{t('विशेषज्ञ द्वारा सत्यापित सैंपल गाइड', 'Clinically reviewed specimen guide')}</strong>
                    <div>{t('सैंपल:', 'Specimen:')} {item.specimenGuide.specimenType}</div>
                    <div>{t('वैक्यूटेनर / कंटेनर:', 'Vacutainer / container:')} {item.specimenGuide.vacutainerOrContainer}</div>
                    <div>{t('Additive:', 'Additive:')} {item.specimenGuide.additive}</div>
                    <div>{t('आवश्यक मात्रा:', 'Required volume:')} {item.specimenGuide.requiredVolume}</div>
                    <div>{t('संग्रह विधि:', 'Collection method:')} {item.specimenGuide.collectionMethod}</div>
                    <div>{t('मरीज की तैयारी:', 'Patient preparation:')} {item.specimenGuide.patientPreparation}</div>
                    <div>{t('सावधानियाँ:', 'Precautions:')} {item.specimenGuide.precautions}</div>
                    <div>{t('स्टोरेज / ट्रांसपोर्ट:', 'Storage / transport:')} {item.specimenGuide.storageAndTransport}</div>
                    <div>{t('सैंपल रिजेक्शन नियम:', 'Sample rejection criteria:')} {item.specimenGuide.rejectionCriteria}</div>
                    <div>{t('मतभेद / विशेष निषेध:', 'Contraindications:')} {item.specimenGuide.contraindications}</div>
                    <small>{t('किसी मरीज को दवा बंद करने की सलाह न दें।', 'Never advise a patient to stop medication.')}</small>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.82rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.6rem', padding: '0.65rem', border: '1px solid var(--nitya-border)', borderRadius: '8px', background: 'var(--nitya-ivory)' }}>
                    <strong>{t('क्लिनिकल कलेक्शन गाइड: विशेषज्ञ सत्यापन लंबित', 'Clinical collection guide: expert review pending')}</strong>
                    <br />
                    {t(
                      'Vacutainer/कंटेनर, additive, सैंपल मात्रा, तैयारी, contraindications और transport नियम अभी मरीज को निर्देश के रूप में नहीं दिखाए जाएँगे। लैब अपनी मान्य SOP की पुष्टि करे।',
                      'Tube/container, additive, sample volume, preparation, contraindications and transport rules are not published as patient instructions until a qualified laboratory professional verifies them. Follow your laboratory SOP.'
                    )}
                    <br />
                    <small>{t('किसी मरीज को दवा बंद करने की सलाह न दें।', 'Never advise a patient to stop medication.')}</small>
                  </div>
                )}

                {isLegacyDraft && (
                  <div className="alert alert-warning" role="status" style={{ marginTop: '0.5rem' }}>
                    <strong>{t('पुरानी टेस्ट प्रविष्टि', 'Legacy test entry')}</strong>
                    <div>
                      {t(
                        'इस पुरानी ड्राफ्ट प्रविष्टि में अभी केवल मूल्य और पहले से दर्ज अवधि अपडेट हो सकती है। होम कलेक्शन और सेंटर विकल्प इस रिकॉर्ड पर लागू नहीं होंगे। इन्हें बदलने के लिए Admin से इस पुरानी प्रविष्टि का समाधान/माइग्रेशन कराएँ।',
                        'This legacy draft supports price updates only; its existing duration is retained. Home-collection and center-visit settings cannot be changed on this record. Ask the Admin to resolve or migrate this legacy entry before changing fulfillment options.'
                      )}
                    </div>
                  </div>
                )}

                {hasLegacySelection && item.legacySelection?.status !== 'DRAFT' ? (
                  <div className="alert alert-warning" role="status" style={{ marginTop: '0.5rem' }}>
                    <strong>{t('यह जाँच आपकी लैब में पहले से दर्ज है।', 'This test already exists in your laboratory records.')}</strong>
                    <div>{t('पुरानी प्रविष्टि की स्थिति:', 'Existing entry status:')} {labSelectionStatusLabel(item.legacySelection?.status, t)}</div>
                    {item.legacySelection?.rejectionReason ? <div>{t('Admin टिप्पणी:', 'Admin note:')} {item.legacySelection.rejectionReason}</div> : null}
                    <small>{t('दोबारा जोड़ने की जरूरत नहीं है। पहले से जमा प्रविष्टि का निपटारा Admin समीक्षा में होगा।', 'Do not add this test again. The existing entry must be resolved through the Admin review workflow.')}</small>
                  </div>
                ) : isVerifiedApproved && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'flex-end',
                      gap: '0.65rem',
                      paddingTop: '0.5rem',
                      borderTop: '1px dashed var(--nitya-border)',
                    }}
                  >
                    <div>
                      <label className="form-label" style={{ fontSize: '0.78rem' }}>
                        {t('आपकी लैब का मूल्य (₹ INR)', 'Lab Test Price (₹ INR)')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        className="form-input"
                        style={{ width: '125px', padding: '0.35rem 0.5rem' }}
                        value={draft.basePriceRupees}
                        onChange={(e) =>
                          setDraftInputs((prev) => ({
                            ...prev,
                            [item.testCode]: {
                              ...draft,
                              basePriceRupees: e.target.value,
                            },
                          }))
                        }
                      />
                    </div>

                    <div>
                      <label className="form-label" style={{ fontSize: '0.78rem' }}>
                        {t('होम कलेक्शन शुल्क (₹ INR)', 'Home Collection Fee (₹)')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        className="form-input"
                        style={{ width: '125px', padding: '0.35rem 0.5rem' }}
                        disabled={!draft.homeCollectionAvailable || isLegacyDraft}
                        value={draft.homeVisitFeeRupees}
                        onChange={(e) =>
                          setDraftInputs((prev) => ({
                            ...prev,
                            [item.testCode]: {
                              ...draft,
                              homeVisitFeeRupees: e.target.value,
                            },
                          }))
                        }
                      />
                    </div>

                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        fontSize: '0.83rem',
                        cursor: 'pointer',
                        paddingBottom: '0.35rem',
                      }}
                    >
                      <input
                        type="checkbox"
                        disabled={!item.homeCollectionSupported || isLegacyDraft}
                        checked={draft.homeCollectionAvailable}
                        onChange={(e) =>
                          setDraftInputs((prev) => ({
                            ...prev,
                            [item.testCode]: {
                              ...draft,
                              homeCollectionAvailable: e.target.checked,
                            },
                          }))
                        }
                      />
                      <span>{t('होम सैंपल कलेक्शन उपलब्ध', 'Home Sample Collection')}</span>
                    </label>
                    {!item.homeCollectionSupported && (
                      <small style={{ color: 'var(--nitya-text-muted)' }}>
                        {t('इस जाँच के लिए अभी सेंटर पर सेवा ही उपलब्ध रखें।', 'Keep this imaging/procedure service center-only unless a separately approved mobile service is configured.')}
                      </small>
                    )}
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.83rem', cursor: 'pointer', paddingBottom: '0.35rem' }}>
                      <input type="checkbox" checked={draft.centerVisitAvailable}
                        disabled={isLegacyDraft}
                        onChange={(e) => setDraftInputs((prev) => ({
                          ...prev, [item.testCode]: { ...draft, centerVisitAvailable: e.target.checked },
                        }))} />
                      <span>{t('सेंटर पर जाँच उपलब्ध', 'Center Visit Available')}</span>
                    </label>

                    <div style={{ display: 'flex', gap: '0.45rem', marginLeft: 'auto' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyTestCode === item.testCode}
                        onClick={() =>
                          void handleSelectOrUpdateTest(
                            item.testCode,
                            Boolean(cfg?.isSelectedByLab)
                          )
                        }
                      >
                        {busyTestCode === item.testCode
                          ? t('सहेज रहे हैं…', 'Saving…')
                          : cfg?.isSelectedByLab
                            ? t('रेट बदलें', 'Edit Rate')
                            : item.legacySelection?.status === 'DRAFT'
                              ? t('पुरानी जाँच सबमिट करें', 'Continue & Submit Existing Test')
                              : t('टेस्ट चुनें व सबमिट करें', 'Select & Submit for Approval')}
                      </button>

                      {cfg?.isSelectedByLab && (
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={busyTestCode === item.testCode}
                          onClick={() =>
                            void handleSelectOrUpdateTest(
                              item.testCode,
                              true,
                              !cfg.isEnabled
                            )
                          }
                        >
                          {cfg.isEnabled
                            ? t('रोकें', 'Pause')
                            : t('चालू करें', 'Activate')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
