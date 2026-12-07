(() => {
  "use strict";
  const config = window.NITYAAU_CONFIG || {};
  const apiBaseUrl = typeof config.apiBaseUrl === "string" ? config.apiBaseUrl.trim().replace(/\/$/, "") : "";
  const allowedSite = location.protocol === "https:" && location.hostname === "nityaayu.co.in";
  let accessToken = "";
  let language = "hi";
  const bookingIdempotencyKeys = new Map();
  const $ = (id) => document.getElementById(id);
  const setText = (id, message) => { const el = $(id); if (el) el.textContent = message; };
  const ready = (() => {
    try {
      const api = new URL(apiBaseUrl);
      return allowedSite && api.protocol === "https:" && (api.hostname === "api.nityaayu.co.in");
    } catch { return false; }
  })();

  async function request(path, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (accessToken) headers.Authorization = "Bearer " + accessToken;
    const response = await fetch(apiBaseUrl + path, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      credentials: "omit",
      cache: "no-store"
    });
    let payload = {};
    try { payload = await response.json(); } catch {}
    if (!response.ok || payload.success === false) {
      const message = payload.message || payload.error?.message || payload.error || "Request पूरा नहीं हो सका।";
      throw new Error(typeof message === "string" ? message : "कृपया दोबारा प्रयास करें।");
    }
    return payload.data ?? payload;
  }

  async function showAccount(user) {
    $("accountPanel").classList.remove("hidden");
    $("loginForm").classList.add("hidden");
    $("signupForm").classList.add("hidden");
    setText("welcomeText", (user.fullName || "NityaAyu सदस्य") + " • " + user.mobile);
    setText("accountStatus", language === "hi" ? "आप सुरक्षित रूप से लॉगिन हैं।" : "You are securely signed in.");
    if (user.role === "PATIENT") {
      $("marketplacePanel").classList.remove("hidden");
      $("marketplaceConsent").disabled = false;
      await loadMarketplace();
    } else {
      $("marketplacePanel").classList.add("hidden");
      setText("accountStatus", "यह patient portal केवल PATIENT अकाउंट के लिए है।");
    }
  }

  function formatPrice(paise) {
    const rupees = Number(paise || 0) / 100;
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(rupees);
  }

  function renderCatalog(items) {
    const grid = $("catalogGrid");
    grid.replaceChildren();
    if (!Array.isArray(items) || items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "अभी कोई सत्यापित पार्टनर/उपलब्ध स्लॉट सूचीबद्ध नहीं है।";
      grid.append(empty);
      return;
    }
    for (const item of items) {
      const card = document.createElement("article");
      card.className = "service";
      const title = document.createElement("strong");
      title.textContent = language === "hi"
        ? (item.service?.serviceNameHi || item.service?.serviceNameEn || "स्वास्थ्य सेवा")
        : (item.service?.serviceNameEn || "Healthcare service");
      const provider = document.createElement("span");
      provider.textContent = item.partner?.displayName || "NityaAyu सत्यापित पार्टनर";
      const price = document.createElement("p");
      price.textContent = formatPrice(item.service?.basePricePaise);
      card.append(title, provider, price);
      const slots = Array.isArray(item.availableSlots) ? item.availableSlots : [];
      if (slots.length === 0) {
        const none = document.createElement("p");
        none.textContent = "अभी कोई उपलब्ध समय नहीं है।";
        card.append(none);
      } else {
        for (const slot of slots) {
          const button = document.createElement("button");
          button.type = "button";
          const start = new Date(slot.slotStartTime);
          button.textContent = Number.isNaN(start.getTime())
            ? "इस समय को बुक करें"
            : "बुक करें • " + start.toLocaleString("hi-IN", { dateStyle: "medium", timeStyle: "short" });
          button.addEventListener("click", () => createBooking(item, slot, button));
          card.append(button);
        }
      }
      grid.append(card);
    }
  }

  async function loadMarketplace() {
    if (!accessToken) return;
    setText("bookingStatus", "सेवाएँ लोड हो रही हैं…");
    try {
      const [catalog, bookings] = await Promise.all([
        request("/api/v1/patient/marketplace/catalog"),
        request("/api/v1/patient/marketplace/bookings")
      ]);
      renderCatalog(catalog);
      renderBookings(bookings.items || []);
      setText("bookingStatus", "सत्यापित सेवाओं और बुकिंग की सूची अपडेट है।");
    } catch (error) {
      setText("bookingStatus", error.message);
      $("catalogGrid").replaceChildren();
    }
  }

  function renderBookings(items) {
    const list = $("bookingsList");
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "अभी आपकी कोई बुकिंग नहीं है।";
      list.append(empty);
      return;
    }
    for (const item of items) {
      const row = document.createElement("article");
      row.className = "service";
      const name = document.createElement("strong");
      name.textContent = item.serviceSummary?.serviceNameHi || item.serviceSummary?.serviceNameEn || "NityaAyu सेवा";
      const provider = document.createElement("p");
      provider.textContent = item.partnerSummary?.displayName || "सेवा प्रदाता";
      const status = document.createElement("p");
      status.textContent = "स्थिति: " + (item.bookingStatus || "अपडेट उपलब्ध नहीं");
      row.append(name, provider, status);
      list.append(row);
    }
  }

  async function createBooking(item, slot, button) {
    if (!$("marketplaceConsent").checked) {
      setText("bookingStatus", "बुकिंग से पहले आवश्यक सेवा-साझाकरण सहमति चुनें।");
      $("marketplaceConsent").focus();
      return;
    }
    const deliveryMode = item.service?.deliveryMode;
    const requiresServiceAddress = ["HOME_VISIT", "SAMPLE_PICKUP", "MEDICINE_DELIVERY"].includes(deliveryMode);
    const patientAddress = $("bookingAddress").value.trim();
    if (requiresServiceAddress && patientAddress.length < 8) {
      setText("bookingStatus", "इस सेवा के लिए कम-से-कम 8 अक्षरों का पूरा पता आवश्यक है।");
      $("bookingAddress").focus();
      return;
    }
    const idempotencyScope = item.partner.id + "|" + item.service.id + "|" + slot.id + "|" + patientAddress;
    let idempotencyKey = bookingIdempotencyKeys.get(idempotencyScope);
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID();
      bookingIdempotencyKeys.set(idempotencyScope, idempotencyKey);
    }
    button.disabled = true;
    setText("bookingStatus", "बुकिंग अनुरोध भेजा जा रहा है…");
    try {
      await request("/api/v1/patient/marketplace/consent", {
        method: "POST",
        body: { isGranted: true, consentVersion: "1.0" }
      });
      const booking = await request("/api/v1/patient/marketplace/bookings", {
        method: "POST",
        body: {
          idempotencyKey,
          partnerProfileId: item.partner.id,
          serviceCatalogId: item.service.id,
          availabilitySlotId: slot.id,
          ...(patientAddress ? { patientAddress } : {})
        }
      });
      setText("bookingStatus", "बुकिंग अनुरोध दर्ज हो गया। भुगतान अभी वेबसाइट पर सक्रिय नहीं है।");
      await loadMarketplace();
    } catch (error) {
      setText("bookingStatus", error.message);
      button.disabled = false;
    }
  }

  async function authenticate(path, body, statusId) {
    const status = $(statusId);
    status.textContent = language === "hi" ? "कृपया प्रतीक्षा करें…" : "Please wait…";
    try {
      const result = await request(path, { method: "POST", body });
      accessToken = result.accessToken || "";
      if (!accessToken || !result.user) throw new Error("सुरक्षित session response नहीं मिला।");
      showAccount(result.user);
    } catch (error) {
      status.textContent = error.message;
    }
  }

  if (ready) {
    $("connectionText").textContent = "सुरक्षित HTTPS API configured है। अकाउंट सेवाएँ उपलब्ध हैं।";
    ["loginMobile","loginPassword","fullName","signupMobile","signupPassword","loginButton","signupButton"].forEach(id => { $(id).disabled = false; });
    $("loginStatus").textContent = "अपने मोबाइल नंबर और पासवर्ड से लॉगिन करें।";
    $("signupStatus").textContent = "रजिस्ट्रेशन करने पर PATIENT अकाउंट बनेगा।";
  }

  $("loginForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!ready) return;
    authenticate("/api/v1/auth/login", {
      mobile: $("loginMobile").value.trim(),
      password: $("loginPassword").value
    }, "loginStatus");
  });

  $("signupForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!ready) return;
    authenticate("/api/v1/auth/register", {
      fullName: $("fullName").value.trim(),
      mobile: $("signupMobile").value.trim(),
      password: $("signupPassword").value
    }, "signupStatus");
  });

  $("refreshMarketplace").addEventListener("click", loadMarketplace);

  $("logoutButton").addEventListener("click", async () => {
    const token = accessToken;
    accessToken = "";
    if (token && ready) {
      try {
        await fetch(apiBaseUrl + "/api/v1/auth/logout", {
          method: "POST",
          headers: { Authorization: "Bearer " + token },
          cache: "no-store"
        });
      } catch { /* Local sign-out still clears the in-memory session. */ }
    }
    $("accountPanel").classList.add("hidden");
    $("loginForm").classList.remove("hidden");
    $("signupForm").classList.remove("hidden");
    $("loginForm").reset();
    $("signupForm").reset();
    setText("loginStatus", "आप लॉगआउट हो गए हैं।");
  });

  if (!ready) {
    setText("connectionText", "अभी HTTPS API और custom domain कनेक्शन सेट नहीं है। Login/Sign Up बंद हैं; कृपया निजी जानकारी न भरें।");
  }
})();
