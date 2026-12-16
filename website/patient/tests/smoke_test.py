#!/usr/bin/env python3
"""Dependency-free smoke checks for the static AYUVDWAR patient website."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
HTML_FILE = ROOT / "index.html"
source = HTML_FILE.read_text(encoding="utf-8")


class PageAudit(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.fragments = []
        self.local_assets = []
        self.i18n_keys = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.append(attrs["id"])
        if tag == "a" and attrs.get("href", "").startswith("#"):
            self.fragments.append(attrs["href"][1:])
        if tag in {"img", "script", "link"}:
            key = "src" if tag in {"img", "script"} else "href"
            value = attrs.get(key, "")
            if value and not re.match(r"^(?:[a-z]+:|#|//)", value, re.I):
                self.local_assets.append(value.split("?", 1)[0])
        if attrs.get("data-i18n"):
            self.i18n_keys.append(attrs["data-i18n"])


audit = PageAudit()
audit.feed(source)
errors = []

# Android app download must stay disabled until a production-signed release exists.
for required in ('id="app-download"', 'data-i18n="appDownloadNav"',
                 'data-i18n="appDownloadButton"', 'disabled aria-disabled="true"',
                 "production-signed", "Debug APK"):
    if required not in source:
        errors.append(f"Safe Android download section missing: {required}")

duplicates = sorted({item for item in audit.ids if audit.ids.count(item) > 1})
if duplicates:
    errors.append(f"Duplicate HTML id(s): {', '.join(duplicates)}")

missing_targets = sorted(set(audit.fragments) - set(audit.ids))
if missing_targets:
    errors.append(f"Missing in-page link target(s): {', '.join(missing_targets)}")

for asset in sorted(set(audit.local_assets)):
    if not (ROOT / asset).is_file():
        errors.append(f"Missing local asset: {asset}")

if 'id="main-content"' not in source or 'class="skip-link"' not in source:
    errors.append("Skip-to-content link or main-content target is missing")

# Ensure the Hindi and English dictionaries contain exactly the same keys,
# and every key used by the page has a translation in both languages.
dictionary_match = re.search(r"hi:\{(.*?)\},\s*en:\{(.*?)\}\s*};", source, re.S)
if not dictionary_match:
    errors.append("Could not locate both language dictionaries")
else:
    hi_keys = set(re.findall(r"([A-Za-z][A-Za-z0-9_]*):\s*\"", dictionary_match.group(1)))
    en_keys = set(re.findall(r"([A-Za-z][A-Za-z0-9_]*):\s*\"", dictionary_match.group(2)))
    if hi_keys != en_keys:
        errors.append(
            "Hindi/English translation keys differ: "
            f"missing English={sorted(hi_keys - en_keys)}, "
            f"missing Hindi={sorted(en_keys - hi_keys)}"
        )
    missing_page_keys = sorted(set(audit.i18n_keys) - hi_keys)
    if missing_page_keys:
        errors.append(f"Page text is missing translations: {', '.join(missing_page_keys)}")

if '<html lang="hi">' not in source or '<meta name="viewport"' not in source:
    errors.append("Default document language or responsive viewport metadata is missing")

# User-facing patient pages must use the AYUVDWAR brand; the retained NityaAyu
# domain and internal API hostnames are allowed, but legacy brand copy is not.
for public_page in (HTML_FILE, ROOT / "portal.html", ROOT / "portal.js"):
    page_text = public_page.read_text(encoding="utf-8")
    if "NityaAyu" in page_text or "नित्यायु" in page_text:
        errors.append(f"Legacy visible brand text remains in {public_page.name}")

if re.search(r"<\s*(?:form|input|textarea|select)\b", source, re.I):
    errors.append("The information-only page must not collect patient data or credentials")

if re.search(r"<script\b[^>]*\bsrc=", source, re.I):
    errors.append("Unexpected externally loaded JavaScript found on the static information page")

for match in re.finditer(r"<a\b([^>]*)>", source, re.I):
    attrs = match.group(1)
    if re.search(r"\btarget\s*=\s*['_\"]_blank['_\"]", attrs, re.I) and not re.search(
        r"\brel\s*=\s*['_\"][^'_\"]*noopener", attrs, re.I
    ):
        errors.append("A new-tab link is missing rel=noopener")

for required in ("prefers-reduced-motion", 'e.key==="Escape"', 'aria-expanded', 'id="backToTop"', 'window.scrollY<480', 'translations[lang].topButton'):
    if required not in source:
        errors.append(f"Expected accessibility behavior missing: {required}")

for required in (
    '<meta name="robots" content="index,follow">',
    '<link rel="canonical" href="https://nityaayu.co.in/">',
    '<meta property="og:url" content="https://nityaayu.co.in/">',
    'data-i18n="bookingStatus"',
    'bookingStatus:"अभी वेबसाइट पर ऑनलाइन बुकिंग शुरू नहीं हुई है।"',
    'bookingStatus:"Online bookings are not available on this website yet."',
    '<meta property="og:title"',
    '<meta property="og:description"',
    'role="img" aria-label="AYUVDWAR healthcare emblem"',
    'aria-label="मुख्य मेन्यू खोलें"',
    'Open main menu',
    'aria-hidden="true"',
    '<a class="brand" href="#home" aria-label="आयुव्द्वार होम पेज">',
    '<img class="symbol" src="assets/ayuvdwar-healthcare-mark.svg" alt="">',
):
    if required not in source:
        errors.append(f"Expected metadata or accessible label missing: {required}")


for required_file in ("robots.txt", "sitemap.xml", "DEPLOYMENT.md"):
    if not (ROOT / required_file).is_file():
        errors.append(f"Missing website support file: {required_file}")

readme = (ROOT / "README.md").read_text(encoding="utf-8") if (ROOT / "README.md").is_file() else ""
if "DEPLOYMENT.md" not in readme:
    errors.append("README does not link to the deployment guide")

if (ROOT / "DEPLOYMENT.md").is_file():
    deployment = (ROOT / "DEPLOYMENT.md").read_text(encoding="utf-8")
    for required in (
        "GoDaddy DNS",
        "Do not guess or reuse DNS values",
        "HTTPS",
        "patient data",
        "without the owner's approval",
        "manual deployment",
    ):
        if required.lower() not in deployment.lower():
            errors.append(f"Deployment guide is missing safeguard: {required}")

if (ROOT / "robots.txt").is_file():
    robots = (ROOT / "robots.txt").read_text(encoding="utf-8")
    if "Sitemap: https://nityaayu.co.in/sitemap.xml" not in robots:
        errors.append("robots.txt does not reference the canonical sitemap")

if (ROOT / "sitemap.xml").is_file():
    sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
    if "<loc>https://nityaayu.co.in/</loc>" not in sitemap:
        errors.append("sitemap.xml does not contain the canonical homepage URL")


# Keep public publishing manual-only and scoped to the static patient site.
pages_workflow = ROOT.parents[1] / ".github" / "workflows" / "patient-website-pages.yml"
if not pages_workflow.is_file():
    errors.append("Manual GitHub Pages deployment workflow is missing")
else:
    workflow = pages_workflow.read_text(encoding="utf-8")
    if "workflow_dispatch:" not in workflow:
        errors.append("GitHub Pages workflow must require a manual trigger")
    if re.search(r"(?m)^\s*(?:push|pull_request):", workflow):
        errors.append("GitHub Pages workflow must not deploy automatically on push or pull request")
    if "path: website/patient" not in workflow:
        errors.append("GitHub Pages workflow must publish only website/patient")
    if "actions/deploy-pages@" not in workflow:
        errors.append("GitHub Pages deployment action is missing")


# The patient portal stays fail-closed until the exact HTTPS production API is configured.
portal_file = ROOT / "portal.html"
if not portal_file.is_file():
    errors.append("Patient portal page is missing")
else:
    portal = portal_file.read_text(encoding="utf-8")
    for required in ('id="loginMobile"', 'id="loginPassword"', 'id="fullName"',
                     'id="signupMobile"', 'id="signupPassword"', 'id="loginButton"',
                     'id="signupButton"', 'id="language"', 'api-config.js', 'portal.js'):
        if required not in portal:
            errors.append(f"Patient portal control or script missing: {required}")
    if not re.search(r'<input[^>]+id="loginMobile"[^>]+disabled', portal):
        errors.append("Login mobile input must be disabled by default")
    if not re.search(r'<input[^>]+id="signupMobile"[^>]+disabled', portal):
        errors.append("Signup mobile input must be disabled by default")

api_config_file = ROOT / "api-config.js"
portal_script_file = ROOT / "portal.js"
if not api_config_file.is_file() or not portal_script_file.is_file():
    errors.append("Patient portal API configuration or script is missing")
else:
    api_config = api_config_file.read_text(encoding="utf-8")
    portal_script = portal_script_file.read_text(encoding="utf-8")
    if 'apiBaseUrl: ""' not in api_config:
        errors.append("Patient API URL must remain empty until HTTPS backend is deployed")
    if "const ready = false;" not in portal_script:
        errors.append("Legacy patient preview must remain permanently disabled until secure reimplementation")
    for required in ('credentials: "omit"', '"/api/v1/auth/login"', '"/api/v1/auth/register"',
                     'Authorization = "Bearer " + accessToken'):
        if required not in portal_script:
            errors.append(f"Patient portal security or API integration check missing: {required}")
    if "localStorage" in portal_script or "sessionStorage" in portal_script:
        errors.append("Patient access token must not be persisted in browser storage")
    # The separate static portal is intentionally not the secure-refresh client.
    # Keep it disabled until it is reimplemented and browser-tested against the same-origin API.
    if 'credentials: "omit"' not in portal_script:
        errors.append("Legacy patient preview must remain explicitly isolated from browser cookies")
    if "nityaayu_refresh" in portal_script or "/api/v1/auth/refresh" in portal_script:
        errors.append("Do not partially enable refresh-token handling in the legacy patient preview")

    integration_doc = ROOT / "API_INTEGRATION.md"
    if not integration_doc.is_file():
        errors.append("Patient API integration security reference is missing")
    else:
        integration = integration_doc.read_text(encoding="utf-8")
        for required in ("nityaayu_session", "nityaayu_csrf", "nityaayu_refresh",
                         "POST /api/v1/auth/refresh", "X-CSRF-Token",
                         'credentials: "omit"', "Android continues using the bearer-token contract"):
            if required not in integration:
                errors.append(f"API integration guide is missing secure-session detail: {required}")
        if "feature/legal-policy-review-dec-2026" in integration:
            errors.append("API integration guide contains a stale source-branch reference")

    for required in ('"/api/v1/patient/marketplace/catalog"',
                     '"/api/v1/patient/marketplace/consent"',
                     '"/api/v1/patient/marketplace/bookings"',
                     'idempotencyKey: crypto.randomUUID()',
                     'marketplaceConsent', 'availableSlots', 'renderBookings'):
        if required not in portal_script and required not in portal:
            errors.append(f"Patient marketplace integration check missing: {required}")
    for required in ('id="marketplacePanel"', 'id="marketplaceConsent"',
                     'id="catalogGrid"', 'id="bookingsList"', 'id="bookingAddress"'):
        if required not in portal:
            errors.append(f"Patient booking UI control missing: {required}")

if errors:
    print("AYUVDWAR website smoke test: FAIL")
    for error in errors:
        print(f"- {error}")
    sys.exit(1)

print("AYUVDWAR website smoke test: PASS")
print(f"- {len(audit.ids)} unique element IDs")
print(f"- {len(set(audit.i18n_keys))} bilingual text keys")
print(f"- {len(set(audit.local_assets))} local assets checked")
print(f"- {len(set(audit.fragments))} in-page navigation targets checked")
print("- deployment guide and release safeguards checked")
