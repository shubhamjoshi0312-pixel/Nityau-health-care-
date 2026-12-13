(() => {
  "use strict";
  const config = window.NITYAAU_CONFIG || {};
  const apiBaseUrl = typeof config.apiBaseUrl === "string" ? config.apiBaseUrl.trim().replace(/\/$/, "") : "";
  const isSecurePage =
    location.protocol === "https:" ||
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1";
  let accessToken = "";
  let language = document.documentElement.lang === "en" ? "en" : "hi";
  // Keep portal rendering in sync with the language toggle in portal.html.
  new MutationObserver(() => {
    language = document.documentElement.lang === "en" ? "en" : "hi";
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  const $ = (id) => document.getElementById(id);
  const setText = (id, message) => { const el = $(id); if (el) el.textContent = message; };
  const ready = (() => {
    if (!isSecurePage) return false;
    if (!apiBaseUrl) return false; // Never enable patient login without an explicitly configured API endpoint.
    try {
      const api = new URL(apiBaseUrl, location.origin);
      const isLocalDevelopment =
        (api.hostname === "localhost" || api.hostname === "127.0.0.1") &&
        (api.protocol === "http:" || api.protocol === "https:");
      const isApprovedHttpsApi =
        api.protocol === "https:" &&
        (api.hostname === "api.nityaayu.co.in" ||
          api.hostname === "nityaayu-backend-staging.onrender.com") &&
        !api.username &&
        !api.password &&
        (api.port === "" || api.port === "443") &&
        (api.pathname === "/" || api.pathname === "") &&
        !api.search &&
        !api.hash;
      return isLocalDevelopment || isApprovedHttpsApi;
    } catch { return false; }
  })();

  const inFlightGets = new Map();

  // Pre-warm backend health endpoint on portal startup
  if (ready && typeof fetch === "function") {
    void fetch(apiBaseUrl + "/api/v1/health", {
      method: "GET",
      credentials: "omit",
      cache: "no-store"
    }).catch(() => {});
  }

  async function request(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const dedupeKey = (accessToken ? accessToken.slice(-12) : "anon") + ":" + path;
    if (method === "GET" && inFlightGets.has(dedupeKey)) {
      return inFlightGets.get(dedupeKey);
    }
    const run = async () => {
      const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
      if (accessToken) headers.Authorization = "Bearer " + accessToken;
      const response = await fetch(apiBaseUrl + path, {
        method,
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
    };
    if (method === "GET") {
      const pending = run().finally(() => inFlightGets.delete(dedupeKey));
      inFlightGets.set(dedupeKey, pending);
      return pending;
    }
    return run();
  }

  async function showAccount(user) {
    $("accountPanel").classList.remove("hidden");
    $("loginForm").classList.add("hidden");
    $("signupForm").classList.add("hidden");
    setText("welcomeText", (user.fullName || "AYUVDWAR सदस्य") + " • " + user.mobile);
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
    const frag = document.createDocumentFragment();
    for (const item of items) {
      const card = document.createElement("article");
      card.className = "service";
      const title = document.createElement("strong");
      title.textContent = language === "hi"
        ? (item.service?.titleHindi || item.service?.title || "स्वास्थ्य सेवा")
        : (item.service?.title || "Healthcare service");
      const provider = document.createElement("span");
      provider.textContent = item.partner?.displayName || (language === "hi" ? "AYUVDWAR सत्यापित पार्टनर" : "AYUVDWAR verified partner");
      const price = document.createElement("p");
      price.textContent = formatPrice(item.service?.basePricePaise);
      card.append(title, provider, price);
      const slots = Array.isArray(item.availableSlots) ? item.availableSlots : [];
      if (slots.length === 0) {
        const none = document.createElement("p");
        none.textContent = language === "hi" ? "अभी कोई उपलब्ध समय नहीं है।" : "No time slots are currently available.";
        card.append(none);
      } else {
        for (const slot of slots) {
          const button = document.createElement("button");
          button.type = "button";
          const start = new Date(slot.slotStartTime);
          button.textContent = Number.isNaN(start.getTime())
            ? (language === "hi" ? "इस समय को बुक करें" : "Book this time")
            : (language === "hi" ? "बुक करें • " : "Book • ") + start.toLocaleString(language === "hi" ? "hi-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short" });
          button.addEventListener("click", () => createBooking(item, slot, button));
          card.append(button);
        }
      }
      frag.append(card);
    }
    grid.append(frag);
  }

  async function loadMarketplace() {
    if (!accessToken) return;
    setText("bookingStatus", "सेवाएँ लोड हो रही हैं…");
    try {
      const pin = $("bookingPincode").value.trim();
      if (!/^[1-9][0-9]{5}$/.test(pin)) {
        setText("bookingStatus", "सेवाएँ देखने और बुकिंग करने के लिए वैध 6-अंकीय PIN code दर्ज करें।");
        $("catalogGrid").replaceChildren();
        return;
      }
      const [catalog, bookings] = await Promise.all([
        request("/api/v1/patient/marketplace/catalog?pincode=" + encodeURIComponent(pin)),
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
    const frag = document.createDocumentFragment();
    for (const item of items) {
      const row = document.createElement("article");
      row.className = "service";
      const name = document.createElement("strong");
      name.textContent = language === "hi"
        ? (item.serviceSummary?.serviceNameHi || item.serviceSummary?.serviceNameEn || "AYUVDWAR सेवा")
        : (item.serviceSummary?.serviceNameEn || item.serviceSummary?.serviceNameHi || "AYUVDWAR service");
      const provider = document.createElement("p");
      provider.textContent = item.partnerSummary?.displayName || (language === "hi" ? "सेवा प्रदाता" : "Service provider");
      const status = document.createElement("p");
      status.textContent = "स्थिति: " + (item.bookingStatus || "अपडेट उपलब्ध नहीं");
      row.append(name, provider, status);
      frag.append(row);
    }
    list.append(frag);
  }

  async function createBooking(item, slot, button) {
    if (!/^[1-9][0-9]{5}$/.test($("bookingPincode").value.trim())) {
      setText("bookingStatus", "बुकिंग के लिए वैध 6-अंकीय PIN code आवश्यक है।");
      $("bookingPincode").focus();
      return;
    }
    if (!$("marketplaceConsent").checked) {
      setText("bookingStatus", "बुकिंग से पहले आवश्यक सेवा-साझाकरण सहमति चुनें।");
      $("marketplaceConsent").focus();
      return;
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
          idempotencyKey: crypto.randomUUID(),
          partnerProfileId: item.partner.id,
          serviceCatalogId: item.service.id,
          availabilitySlotId: slot.id,
          servicePincode: $("bookingPincode").value.trim(),
          ...( $("bookingAddress").value.trim()
            ? { patientAddress: $("bookingAddress").value.trim() }
            : {})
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
