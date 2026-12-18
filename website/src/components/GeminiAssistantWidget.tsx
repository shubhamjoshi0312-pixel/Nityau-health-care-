import React, { useState } from 'react';
import { apiRequest } from '../api/client';

type ChatMessage = { role: 'user' | 'model'; text: string };
type GeminiChatResponse = { answer: string; notice: string; model: string };

export const GeminiAssistantWidget: React.FC<{ isHindi: boolean }> = ({ isHindi }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [consent, setConsent] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const sendMessage = async () => {
    const message = draft.trim();
    if (!message || !consent || busy) return;
    setBusy(true);
    setError('');
    setDraft('');
    setConsent(false);
    const previous = messages.slice(-12);
    setMessages((current) => [...current, { role: 'user', text: message }]);
    try {
      const result = await apiRequest<GeminiChatResponse>('/ai/chat', {
        method: 'POST',
        body: {
          message,
          history: previous,
          externalAiConsent: true,
        },
      });
      setMessages((current) => [...current, { role: 'model', text: result.answer }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : (isHindi ? 'अभी उत्तर नहीं मिल पाया। दोबारा कोशिश करें।' : 'Could not get a reply. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ position: 'fixed', right: 18, bottom: 18, zIndex: 1200, fontFamily: 'inherit' }}>
      {isOpen && (
        <section
          aria-label={isHindi ? 'आयुव्द्वार AI सहायक' : 'AYUVDWAR AI assistant'}
          style={{
            width: 'min( min(92vw, 390px), calc(100vw - 28px))',
            height: 'min( min(70vh, 560px), calc(100vh - 110px))',
            display: 'flex',
            flexDirection: 'column',
            background: '#fff',
            color: '#17352e',
            border: '1px solid #d8e7df',
            borderRadius: 18,
            boxShadow: '0 12px 42px rgba(7, 45, 35, .22)',
            overflow: 'hidden',
            marginBottom: 12,
          }}
        >
          <header style={{ padding: '13px 15px', background: '#075B49', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <strong>AYUVDWAR AI</strong>
              <div style={{ fontSize: 12, opacity: .9 }}>{isHindi ? 'आपका डिजिटल सहायक' : 'Your digital assistant'}</div>
            </div>
            <button type="button" onClick={() => setIsOpen(false)} aria-label={isHindi ? 'बंद करें' : 'Close'} style={{ background: 'transparent', border: 0, color: '#fff', fontSize: 22, cursor: 'pointer' }}>×</button>
          </header>
          <div aria-live="polite" style={{ flex: 1, overflowY: 'auto', padding: 13, background: '#f7faf8' }}>
            {messages.length === 0 && (
              <p style={{ fontSize: 14, lineHeight: 1.5 }}>
                {isHindi ? 'नमस्ते! मैं AYUVDWAR का AI सहायक हूँ। सेवाओं और ऐप के उपयोग से जुड़े सवाल पूछें।' : 'Hello! I am the AYUVDWAR AI assistant. Ask about services and how to use the app.'}
              </p>
            )}
            {messages.map((item, index) => (
              <div key={index} style={{ display: 'flex', justifyContent: item.role === 'user' ? 'flex-end' : 'flex-start', margin: '9px 0' }}>
                <div style={{ maxWidth: '88%', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: '9px 11px', borderRadius: 13, background: item.role === 'user' ? '#d8f1e9' : '#fff', border: '1px solid #e1ebe5', fontSize: 14, lineHeight: 1.5 }}>
                  {item.text}
                </div>
              </div>
            ))}
            {busy && <p style={{ fontSize: 13 }}>{isHindi ? 'उत्तर तैयार हो रहा है…' : 'Preparing a reply…'}</p>}
            {error && <p role="alert" style={{ color: '#a52d2d', fontSize: 13 }}>{error}</p>}
          </div>
          <div style={{ padding: 12, borderTop: '1px solid #e1ebe5', background: '#fff' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 11, lineHeight: 1.4, marginBottom: 8 }}>
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              <span>{isHindi ? 'मैं सहमत हूँ कि मेरा लिखा संदेश उत्तर बनाने के लिए Google Gemini को भेजा जाए। मेडिकल रिकॉर्ड अपने-आप साझा नहीं होंगे।' : 'I agree that my message will be sent to Google Gemini to generate a reply. Medical records are not shared automatically.'}</span>
            </label>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void sendMessage();
                }
              }}
              maxLength={4000}
              rows={2}
              placeholder={isHindi ? 'अपना सवाल लिखें…' : 'Write your question…'}
              style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', border: '1px solid #cbdcd2', borderRadius: 10, padding: 10, font: 'inherit', fontSize: 14 }}
            />
            <button type="button" disabled={!consent || !draft.trim() || busy} onClick={() => void sendMessage()} style={{ width: '100%', marginTop: 8, border: 0, borderRadius: 10, padding: '10px 14px', background: !consent || !draft.trim() || busy ? '#9bb8ad' : '#075B49', color: '#fff', fontWeight: 700, cursor: !consent || !draft.trim() || busy ? 'not-allowed' : 'pointer' }}>
              {busy ? (isHindi ? 'कृपया प्रतीक्षा करें…' : 'Please wait…') : (isHindi ? 'संदेश भेजें' : 'Send message')}
            </button>
            <p style={{ fontSize: 10, color: '#64766e', margin: '7px 0 0' }}>
              {isHindi ? 'AI की जानकारी गलत हो सकती है। यह डॉक्टर की सलाह का विकल्प नहीं है।' : 'AI can make mistakes. This is not a substitute for medical advice.'}
            </p>
          </div>
        </section>
      )}
      <button type="button" onClick={() => setIsOpen((value) => !value)} aria-expanded={isOpen} style={{ float: 'right', border: '2px solid #fff', borderRadius: 999, padding: '13px 17px', background: '#075B49', color: '#fff', boxShadow: '0 5px 18px rgba(0,0,0,.2)', fontWeight: 700, cursor: 'pointer' }}>
        {isOpen ? (isHindi ? 'बंद करें' : 'Close AI') : (isHindi ? 'AI सहायक' : 'AI Assistant')}
      </button>
    </div>
  );
};
