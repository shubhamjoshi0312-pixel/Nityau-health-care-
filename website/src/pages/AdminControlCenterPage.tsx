import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import AdminMarketplacePanel from './AdminMarketplacePanel';
import AdminStoragePanel from './AdminStoragePanel';

type Tab = 'overview' | 'users' | 'bookings' | 'marketplace' | 'storage' | 'audit';
type Page<T> = { items: T[]; pagination: { limit: number; offset: number; total: number } };
type AdminUser = { id: string; mobile: string; role: string; fullName: string | null; isActive: boolean; createdAt: string; lastLoginAt: string | null };
type Booking = { id: string; bookingReference: string; serviceTypeLabel: string; shiftTypeLabel: string; serviceDate: string; statusLabel: string; patientSummary?: { fullName: string | null; mobile: string | null } };
type Audit = { id: string; action: string; resourceType: string; resourceId: string; createdAt: string; details?: Record<string, unknown> | null };
type AdminNotification = { id:string; category:string; severity:string; title:string; message:string; targetScreen:string; targetSection:string; createdAt:string; isRead:boolean };
const maskMobile = (mobile: string): string => mobile.length === 10 ? '••••••' + mobile.slice(-4) : '••••';
const roles = ['OPERATIONS_ADMIN','FINANCE_ADMIN','CLINICAL_ADMIN','SUPPORT_ADMIN','DOCTOR','LAB','PHARMACY','HOSPITAL','STAFF_NURSE','GDA','CRITICAL_CARE_NURSE','ICU_NURSE','PHYSIOTHERAPIST','PHLEBOTOMIST','DELIVERY'] as const;
const styles: Record<string, React.CSSProperties> = {
  page:{maxWidth:1240,margin:'0 auto',padding:'1.25rem 1rem 3rem',color:'var(--nitya-text-primary,#18352c)'},
  hero:{background:'linear-gradient(120deg,#063f32,#08765b)',color:'#fff',borderRadius:20,padding:'1.4rem',display:'flex',justifyContent:'space-between',gap:16,alignItems:'center',flexWrap:'wrap'},
  nav:{display:'flex',gap:8,flexWrap:'wrap',margin:'1.2rem 0'},
  card:{background:'var(--nitya-surface,#fff)',border:'1px solid #dce9e3',borderRadius:16,padding:'1rem',boxShadow:'0 5px 20px rgba(10,60,43,.05)'},
  grid:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(210px,1fr))',gap:12},
  button:{border:0,borderRadius:10,padding:'.7rem 1rem',fontWeight:700,cursor:'pointer'},
  input:{width:'100%',padding:'.7rem',border:'1px solid #c9d9d1',borderRadius:9,boxSizing:'border-box' as const,marginTop:5},
  muted:{color:'#60766d',fontSize:'.9rem'},
  table:{width:'100%',borderCollapse:'collapse' as const,fontSize:'.9rem'},
};
export const AdminControlCenterPage: React.FC = () => {
  const { user } = useAuth();
  const [tab,setTab]=useState<Tab>('overview');
  const [users,setUsers]=useState<AdminUser[]>([]);
  const [bookings,setBookings]=useState<Booking[]>([]);
  const [audit,setAudit]=useState<Audit[]>([]);
  const [totals,setTotals]=useState({users:0,bookings:0,audit:0});
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [notifications,setNotifications]=useState<AdminNotification[]>([]);
  const [unreadCount,setUnreadCount]=useState(0);
  const [notificationError,setNotificationError]=useState('');
  const [unreadOnly,setUnreadOnly]=useState(false);
  const [showCreate,setShowCreate]=useState(false);
  const [form,setForm]=useState({fullName:'',mobile:'',password:'',role:'OPERATIONS_ADMIN'});
  const isSuper=user?.role==='SUPER_ADMIN';
  const canUsers=user?.role==='SUPER_ADMIN'||user?.role==='OPERATIONS_ADMIN';
  const canBookings=['SUPER_ADMIN','OPERATIONS_ADMIN','CLINICAL_ADMIN','SUPPORT_ADMIN'].includes(user?.role||'');
  const canAudit=['SUPER_ADMIN','OPERATIONS_ADMIN','CLINICAL_ADMIN'].includes(user?.role||'');
  const canMarketplace=['SUPER_ADMIN','OPERATIONS_ADMIN','CLINICAL_ADMIN','FINANCE_ADMIN','SUPPORT_ADMIN'].includes(user?.role||'');
  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const tasks:Promise<void>[]=[];
      if(canUsers) tasks.push(apiRequest<Page<AdminUser>>('/admin/users',{query:{limit:'20',offset:'0'}}).then(x=>{setUsers(x.items);setTotals(v=>({...v,users:x.pagination.total}));}));
      if(canBookings) tasks.push(apiRequest<Page<Booking>>('/admin/home-care/bookings',{query:{limit:'20',offset:'0'}}).then(x=>{setBookings(x.items);setTotals(v=>({...v,bookings:x.pagination.total}));}));
      if(canAudit) tasks.push(apiRequest<Page<Audit>>('/admin/audit-logs',{query:{limit:'20',offset:'0'}}).then(x=>{setAudit(x.items);setTotals(v=>({...v,audit:x.pagination.total}));}));
      await Promise.all(tasks);
    }catch(e){setError(e instanceof Error?e.message:'डेटा लोड नहीं हो सका।');}
    finally{setLoading(false);}
  },[canUsers,canBookings,canAudit]);
  const loadNotifications=useCallback(async()=>{
    if(!['SUPER_ADMIN','OPERATIONS_ADMIN','FINANCE_ADMIN','CLINICAL_ADMIN','SUPPORT_ADMIN'].includes(user?.role||''))return;
    setNotificationError('');
    try{
      const result=await apiRequest<{items:AdminNotification[];unreadCount:number}>('/admin/notifications'+(unreadOnly?'?unreadOnly=true':''));
      setNotifications(Array.isArray(result.items)?result.items:[]);
      setUnreadCount(typeof result.unreadCount==='number'?result.unreadCount:0);
    }catch(e){setNotificationError(e instanceof Error?e.message:'सूचनाएँ लोड नहीं हो सकीं।');}
  },[user?.role,unreadOnly]);
  const markNotificationRead=async(id:string)=>{
    try{await apiRequest('/admin/notifications/'+encodeURIComponent(id)+'/read',{method:'POST',body:{}});await loadNotifications();}
    catch(e){setNotificationError(e instanceof Error?e.message:'सूचना अपडेट नहीं हुई।');}
  };
  const openNotification=async(n:AdminNotification)=>{
    if(!n.isRead)await markNotificationRead(n.id);
    const target=(n.targetSection||n.targetScreen||'').toLowerCase();
    if(target.includes('partner')||target.includes('service')||target.includes('marketplace')||target.includes('lab')||target.includes('payout')||target.includes('refund')||target.includes('dispute'))setTab('marketplace');
    else if(target.includes('audit'))setTab('audit');
    else if(target.includes('booking'))setTab('bookings');
    else if(target.includes('user'))setTab('users');
    else setTab('overview');
  };
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{void loadNotifications();},[loadNotifications]);
  const createUser=async(e:React.FormEvent)=>{
    e.preventDefault();setError('');setNotice('');
    try{await apiRequest('/admin/users',{method:'POST',body:form});setNotice('नया अकाउंट सफलतापूर्वक बनाया गया।');setForm({fullName:'',mobile:'',password:'',role:'OPERATIONS_ADMIN'});setShowCreate(false);await load();}
    catch(err){setError(err instanceof Error?err.message:'अकाउंट नहीं बन सका।');}
  };
  const toggleUser=async(u:AdminUser)=>{
    if(u.id===user?.id&&u.isActive)return;
    const reason=window.prompt('इस अकाउंट की स्थिति बदलने का कारण लिखें (कम से कम 3 अक्षर):');
    if(!reason||reason.trim().length<3)return;
    try{await apiRequest('/admin/users/'+encodeURIComponent(u.id)+'/status',{method:'PATCH',body:{isActive:!u.isActive,reason:reason.trim()}});setNotice('अकाउंट स्थिति अपडेट हो गई।');await load();}
    catch(err){setError(err instanceof Error?err.message:'स्थिति अपडेट नहीं हुई।');}
  };
  const tabs: {id:Tab;label:string;allowed:boolean}[]=[{id:'overview',label:'डैशबोर्ड',allowed:true},{id:'users',label:'अकाउंट',allowed:canUsers},{id:'bookings',label:'बुकिंग',allowed:canBookings},{id:'marketplace',label:'Partner / Finance',allowed:canMarketplace},{id:'storage',label:'Private Storage',allowed:isSuper},{id:'audit',label:'सुरक्षा लॉग',allowed:canAudit}];
  return <div style={styles.page}>
    <section style={styles.hero}><div><div style={{fontSize:'.78rem',letterSpacing:2,opacity:.85}}>AYUVDWAR • OWNER CONTROL</div><h1 style={{margin:'.35rem 0',fontSize:'clamp(1.45rem,4vw,2rem)'}}>Admin Control Center</h1><div style={{opacity:.9}}>नमस्ते, {user?.fullName||'Administrator'} · {user?.role}</div></div><button style={{...styles.button,background:'#fff',color:'#07533f'}} onClick={()=>void load()} disabled={loading}>{loading?'लोड हो रहा है…':'↻ Refresh'}</button></section>
    <div style={styles.nav}>{tabs.filter(t=>t.allowed).map(t=><button key={t.id} onClick={()=>setTab(t.id)} style={{...styles.button,background:tab===t.id?'#08765b':'#e8f2ed',color:tab===t.id?'#fff':'#164c3b'}}>{t.label}</button>)}</div>
    {error&&<div role="alert" style={{...styles.card,borderColor:'#d66',color:'#a22',marginBottom:12}}>{error}</div>}
    {notice&&<div role="status" style={{...styles.card,borderColor:'#83b99e',color:'#17633f',marginBottom:12}}>{notice}</div>}
    {tab==='overview'&&<><div style={styles.grid}>
      {canUsers&&<div style={styles.card}><div style={styles.muted}>कुल अकाउंट</div><strong style={{fontSize:30}}>{totals.users}</strong></div>}
      {canBookings&&<div style={styles.card}><div style={styles.muted}>Home-care बुकिंग</div><strong style={{fontSize:30}}>{totals.bookings}</strong></div>}
      {canAudit&&<div style={styles.card}><div style={styles.muted}>Audit records</div><strong style={{fontSize:30}}>{totals.audit}</strong></div>}
    </div><div style={{...styles.card,marginTop:14}}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,flexWrap:'wrap'}}><div><h3 style={{marginBottom:4}}>Admin Notifications</h3><p style={styles.muted}>लंबित प्रशासनिक कार्य और उनकी स्थिति · {unreadCount} unread</p></div><div><button style={{...styles.button,background:'#e8f2ed',color:'#164c3b'}} onClick={()=>setUnreadOnly(v=>!v)}>{unreadOnly?'सभी सूचनाएँ':'केवल Unread'}</button><button style={{...styles.button,background:'#08765b',color:'#fff'}} onClick={()=>void loadNotifications()}>Refresh</button><button style={{...styles.button,background:'#e8f2ed',color:'#164c3b'}} disabled={unreadCount===0} onClick={async()=>{try{await apiRequest('/admin/notifications/read-all',{method:'POST',body:{}});await loadNotifications();}catch(e){setNotificationError(e instanceof Error?e.message:'सूचनाएँ अपडेट नहीं हुईं।');}}}>सभी पढ़ें</button></div></div>{notificationError&&<p role="alert" style={{color:'#a22'}}>{notificationError}</p>}{notifications.length===0?<p style={styles.muted}>अभी कोई सूचना उपलब्ध नहीं है।</p>:<div style={{display:'grid',gap:8}}>{notifications.map(n=><article key={n.id} style={{border:'1px solid #dce9e3',borderRadius:10,padding:12,background:n.isRead?'#fff':'#f1faf5'}}><div style={{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}><strong>{n.title||n.category}</strong><span style={styles.muted}>{n.isRead?'READ':'UNREAD'} · {n.severity}</span></div><p style={{margin:'6px 0'}}>{n.message}</p><small style={styles.muted}>{n.createdAt?new Date(n.createdAt).toLocaleString('en-IN'):'—'}</small><div style={{display:'flex',gap:8,marginTop:8}}><button style={{...styles.button,background:'#08765b',color:'#fff'}} onClick={()=>void openNotification(n)}>Open Section</button>{!n.isRead&&<button style={{...styles.button,background:'#e8f2ed',color:'#164c3b'}} onClick={()=>void markNotificationRead(n.id)}>Mark Read</button>}</div></article>)}</div>}</div><div style={{...styles.card,marginTop:14}}><h3>त्वरित नियंत्रण</h3><p style={styles.muted}>यह पैनल लाइव Backend API से उपलब्ध डेटा दिखाता है। जो मॉड्यूल अभी Backend में उपलब्ध नहीं हैं, उन्हें नकली संख्या या नकली कार्रवाई के रूप में नहीं दिखाया जाएगा।</p><ul><li>केवल अधिकृत Admin role को प्रवेश।</li><li>हर अकाउंट स्थिति बदलाव में कारण आवश्यक।</li><li>रोगी के निजी मेडिकल रिकॉर्ड इस सामान्य Admin स्क्रीन में नहीं दिखते।</li><li>Partner approvals, UPI verification, payout UTR, payment review, refund और dispute controls Partner / Finance tab में role के अनुसार उपलब्ध हैं।</li></ul></div></>}
    {tab==='users'&&<section style={styles.card}><div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center',flexWrap:'wrap'}}><div><h2 style={{margin:0}}>अकाउंट प्रबंधन</h2><p style={styles.muted}>व्यक्तिगत अकाउंट डेटा सीमित; पासवर्ड कभी वापस नहीं दिखता।</p></div>{isSuper&&<button style={{...styles.button,background:'#08765b',color:'#fff'}} onClick={()=>setShowCreate(v=>!v)}>+ नया अकाउंट</button>}</div>
      {showCreate&&isSuper&&<form onSubmit={createUser} style={{...styles.card,margin:'1rem 0',background:'#f5faf7',display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:10}}><label>पूरा नाम<input required minLength={2} style={styles.input} value={form.fullName} onChange={e=>setForm({...form,fullName:e.target.value})}/></label><label>मोबाइल नंबर<input required pattern="[6-9][0-9]{9}" maxLength={10} style={styles.input} value={form.mobile} onChange={e=>setForm({...form,mobile:e.target.value})}/></label><label>अस्थायी पासवर्ड<input required minLength={8} type="password" pattern="(?=.*[A-Za-z])(?=.*[0-9]).{8,128}" title="कम से कम 8 अक्षर, एक English letter और एक अंक जरूरी है" style={styles.input} value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></label><label>Role<select style={styles.input} value={form.role} onChange={e=>setForm({...form,role:e.target.value})}>{roles.map(r=><option key={r}>{r}</option>)}</select></label><button style={{...styles.button,background:'#08765b',color:'#fff',alignSelf:'end'}}>Create account</button></form>}
      <div style={{overflowX:'auto'}}><table style={styles.table}><thead><tr>{['नाम','मोबाइल','Role','स्थिति','बनाया गया','Action'].map(x=><th key={x} style={{textAlign:'left',padding:10,borderBottom:'1px solid #dce9e3'}}>{x}</th>)}</tr></thead><tbody>{users.map(u=><tr key={u.id}>{[u.fullName||'—',maskMobile(u.mobile),u.role,u.isActive?'Active':'Inactive',new Date(u.createdAt).toLocaleDateString('en-IN')].map((v,i)=><td key={i} style={{padding:10,borderBottom:'1px solid #edf2ef'}}>{v}</td>)}<td style={{padding:10}}>{(isSuper||u.role==='PATIENT')&&<button style={{...styles.button,background:u.isActive?'#fff0e9':'#e5f5eb',color:u.isActive?'#9a421f':'#17633f'}} onClick={()=>void toggleUser(u)}>{u.isActive?'Deactivate':'Activate'}</button>}</td></tr>)}</tbody></table></div>
    </section>}
    {tab==='bookings'&&<section style={styles.card}><h2>Home-care Booking Queue</h2><p style={styles.muted}>क्यू में सीमित मरीज सारांश; पूरा पता और clinical notes यहाँ नहीं दिखते।</p><div style={{overflowX:'auto'}}><table style={styles.table}><thead><tr>{['Booking','Patient','Service','Date','Status'].map(x=><th key={x} style={{textAlign:'left',padding:10}}>{x}</th>)}</tr></thead><tbody>{bookings.map(b=><tr key={b.id}>{[b.bookingReference,b.patientSummary?.fullName||'—',b.serviceTypeLabel,b.serviceDate,b.statusLabel].map((v,i)=><td key={i} style={{padding:10,borderTop:'1px solid #edf2ef'}}>{v}</td>)}</tr>)}</tbody></table></div>{!bookings.length&&<p style={styles.muted}>अभी कोई booking record उपलब्ध नहीं है।</p>}</section>}
    {tab==='marketplace'&&<AdminMarketplacePanel/>}
    {tab==='storage'&&isSuper&&<AdminStoragePanel/>}
    {tab==='audit'&&<section style={styles.card}><h2>Security & Audit History</h2><p style={styles.muted}>संवेदनशील विवरण सर्वर द्वारा redact किए जाते हैं।</p>{audit.map(a=><article key={a.id} style={{padding:'12px 0',borderBottom:'1px solid #edf2ef'}}><strong>{a.action}</strong><div>{a.resourceType} · {a.resourceId}</div><small style={styles.muted}>{new Date(a.createdAt).toLocaleString('en-IN')}</small></article>)}{!audit.length&&<p style={styles.muted}>कोई audit record उपलब्ध नहीं है।</p>}</section>}
  </div>;
};
export default AdminControlCenterPage;
