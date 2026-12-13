import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { partnerApi } from '../api/partner.api';
import { useLanguage } from '../context/LanguageContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { formatPaiseToInr } from '../i18n/translations';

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
            basePriceRupees: String(
              Math.round((cfg ? cfg.basePricePaise : item.suggestedBasePricePaise) / 100)
            ),
            homeVisitFeeRupees: String(
              Math.round(
                (cfg ? cfg.homeVisitFeePaise : item.suggestedHomeCollectionFeePaise) / 100
              )
            ),
            homeCollectionAvailable: cfg
              ? cfg.homeCollectionAvailable
              : item.homeCollectionSupported,
            turnaroundHours: String(item.defaultTurnaroundHours),
          };
        }
        return next;
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [categoryFilter, itemTypeFilter, debouncedSearch]);

  useEffect(() => {
    void loadMasterTests();
  }, [loadMasterTests]);

  const handleSelectOrUpdateTest = async (
    testCode: string,
    isAlreadySelected: boolean
  ) => {
    const draft = draftInputs[testCode];
    if (!draft) return;

    const basePricePaise = Math.round(Number(draft.basePriceRupees || '0') * 100);
    const homeVisitFeePaise = Math.round(Number(draft.homeVisitFeeRupees || '0') * 100);
    const turnaroundHours = Math.max(1, Number(draft.turnaroundHours || '12'));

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
      if (!isAlreadySelected) {
        await partnerApi.selectLabMasterTest({
          testCode,
          basePricePaise,
          homeCollectionAvailable: draft.homeCollectionAvailable,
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
          homeVisitFeePaise: draft.homeCollectionAvailable ? homeVisitFeePaise : 0,
          turnaroundHours,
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
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyTestCode(null);
    }
  };

  const handleToggleTestAvailability = async (
    testCode: string,
    nextEnabled: boolean
  ) => {
    setBusyTestCode(testCode);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      // Availability toggles must not send a price change or force re-approval.
      await partnerApi.updateLabMasterTest(testCode, {
        isEnabled: nextEnabled,
        submitForApproval: false,
      });
      setSuccessMsg(
        nextEnabled
          ? t(`टेस्ट ${testCode} फिर से चालू कर दिया गया।`, `Test ${testCode} is active again.`)
          : t(`टेस्ट ${testCode} अस्थायी रूप से रोक दिया गया।`, `Test ${testCode} has been paused.`)
      );
      await loadMasterTests();
      onCatalogChanged?.();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('टेस्ट की उपलब्धता अपडेट नहीं हुई।', 'Could not update test availability.')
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
              'केंद्रीय लैब मास्टर टेस्ट लाइब्रेरी (20 नैदानिक श्रेणियाँ)',
              'CENTRAL DIAGNOSTIC TEST MASTER LIBRARY (20 CLINICAL CATEGORIES)'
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
          <div
            style={{
              marginTop: '0.75rem',
              padding: '0.75rem 0.9rem',
              border: '1px solid var(--nitya-border)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--nitya-ivory)',
              fontSize: '0.88rem',
            }}
          >
            <strong>{t('कैटलॉग बनाने का आसान तरीका', 'How to set up your lab list')}</strong>
            <ol style={{ margin: '0.45rem 0 0', paddingLeft: '1.25rem' }}>
              <li>{t('जांचों की सूची पहले से तैयार है—आपको नया टेस्ट बनाने की जरूरत नहीं है।', 'The test list is already prepared—you do not need to create a new test.')}</li>
              <li>{t('जो जांच आपकी लैब करती है, उसे खोजें; अपना रेट और होम कलेक्शन शुल्क भरें, फिर “मेरी लैब में जोड़ें” दबाएं।', 'Find a test your lab performs, enter your price and home collection fee, then choose “Add to My Lab”.')}</li>
              <li>{t('Admin की मंजूरी के बाद जांच “मेरी सेवाएं” में दिखेगी और समय-सारणी चालू होने पर मरीज उसे बुक कर सकेंगे।', 'After Admin approval, the test appears under “My Services”; patients can book it once your schedule is published.')}</li>
            </ol>
          </div>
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
            'You can browse the full Central Master Test Library and reference ranges now. Once your Lab KYC profile is KYC verification by the Owner, you can select tests and submit your lab-specific pricing.'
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
            const draft = draftInputs[item.testCode] || {
              basePriceRupees: String(Math.round(item.suggestedBasePricePaise / 100)),
              homeVisitFeeRupees: String(Math.round(item.suggestedHomeCollectionFeePaise / 100)),
              homeCollectionAvailable: item.homeCollectionSupported,
              turnaroundHours: String(item.defaultTurnaroundHours),
            };

            return (
              <div
                key={item.testCode}
                style={{
                  border: cfg?.isSelectedByLab
                    ? '2px solid var(--nitya-deep-emerald)'
                    : '1px solid var(--nitya-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.9rem 1rem',
                  backgroundColor: cfg?.isSelectedByLab ? '#f2faf6' : 'var(--nitya-ivory)',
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
                      {t('प्रकार:', 'Type:')} {item.itemType} • {t('सैंपल:', 'Sample:')}{' '}
                      <strong>{item.sampleType}</strong> • {t('रिपोर्ट समय:', 'TAT:')}{' '}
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
                    ) : (
                      <span className="badge badge-gold">
                        {t('सुझाया शुल्क:', 'Suggested:')}{' '}
                        {formatPaiseToInr(item.suggestedBasePricePaise)}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--nitya-text-secondary)',
                    marginBottom: '0.6rem',
                  }}
                >
                  <strong>{t('तैयारी:', 'Preparation:')}</strong> {item.preparationInstructions} (
                  {item.preparationInstructionsHindi})
                  <br />
                  <strong>{t('मानक संदर्भ सीमा (Reference Range):', 'Verified Reference Range:')}</strong>{' '}
                  {item.referenceRangeSummary} ({item.unit})
                  <br />
                  <small style={{ color: 'var(--nitya-text-muted)' }}>
                    {item.clinicalDisclaimer}
                  </small>
                </div>

                {isVerifiedApproved && (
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
                        disabled={!draft.homeCollectionAvailable}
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
                            : t('मेरी लैब में जोड़ें', 'Add to My Lab')}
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
