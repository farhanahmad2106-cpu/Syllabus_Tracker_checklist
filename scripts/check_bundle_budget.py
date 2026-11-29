#!/usr/bin/env python3
"""
Bundle Size Budget Enforcement Script (Phase 16 Cycle C & Phase 17 Cycle C).

Enforces the strict JavaScript chunk size budget on the production build output.
Default threshold: 500 kB decimal = 512,000 bytes.
Fails with a non-zero exit code if any individual .js, .mjs, or .cjs chunk >= 512,000 bytes.
"""

import argparse
import os
import sys
from pathlib import Path
from typing import List, Tuple

DEFAULT_MAX_BYTES = 512_000  # 500 kB (512,000 bytes)
VALID_EXTENSIONS = {".js", ".mjs", ".cjs"}


def scan_javascript_chunks(dist_dir: Path) -> List[Tuple[Path, int]]:
    """Recursively discover all JavaScript chunks and their exact byte sizes."""
    chunks: List[Tuple[Path, int]] = []
    for root, _, files in os.walk(dist_dir):
        for fname in files:
            p = Path(root) / fname
            if p.suffix.lower() in VALID_EXTENSIONS:
                chunks.append((p, p.stat().st_size))
    return chunks


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Verify that all production JavaScript chunks are within the configured byte budget."
    )
    parser.add_argument(
        "dist_dir",
        nargs="?",
        default="frontend/dist",
        help="Path to the production build output directory (default: frontend/dist)",
    )
    parser.add_argument(
        "--max-bytes",
        type=int,
        default=DEFAULT_MAX_BYTES,
        help=f"Maximum permitted chunk size in bytes (default: {DEFAULT_MAX_BYTES})",
    )
    args = parser.parse_args()

    dist_path = Path(args.dist_dir).resolve()
    max_bytes = args.max_bytes

    print("=================================================================")
    print("      JavaScript Production Chunk Size Budget Enforcement        ")
    print("=================================================================")
    print(f"Target Directory: {dist_path}")
    print(f"Max Chunk Budget: {max_bytes:,} bytes ({max_bytes / 1024:.2f} KiB / {max_bytes / 1000:.2f} kB)")
    print("-----------------------------------------------------------------")

    # 1. Verify build output directory exists
    if not dist_path.exists() or not dist_path.is_dir():
        print(f"ERROR: Build output directory not found at: {dist_path}")
        print("Please run `npm --prefix frontend run build` before checking budget.")
        return 1

    # 2. Enumerate JavaScript chunks recursively
    chunks = scan_javascript_chunks(dist_path)

    # 3. Verify JavaScript assets are present
    if not chunks:
        print(f"ERROR: No JavaScript chunks (.js, .mjs, .cjs) found under: {dist_path}")
        return 1

    # Sort chunks by size descending
    chunks.sort(key=lambda x: x[1], reverse=True)

    violations: List[Tuple[Path, int]] = []

    print(f"{'Chunk File':<48} {'Size (Bytes)':<14} {'Size (KiB)':<12} {'Status'}")
    print("-" * 82)

    for path, size_bytes in chunks:
        rel_path = path.relative_to(dist_path).as_posix()
        # Truncate long paths for display if needed
        display_name = rel_path if len(rel_path) <= 46 else ("..." + rel_path[-43:])
        size_kib = size_bytes / 1024.0

        if size_bytes >= max_bytes:
            status = "FAIL (EXCEEDED)"
            violations.append((path, size_bytes))
        else:
            status = "PASS"

        print(f"{display_name:<48} {size_bytes:>12,}  {size_kib:>10.2f} KiB  {status}")

    print("-----------------------------------------------------------------")
    print(f"Total Chunks Evaluated: {len(chunks)}")
    print(f"Largest Chunk: {chunks[0][0].name} ({chunks[0][1]:,} bytes / {chunks[0][1] / 1024:.2f} KiB)")

    if violations:
        print("\n=================================================================")
        print(f"BUDGET VIOLATION: {len(violations)} chunk(s) exceeded the {max_bytes:,} byte limit:")
        for v_path, v_size in violations:
            print(f"  - {v_path.relative_to(dist_path)}: {v_size:,} bytes (exceeded by {v_size - max_bytes:,} bytes)")
        print("=================================================================")
        return 1

    print("\nSUCCESS: All JavaScript chunks are strictly within the size budget.")
    print("=================================================================")
    return 0


if __name__ == "__main__":
    sys.exit(main())
