export const ADMIN_BOOTSTRAP_HTML = `<!DOCTYPE html>
<html lang="hi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex,nofollow" />
  <title>AYUVDWAR — Secure Super Admin Setup</title>
  <link rel="stylesheet" href="/admin/styles.css" />
  <script src="/admin/setup.js" defer></script>
</head>
<body>
  <header class="topbar">
    <div class="topbar-brand">
      <span class="brand-badge">AYUVDWAR</span>
      <div>
        <h1 class="topbar-title">Super Admin Setup</h1>
        <p class="topbar-subtitle">सुरक्षित शुरुआती Admin अकाउंट सेटअप</p>
      </div>
    </div>
  </header>
  <main class="container">
    <section class="card login-card">
      <h2 class="section-title">पहला Super Admin बनाएँ</h2>
      <p class="section-note">यह एक बार का सेटअप है। अकाउंट बनने के बाद यह प्रक्रिया अपने-आप लॉक हो जाएगी। पासवर्ड और सुरक्षा टोकन केवल इसी सुरक्षित पेज पर भरें—ChatGPT या किसी व्यक्ति को न भेजें।</p>
      <form id="bootstrap-form" novalidate>
        <div class="form-group">
          <label for="admin-name">पूरा नाम / Full name</label>
          <input id="admin-name" name="fullName" type="text" maxlength="100" autocomplete="name" required />
        </div>
        <div class="form-group">
          <label for="admin-mobile">Admin मोबाइल नंबर / Admin ID</label>
          <input id="admin-mobile" name="mobile" type="tel" inputmode="numeric" maxlength="10" autocomplete="username" placeholder="10 अंकों का भारतीय मोबाइल नंबर" required />
        </div>
        <div class="form-group">
          <label for="admin-password">नया पासवर्ड / New password</label>
          <input id="admin-password" name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required />
          <p class="section-note">कम-से-कम 8 अक्षर; कम-से-कम एक English letter और एक number रखें।</p>
        </div>
        <div class="form-group">
          <label for="admin-password-confirm">पासवर्ड दोबारा लिखें / Confirm password</label>
          <input id="admin-password-confirm" name="passwordConfirm" type="password" minlength="8" maxlength="128" autocomplete="new-password" required />
        </div>
        <div class="form-group">
          <label for="bootstrap-token">Setup सुरक्षा टोकन / Bootstrap token</label>
          <input id="bootstrap-token" name="bootstrapToken" type="password" autocomplete="off" required />
          <p class="section-note">यह टोकन Render के backend Environment में ADMIN_BOOTSTRAP_TOKEN के रूप में सेट किया जाता है। इसे पासवर्ड से अलग रखें।</p>
        </div>
        <div id="bootstrap-feedback" class="inline-alert hidden" role="status" aria-live="polite"></div>
        <button id="bootstrap-submit" type="submit" class="btn btn-primary btn-block">Create Super Admin</button>
      </form>
      <div id="bootstrap-success" class="hidden" role="status">
        <h3 class="subsection-title">Super Admin अकाउंट बन गया</h3>
        <p class="section-note">अब सुरक्षा टोकन को Render Environment से हटाएँ और backend को redeploy करें। इसके बाद Admin Login खोलें।</p>
        <a class="btn btn-primary btn-block" href="/admin">Admin Login खोलें</a>
      </div>
      <p class="section-note"><a href="/admin">वापस Admin Login पर जाएँ</a></p>
    </section>
  </main>
</body>
</html>`;

export const ADMIN_BOOTSTRAP_CLIENT_JS = `(() => {
  const form = document.getElementById('bootstrap-form');
  const feedback = document.getElementById('bootstrap-feedback');
  const submit = document.getElementById('bootstrap-submit');
  const success = document.getElementById('bootstrap-success');

  function showMessage(message, isError = true) {
    feedback.textContent = message;
    feedback.classList.remove('hidden', 'inline-alert-error', 'inline-alert-success');
    feedback.classList.add(isError ? 'inline-alert-error' : 'inline-alert-success');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fullName = document.getElementById('admin-name').value.trim();
    const mobile = document.getElementById('admin-mobile').value.trim();
    const password = document.getElementById('admin-password').value;
    const confirm = document.getElementById('admin-password-confirm').value;
    const tokenInput = document.getElementById('bootstrap-token');
    const bootstrapToken = tokenInput.value;

    if (!fullName || !/^[6-9][0-9]{9}$/.test(mobile)) {
      showMessage('कृपया नाम और सही 10 अंकों का भारतीय मोबाइल नंबर भरें।');
      return;
    }
    if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      showMessage('पासवर्ड कम-से-कम 8 अक्षर का हो और उसमें English letter तथा number दोनों हों।');
      return;
    }
    if (password !== confirm) {
      showMessage('दोनों पासवर्ड एक जैसे नहीं हैं।');
      return;
    }
    if (!bootstrapToken || bootstrapToken.length < 32) {
      showMessage('Render में सेट किया गया पूरा सुरक्षा टोकन भरें (कम-से-कम 32 अक्षर)।');
      return;
    }

    submit.disabled = true;
    submit.textContent = 'Creating…';
    feedback.classList.add('hidden');
    try {
      const response = await fetch('/api/v1/admin/bootstrap', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Bootstrap-Token': bootstrapToken
        },
        body: JSON.stringify({ fullName, mobile, password }),
        cache: 'no-store',
        credentials: 'same-origin'
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.success === false || payload.status === 'error') {
        const message = payload && payload.error && payload.error.message
          ? payload.error.message
          : 'Setup पूरा नहीं हुआ। Render Environment में token और backend status जाँचें।';
        throw new Error(message);
      }
      form.reset();
      form.classList.add('hidden');
      success.classList.remove('hidden');
    } catch (error) {
      showMessage(error instanceof Error ? error.message : 'Setup पूरा नहीं हुआ।');
      tokenInput.value = '';
    } finally {
      submit.disabled = false;
      submit.textContent = 'Create Super Admin';
    }
  });
})();`;
