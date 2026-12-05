#!/usr/bin/env python3
"""Dependency-free smoke checks for the static NityaAyu patient website."""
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

for key in sorted(set(audit.i18n_keys)):
    occurrences = len(re.findall(rf"\b{re.escape(key)}\s*:", source))
    if occurrences < 2:
        errors.append(f"Translation key '{key}' is not present in both language dictionaries")

for required in ("prefers-reduced-motion", 'e.key==="Escape"', 'aria-expanded'):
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
    'role="img" aria-label="NityaAyu healthcare emblem"',
    'aria-label="मुख्य मेन्यू खोलें"',
    'Open main menu',
    'aria-hidden="true"',
    '<a class="brand" href="#home" aria-label="नित्यायु होम पेज">',
    '<img class="symbol" src="assets/nityaayu-healthcare-mark.svg" alt="">',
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
        "pull request must be reviewed and merged",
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


if errors:
    print("NityaAyu website smoke test: FAIL")
    for error in errors:
        print(f"- {error}")
    sys.exit(1)

print("NityaAyu website smoke test: PASS")
print(f"- {len(audit.ids)} unique element IDs")
print(f"- {len(set(audit.i18n_keys))} bilingual text keys")
print(f"- {len(set(audit.local_assets))} local assets checked")
print(f"- {len(set(audit.fragments))} in-page navigation targets checked")
print("- deployment guide and release safeguards checked")
