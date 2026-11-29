#!/usr/bin/env python3
"""
Release Secrets Preflight Validation Script (Phase 18 Cycle A).

Validates required GitHub Actions Secrets for Android release signing:
  - ANDROID_KEYSTORE_BASE64
  - ANDROID_KEYSTORE_PASSWORD
  - ANDROID_KEY_ALIAS
  - ANDROID_KEY_PASSWORD

Security invariants:
  - Never prints secret values, passwords, aliases, or decoded bytes.
  - Never writes decoded keystore data to disk.
  - Exits with code 1 and actionable error messages on failure.
"""

import base64
import os
import sys
from typing import Dict, List, Optional

REQUIRED_SECRET_KEYS = [
    "ANDROID_KEYSTORE_BASE64",
    "ANDROID_KEYSTORE_PASSWORD",
    "ANDROID_KEY_ALIAS",
    "ANDROID_KEY_PASSWORD",
]

SETUP_INSTRUCTIONS = (
    "Setup Instructions:\n"
    "  Configure the missing or invalid secrets in your GitHub repository:\n"
    "  Repository -> Settings -> Secrets and variables -> Actions\n"
    "  Add repository secrets for:\n"
    "    - ANDROID_KEYSTORE_BASE64   (Base64-encoded .jks keystore)\n"
    "    - ANDROID_KEYSTORE_PASSWORD (Keystore password)\n"
    "    - ANDROID_KEY_ALIAS         (Signing key alias)\n"
    "    - ANDROID_KEY_PASSWORD      (Signing key password)"
)


def validate_release_secrets(env: Optional[Dict[str, str]] = None) -> List[str]:
    """
    Validate presence, non-emptiness, and keystore Base64 validity.
    Returns a list of human-readable error messages (empty if valid).
    NEVER includes actual secret values or decoded data in returned errors.
    """
    target_env = os.environ if env is None else env
    errors: List[str] = []

    # 1. Check presence and non-emptiness for all required variables
    for key in REQUIRED_SECRET_KEYS:
        if key not in target_env:
            errors.append(f"Missing required environment variable: '{key}'")
        elif not target_env[key] or not target_env[key].strip():
            errors.append(f"Required environment variable '{key}' is empty or whitespace-only")

    # 2. Check ANDROID_KEYSTORE_BASE64 formatting and decodability if present
    b64_val = target_env.get("ANDROID_KEYSTORE_BASE64")
    if b64_val and b64_val.strip():
        try:
            # Strip whitespace/newlines before validating Base64
            cleaned_b64 = b64_val.strip()
            decoded_bytes = base64.b64decode(cleaned_b64.encode("ascii"), validate=True)
            if len(decoded_bytes) == 0:
                errors.append(
                    "Decoded 'ANDROID_KEYSTORE_BASE64' resulted in 0 bytes (empty keystore)."
                )
        except Exception:
            errors.append(
                "Environment variable 'ANDROID_KEYSTORE_BASE64' is not valid Base64 data."
            )

    return errors


def main() -> int:
    print("=================================================================")
    print("        Android Release Signing Secrets Preflight Check          ")
    print("=================================================================")

    errors = validate_release_secrets()

    if errors:
        print("\n[ERROR] Release secret validation failed with the following issues:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        print("\n" + SETUP_INSTRUCTIONS, file=sys.stderr)
        print("=================================================================", file=sys.stderr)
        return 1

    print("[SUCCESS] All required Android release signing secrets are present and valid.")
    print("=================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
