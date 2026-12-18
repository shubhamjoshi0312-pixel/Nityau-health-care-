import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '../api/client';
import { partnerApi, type PartnerCredentialRecord } from '../api/partner.api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const TYPES: Record<string, string[]> = {
  PHARMACY: ['PHARMACY_RETAIL_DRUG_LICENSE','PHARMACIST_REGISTRATION_CERTIFICATE','PHARMACIST_DECLARATION','PHARMACY_PREMISES_PROOF','OTHER'],
  DELIVERY: ['DELIVERY_IDENTITY_PROOF','DELIVERY_ADDRESS_PROOF','OTHER'],
};
const LABELS: Record<string, [string,string]> = {
  PHARMACY_RETAIL_DRUG_LICENSE:['रिटेल ड्रग लाइसेंस','Retail drug licence'],
  PHARMACIST_REGISTRATION_CERTIFICATE:['फार्मासिस्ट पंजीकरण प्रमाणपत्र','Pharmacist registration certificate'],
  PHARMACIST_DECLARATION:['फार्मासिस्ट घोषणा-पत्र','Pharmacist declaration'],
  PHARMACY_PREMISES_PROOF:['दुकान/परिसर का प्रमाण','Pharmacy premises proof'],
  DELIVERY_IDENTITY_PROOF:['पहचान प्रमाण','Identity proof'],
  DELIVERY_ADDRESS_PROOF:['पते का प्रमाण','Address proof'],
  OTHER:['अन्य दस्तावेज़','Other document'],
};
const STATUS: Record<string,[string,string]> = {
  PENDING_REVIEW:['जाँच बाकी','Pending review'], APPROVED:['स्वीकृत','Approved'],
  REJECTED:['सुधार/दोबारा अपलोड करें','Changes needed'], SUPERSEDED:['नए दस्तावेज़ से बदला गया','Superseded'], EXPIRED:['समाप्त','Expired'],
};

export const PartnerCredentialsPanel: React.FC = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [items,setItems] = useState<PartnerCredentialRecord[]>([]);
  const [kind,setKind] = useState('OTHER');
  const [file,setFile] = useState<File|null>(null);
  const [expiry,setExpiry] = useState('');
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [success,setSuccess] = useState('');
  const choices = useMemo(() => TYPES[user?.role || ''] || ['OTHER'],[user?.role]);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const result=await partnerApi.listCredentials(); setItems(result.items || []); }
    catch(e) { if(e instanceof ApiClientError) setError(e.message); }
    finally { setLoading(false); }
  },[]);
  useEffect(()=>{ void load(); },[load]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if(!file) return;
    if(file.size>10*1024*1024) { setError(t('फ़ाइल 10 MB से छोटी होनी चाहिए।','File must be 10 MB or smaller.')); return; }
    if(!['application/pdf','image/png','image/jpeg'].includes(file.type)) { setError(t('केवल PDF, PNG या JPG स्वीकार है।','Only PDF, PNG or JPG is accepted.')); return; }
    setBusy(true); setError(''); setSuccess('');
    try {
      const data=await new Promise<string>((resolve,reject)=>{ const reader=new FileReader(); reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('File read failed')); reader.onerror=()=>reject(new Error('File read failed')); reader.readAsDataURL(file); });
      await partnerApi.uploadCredential({credentialType:kind,fileName:file.name,mimeType:file.type as 'application/pdf'|'image/png'|'image/jpeg',fileContentBase64:data,...(expiry?{expiresAt:new Date(expiry+'T23:59:59').toISOString()}:{})});
      setFile(null); setExpiry('');
      setSuccess(t('दस्तावेज़ सुरक्षित रूप से जमा हुआ। Owner की जाँच के बाद स्थिति अपडेट होगी।','Document uploaded privately. Status updates after Owner review.'));
      await load();
    } catch(e) { setError(e instanceof ApiClientError?e.message:t('अपलोड विफल हुआ।','Upload failed.')); }
    finally { setBusy(false); }
  };
  if(!user) return null;
  return <section className="card" aria-labelledby="partner-credentials-title">
    <h2 id="partner-credentials-title" style={{fontSize:'1.15rem',marginTop:0}}>{t('लाइसेंस और दस्तावेज़','Licences & Documents')}</h2>
    <p style={{color:'var(--nitya-text-secondary)',fontSize:'.9rem'}}>{t('दस्तावेज़ निजी रूप से जमा करें। इन्हें केवल AYUVDWAR Owner सत्यापन के लिए देख सकते हैं।','Upload privately. Only the AYUVDWAR Owner can view documents for verification.')}</p>
    {error&&<div className="alert alert-error" role="alert">{error}</div>}
    {success&&<div className="alert alert-success" role="status">{success}</div>}
    <form onSubmit={submit} className="grid-2">
      <div className="form-group"><label className="form-label" htmlFor="credential-type">{t('दस्तावेज़ का प्रकार','Document type')}</label><select id="credential-type" className="form-input" value={kind} onChange={e=>setKind(e.target.value)}>{choices.map(v=><option key={v} value={v}>{t(LABELS[v][0],LABELS[v][1])}</option>)}</select></div>
      <div className="form-group"><label className="form-label" htmlFor="credential-file">{t('PDF / PNG / JPG फ़ाइल','PDF / PNG / JPG file')}</label><input id="credential-file" className="form-input" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={e=>setFile(e.target.files?.[0]||null)}/><small>{file?file.name+' · '+Math.ceil(file.size/1024)+' KB':t('अधिकतम 10 MB','Maximum 10 MB')}</small></div>
      <div className="form-group"><label className="form-label" htmlFor="credential-expiry">{t('समाप्ति तारीख (यदि लागू हो)','Expiry date (if applicable)')}</label><input id="credential-expiry" className="form-input" type="date" min={new Date().toISOString().slice(0,10)} value={expiry} onChange={e=>setExpiry(e.target.value)}/></div>
      <div className="form-group" style={{display:'flex',alignItems:'end'}}><button className="btn btn-primary" type="submit" disabled={busy||!file}>{busy?t('अपलोड हो रहा है...','Uploading...'):t('दस्तावेज़ जमा करें','Upload document')}</button></div>
    </form>
    <h3 style={{fontSize:'1rem'}}>{t('जमा किए गए दस्तावेज़','Submitted documents')}</h3>
    {loading?<p>{t('लोड हो रहा है...','Loading...')}</p>:items.length===0?<p>{t('अभी कोई दस्तावेज़ जमा नहीं है।','No documents submitted yet.')}</p>:<div className="table-responsive"><table className="data-table"><thead><tr><th>{t('दस्तावेज़','Document')}</th><th>{t('स्थिति','Status')}</th><th>{t('समाप्ति','Expiry')}</th><th>{t('जमा तारीख','Uploaded')}</th></tr></thead><tbody>{items.map(item=><tr key={item.id}><td>{t(LABELS[item.credentialType]?.[0]||item.credentialType,LABELS[item.credentialType]?.[1]||item.credentialType)}<br/><small>{item.safeFileName}</small></td><td><span className={item.status==='APPROVED'?'badge badge-verified':'badge badge-warning'}>{t(STATUS[item.status]?.[0]||item.status,STATUS[item.status]?.[1]||item.status)}</span>{item.rejectionReason&&<div><small>{item.rejectionReason}</small></div>}</td><td>{item.expiresAt?new Date(item.expiresAt).toLocaleDateString():'—'}</td><td>{new Date(item.createdAt).toLocaleDateString()}</td></tr>)}</tbody></table></div>}
    <button type="button" className="btn btn-outline" onClick={()=>void load()} disabled={loading}>{t('स्थिति ताज़ा करें','Refresh status')}</button>
  </section>;
};
