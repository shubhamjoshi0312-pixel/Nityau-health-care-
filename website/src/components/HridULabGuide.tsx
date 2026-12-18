import React, { useState } from 'react';
import type { AppPageRoute } from './Navbar';
import { useLanguage } from '../context/LanguageContext';

type GuideMessage = { role: 'assistant' | 'user'; text: string };
type GuideDestination = 'LABORATORY' | 'MY_BOOKINGS';

interface HridULabGuideProps {
  currentRoute: AppPageRoute;
  onNavigate: (route: AppPageRoute) => void;
}

const URGENT_PATTERN = /(सीने में दर्द|छाती में दर्द|सांस नहीं|सांस लेने में कठिनाई|बेहोश|बहुत खून|तेज रक्तस्राव|अचानक कमजोरी|दौरा|unconscious|not breathing|difficulty breathing|chest pain|severe bleeding|seizure|stroke)/i;
const LAB_PATTERN = /(lab|laboratory|test|जांच|जाँच|लैब|रक्त|खून|cbc|lft|kft|thyroid|tsh|sugar|glucose|lipid|urine|मूत्र)/i;
const BOOKING_PATTERN = /(booking|बुकिंग|स्थिति|status|कहाँ तक|कितना हुआ|progress|notification|सूचना)/i;
const PAYMENT_PATTERN = /(payment|भुगतान|upi|utr|पैसे|रुपये|qr)/i;

export const HridULabGuide: React.FC<HridULabGuideProps> = ({ currentRoute, onNavigate }) => {
  const { language } = useLanguage();
  const isHindi = language !== 'EN';
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [pendingDestination, setPendingDestination] = useState<GuideDestination | null>(null);
  const [messages, setMessages] = useState<GuideMessage[]>([
    {
      role: 'assistant',
      text: isHindi
        ? 'नमस्ते! मैं HridU हूँ। मैं आपको AYUVDWAR में लैब टेस्ट बुक करने और बुकिंग की स्थिति देखने के लिए स्क्रीन-दर-स्क्रीन रास्ता बताऊँगा। मैं मेडिकल निदान या इलाज की सलाह नहीं देता।'
        : 'Hello! I am HridU. I can guide you step by step through lab-test booking and checking booking status in AYUVDWAR. I do not diagnose or provide treatment advice.',
    },
  ]);

  const say = (text: string) => setMessages((current) => [...current, { role: 'assistant', text }]);

  const requestDestination = (destination: GuideDestination) => {
    setPendingDestination(destination);
    say(destination === 'LABORATORY'
      ? (isHindi
        ? 'क्या मैं आपको सत्यापित लैब और उपलब्ध टेस्ट देखने वाली स्क्रीन पर ले चलूँ? वहाँ आप जाँच, लैब और उपलब्ध स्लॉट चुनेंगे।'
        : 'Would you like me to open the verified laboratory and test-listing screen? You can choose the test, lab, and an available slot there.')
      : (isHindi
        ? 'क्या मैं आपकी बुकिंग और सूचनाओं वाली स्क्रीन खोलूँ, जहाँ मौजूदा स्थिति देख सकते हैं?'
        : 'Would you like me to open your bookings and notifications screen to check the latest status?'));
  };

  const sendMessage = (value = draft) => {
    const message = value.trim();
    if (!message) return;
    setMessages((current) => [...current, { role: 'user', text: message }]);
    setDraft('');

    if (URGENT_PATTERN.test(message)) {
      say(isHindi
        ? 'यह आपातकाल हो सकता है। बुकिंग या चैट का इंतज़ार न करें—अभी 112 या एम्बुलेंस सहायता 108 पर कॉल करें। मैं आपातकालीन चिकित्सा सेवा का विकल्प नहीं हूँ।'
        : 'This may be an emergency. Do not wait for a booking or chat—call 112 or ambulance assistance 108 now. I am not an emergency medical service.');
      setPendingDestination(null);
      return;
    }

    if (PAYMENT_PATTERN.test(message)) {
      say(isHindi
        ? 'भुगतान केवल AYUVDWAR के आधिकारिक भुगतान निर्देश दिखने पर ही करें। अभी वेबसाइट के भुगतान फॉर्म में QR/UPI निर्देश और UTR जमा करने की सुविधा बंद है। किसी निजी खाते में पैसे न भेजें।'
        : 'Pay only when official AYUVDWAR payment instructions are displayed. The website payment form currently has QR/UPI instructions and UTR submission disabled. Do not transfer money to a personal account.');
      setPendingDestination(null);
      return;
    }

    if (BOOKING_PATTERN.test(message)) {
      requestDestination('MY_BOOKINGS');
      return;
    }

    if (LAB_PATTERN.test(message)) {
      if (currentRoute.page === 'SERVICE_BOOKING' && currentRoute.serviceKey === 'LABORATORY') {
        say(isHindi
          ? 'आप लैब टेस्ट स्क्रीन पर हैं। 1) जाँच का नाम खोजें, 2) सत्यापित लैब और उपलब्ध स्लॉट देखें, 3) लैब विज़िट या होम कलेक्शन चुनें, 4) पता और बुकिंग विवरण जाँचें। तैयारी के निर्देश लैब/सत्यापित जानकारी के अनुसार मानें; दवा अपने-आप बंद न करें।'
          : 'You are on the lab-test screen. 1) Search for the test, 2) review verified labs and available slots, 3) choose lab visit or home collection, and 4) review the address and booking details. Follow verified lab preparation instructions; do not stop medicines on your own.');
        setPendingDestination(null);
      } else {
        requestDestination('LABORATORY');
      }
      return;
    }

    say(isHindi
      ? 'मैं इन कामों में मदद कर सकता हूँ: CBC/LFT जैसी लैब जाँच की स्क्रीन खोलना या आपकी बुकिंग की स्थिति दिखाना। आप क्या करना चाहते हैं?'
      : 'I can help open the lab-test screen for tests such as CBC/LFT, or take you to your booking status. What would you like to do?');
    setPendingDestination(null);
  };

  const confirmNavigation = () => {
    if (!pendingDestination) return;
    const destination = pendingDestination;
    setPendingDestination(null);
    if (destination === 'LABORATORY') {
      onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'LABORATORY' });
      say(isHindi
        ? 'लैब टेस्ट स्क्रीन खोल दी है। पहले जाँच का नाम खोजें। फिर उपलब्ध सत्यापित लैब और स्लॉट चुनें। हर विवरण पढ़कर ही बुकिंग की पुष्टि करें।'
        : 'The lab-test screen is open. Search for the test first, then choose an available verified lab and slot. Review every detail before confirming the booking.');
    } else {
      onNavigate({ page: 'MY_BOOKINGS' });
      say(isHindi
        ? 'आपकी बुकिंग स्क्रीन खोल दी है। यहाँ बुकिंग की स्थिति और उपलब्ध सूचनाएँ देखें। भुगतान सत्यापन लंबित हो तो उसे पूरा भुगतान न समझें।'
        : 'Your bookings screen is open. Review booking statuses and available notifications. A payment awaiting verification is not a completed payment.');
    }
  };

  const quickAction = (label: string) => sendMessage(label);

  return (
    <div style={{ position: 'fixed', right: 16, bottom: 16, zIndex: 1200, fontFamily: 'inherit' }}>
      {isOpen && (
        <section
          role="dialog"
          aria-label={isHindi ? 'HridU लैब गाइड' : 'HridU Lab Guide'}
          aria-modal="false"
          style={{ width: 'min(92vw, 390px)', height: 'min(72vh, 570px)', display: 'flex', flexDirection: 'column', background: '#fff', color: '#17352e', border: '1px solid #cfe2d8', borderRadius: 18, boxShadow: '0 12px 42px rgba(7,45,35,.22)', overflow: 'hidden', marginBottom: 12 }}
        >
          <header style={{ padding: '13px 15px', background: '#075B49', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <strong>HridU • AYUVDWAR</strong>
              <div style={{ fontSize: 12, opacity: .92 }}>{isHindi ? 'हिंदी-प्रथम लैब गाइड' : 'Hindi-first Lab Guide'}</div>
            </div>
            <button type="button" onClick={() => setIsOpen(false)} aria-label={isHindi ? 'बंद करें' : 'Close'} style={{ background: 'transparent', border: 0, color: '#fff', fontSize: 24, cursor: 'pointer' }}>×</button>
          </header>
          <div aria-live="polite" style={{ flex: 1, overflowY: 'auto', padding: 13, background: '#f7faf8' }}>
            {messages.map((message, index) => (
              <div key={index} style={{ display: 'flex', justifyContent: message.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: 10 }}>
                <div style={{ maxWidth: '88%', padding: '10px 12px', borderRadius: 13, background: message.role === 'user' ? '#d8f1e9' : '#fff', border: '1px solid #dce9e2', lineHeight: 1.45, fontSize: 14, whiteSpace: 'pre-wrap' }}>
                  {message.text}
                </div>
              </div>
            ))}
            {pendingDestination && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0 12px' }}>
                <button type="button" className="btn btn-primary" onClick={confirmNavigation} style={{ minHeight: 44 }}>
                  {isHindi ? 'हाँ, आगे चलें' : 'Yes, continue'}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => { setPendingDestination(null); say(isHindi ? 'ठीक है। जब तैयार हों, मुझे बताइए।' : 'No problem. Tell me when you are ready.'); }} style={{ minHeight: 44 }}>
                  {isHindi ? 'अभी नहीं' : 'Not now'}
                </button>
              </div>
            )}
            {messages.length === 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-outline" onClick={() => quickAction('मुझे CBC टेस्ट बुक करना है')} style={{ minHeight: 44, textAlign: 'left' }}>🧪 {isHindi ? 'CBC / LFT टेस्ट बुक करें' : 'Book CBC / LFT test'}</button>
                <button type="button" className="btn btn-outline" onClick={() => quickAction('मेरी बुकिंग की स्थिति बताइए')} style={{ minHeight: 44, textAlign: 'left' }}>📋 {isHindi ? 'बुकिंग की स्थिति देखें' : 'Check booking status'}</button>
              </div>
            )}
          </div>
          <form onSubmit={(event) => { event.preventDefault(); sendMessage(); }} style={{ display: 'flex', gap: 8, padding: 10, borderTop: '1px solid #dce9e2', background: '#fff' }}>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label={isHindi ? 'अपना सवाल लिखें' : 'Type your question'}
              placeholder={isHindi ? 'जैसे: मुझे CBC टेस्ट बुक करना है' : 'e.g. I want to book a CBC test'}
              style={{ flex: 1, minWidth: 0, minHeight: 44, border: '1px solid #b9cec3', borderRadius: 10, padding: '8px 10px', font: 'inherit' }}
            />
            <button type="submit" className="btn btn-primary" disabled={!draft.trim()} style={{ minHeight: 44 }}>
              {isHindi ? 'भेजें' : 'Send'}
            </button>
          </form>
          <p style={{ margin: 0, padding: '0 12px 10px', background: '#fff', color: '#536b61', fontSize: 11 }}>
            {isHindi ? 'यह केवल ऐप चलाने में मदद करता है, मेडिकल सलाह नहीं देता। चैट बाहर साझा नहीं होती।' : 'Navigation help only, not medical advice. This chat is not sent to an external AI service.'}
          </p>
        </section>
      )}
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-label={isHindi ? 'HridU गाइड खोलें' : 'Open HridU guide'}
        className="btn btn-primary"
        style={{ minHeight: 52, borderRadius: 28, padding: '0 18px', boxShadow: '0 5px 20px rgba(7,45,35,.24)' }}
      >
        {isOpen ? (isHindi ? 'गाइड बंद करें' : 'Close Guide') : '♥ HridU मदद'}
      </button>
    </div>
  );
};
