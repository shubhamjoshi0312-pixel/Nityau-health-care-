#!/usr/bin/env python3
"""Free preflight: fail if private signing material is tracked by Git."""
from pathlib import Path
import subprocess
import sys

BLOCKED_SUFFIXES = {".jks", ".keystore", ".p12", ".pfx", ".mobileprovision"}
BLOCKED_NAMES = {"id_rsa", "id_ed25519", "upload-key.pem", "release-key.pem"}
SAFE_ENV_NAMES = {".env.example", ".env.sample", ".env.template"}

def tracked_files():
    result = subprocess.run(
        ["git", "ls-files", "-z"], check=True, capture_output=True
    )
    return [Path(p.decode("utf-8", "surrogateescape"))
            for p in result.stdout.split(b"\0") if p]

def main():
    problems = []
    for path in tracked_files():
        name = path.name.lower()
        if path.suffix.lower() in BLOCKED_SUFFIXES or name in BLOCKED_NAMES:
            problems.append((str(path), "signing/credential file is tracked"))
            continue
        if (name.startswith(".env") and name not in SAFE_ENV_NAMES):
            problems.append((str(path), "environment file is tracked"))
            continue
        if name == "gradle.properties" and "gradle/wrapper" not in path.as_posix():
            problems.append((str(path), "local Gradle properties file is tracked"))
            continue
        try:
            data = path.read_bytes()
        except OSError:
            continue
        if b"-----BEGIN PRIVATE KEY-----" in data or b"-----BEGIN RSA PRIVATE KEY-----" in data:
            problems.append((str(path), "private-key material detected"))
    if problems:
        print("Release secret preflight FAILED:")
        for filename, reason in problems:
            print(f"- {filename}: {reason}")
        print("Remove private material from Git and rotate any exposed credential.")
        return 1
    print("Release secret preflight passed: no tracked signing files or private-key blocks found.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
