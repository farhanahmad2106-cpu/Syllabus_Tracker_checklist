#!/usr/bin/env python3
"""
Keystore Base64 Encoding Helper Script (Phase 18 Cycle A).

Encodes a local Android keystore (.jks or .keystore) into a single-line
Base64 string suitable for the GitHub Actions Secret:
  ANDROID_KEYSTORE_BASE64

Usage:
  python scripts/generate_keystore_base64.py --file <path-to-keystore>
  python scripts/generate_keystore_base64.py --file <path-to-keystore> --output <path-to-txt>
"""

import argparse
import base64
import os
import sys
from pathlib import Path


def encode_keystore_file(keystore_path: Path) -> str:
    """
    Reads keystore bytes from disk and returns a single-line Base64 ASCII string.
    Raises ValueError or OSError on invalid file conditions.
    """
    if not keystore_path.exists():
        raise FileNotFoundError(f"Keystore file not found at: {keystore_path}")

    if not keystore_path.is_file():
        raise ValueError(f"Specified path is not a file: {keystore_path}")

    file_size = keystore_path.stat().st_size
    if file_size == 0:
        raise ValueError(f"Keystore file is empty (0 bytes): {keystore_path}")

    try:
        with open(keystore_path, "rb") as f:
            raw_bytes = f.read()
    except Exception as e:
        raise OSError(f"Failed to read keystore file '{keystore_path}': {e}") from e

    encoded_str = base64.b64encode(raw_bytes).decode("ascii")
    return encoded_str


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Encode an Android .jks keystore to a single-line Base64 string for GitHub Actions Secrets."
    )
    parser.add_argument(
        "-f",
        "--file",
        required=True,
        type=str,
        help="Path to the Android .jks or .keystore file to encode.",
    )
    parser.add_argument(
        "-o",
        "--output",
        required=False,
        type=str,
        default=None,
        help="Optional file path to write the Base64 output to. If omitted, prints to stdout.",
    )

    args = parser.parse_args()
    keystore_path = Path(args.file).resolve()

    try:
        b64_output = encode_keystore_file(keystore_path)
    except Exception as err:
        print(f"[ERROR] {err}", file=sys.stderr)
        return 1

    if args.output:
        out_path = Path(args.output).resolve()
        try:
            out_path.parent.mkdir(parents=True, exist_ok=True)
            with open(out_path, "w", encoding="utf-8") as out_f:
                out_f.write(b64_output + "\n")
            print(f"[SUCCESS] Base64 encoded keystore written to: {out_path}", file=sys.stderr)
        except Exception as write_err:
            print(f"[ERROR] Failed to write Base64 output to '{out_path}': {write_err}", file=sys.stderr)
            return 1
    else:
        # Output exactly one line to stdout for pipeline/clipboard use
        sys.stdout.write(b64_output + "\n")
        sys.stdout.flush()

    return 0


if __name__ == "__main__":
    sys.exit(main())
