(() => {
  "use strict";
  const config = window.NITYAAU_CONFIG || {};
  const apiBaseUrl = typeof config.apiBaseUrl === "string" ? config.apiBaseUrl.trim().replace(/\/$/, "") : "";
  const allowedSite = location.hostname === "nityaayu.co.in" || location.hostname.endsWith(".nityaayu.co.in");
  let accessToken = "";
  let language = "hi";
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

  function showAccount(user) {
    $("accountPanel").classList.remove("hidden");
    $("loginForm").classList.add("hidden");
    $("signupForm").classList.add("hidden");
    setText("welcomeText", (user.fullName || "NityaAyu सदस्य") + " • " + user.mobile);
    setText("accountStatus", language === "hi" ? "आप सुरक्षित रूप से लॉगिन हैं।" : "You are securely signed in.");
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
