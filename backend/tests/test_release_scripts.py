"""
Automated Regression Tests for Android Release Scripts and CI/CD Release Workflow (Phase 18 Cycle A).

Tests coverage:
  1. scripts/verify_release_secrets.py (Preflight validation, security sanitization, Base64 checks)
  2. scripts/generate_keystore_base64.py (Keystore encoding, error handling, output isolation)
  3. .github/workflows/release-android.yml (YAML validation, triggers, permissions, secrets, cleanup guard)
"""

import base64
import os
import subprocess
import sys
from pathlib import Path
import pytest
import yaml

from scripts.verify_release_secrets import (
    REQUIRED_SECRET_KEYS,
    SETUP_INSTRUCTIONS,
    validate_release_secrets,
)
from scripts.generate_keystore_base64 import (
    encode_keystore_file,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
WORKFLOW_PATH = REPO_ROOT / ".github" / "workflows" / "release-android.yml"


# =============================================================================
# 1. Tests for scripts/verify_release_secrets.py
# =============================================================================

class TestVerifyReleaseSecrets:
    """Validates secret preflight logic and zero-leakage security constraints."""

    @pytest.fixture
    def valid_env(self) -> dict:
        dummy_keystore_bytes = b"dummy keystore payload data 12345"
        dummy_base64 = base64.b64encode(dummy_keystore_bytes).decode("ascii")
        return {
            "ANDROID_KEYSTORE_BASE64": dummy_base64,
            "ANDROID_KEYSTORE_PASSWORD": "dummy_keystore_secret_pass_123",
            "ANDROID_KEY_ALIAS": "dummy_key_alias_xyz",
            "ANDROID_KEY_PASSWORD": "dummy_key_secret_pass_456",
        }

    def test_all_secrets_present_and_valid(self, valid_env: dict):
        errors = validate_release_secrets(valid_env)
        assert errors == [], f"Expected zero validation errors, got: {errors}"

    @pytest.mark.parametrize("missing_key", REQUIRED_SECRET_KEYS)
    def test_missing_individual_secret(self, valid_env: dict, missing_key: str):
        env = valid_env.copy()
        del env[missing_key]
        errors = validate_release_secrets(env)
        assert any(missing_key in err and "Missing" in err for err in errors), (
            f"Expected error mentioning missing key '{missing_key}', got: {errors}"
        )

    @pytest.mark.parametrize("empty_key", REQUIRED_SECRET_KEYS)
    def test_empty_or_whitespace_secret(self, valid_env: dict, empty_key: str):
        for empty_val in ["", "   ", "\t\n"]:
            env = valid_env.copy()
            env[empty_key] = empty_val
            errors = validate_release_secrets(env)
            assert any(empty_key in err and "empty" in err for err in errors), (
                f"Expected error for empty '{empty_key}', got: {errors}"
            )

    def test_invalid_base64_keystore(self, valid_env: dict):
        env = valid_env.copy()
        env["ANDROID_KEYSTORE_BASE64"] = "This is not valid base64!!!@#$%"
        errors = validate_release_secrets(env)
        assert any("not valid Base64" in err for err in errors), (
            f"Expected Base64 format error, got: {errors}"
        )

    def test_empty_decoded_keystore(self, valid_env: dict):
        env = valid_env.copy()
        env["ANDROID_KEYSTORE_BASE64"] = base64.b64encode(b"").decode("ascii")
        errors = validate_release_secrets(env)
        assert any("0 bytes" in err or "empty" in err for err in errors), (
            f"Expected empty decoded error, got: {errors}"
        )

    def test_cli_execution_success(self, valid_env: dict):
        cmd = [sys.executable, str(SCRIPTS_DIR / "verify_release_secrets.py")]
        proc = subprocess.run(cmd, env={**os.environ, **valid_env}, capture_output=True, text=True)
        assert proc.returncode == 0
        assert "All required Android release signing secrets are present and valid" in proc.stdout

    def test_cli_execution_failure_zero_leakage(self, valid_env: dict):
        # Set invalid values with distinctive secret strings to ensure they NEVER leak to stderr/stdout
        secret_pass = "SUPER_SECRET_KEYSTORE_PASS_NEVER_LEAK"
        secret_alias = "SECRET_KEY_ALIAS_XYZ"
        env = valid_env.copy()
        env["ANDROID_KEYSTORE_PASSWORD"] = secret_pass
        env["ANDROID_KEY_ALIAS"] = secret_alias
        env["ANDROID_KEYSTORE_BASE64"] = "invalid_base64_content!!!"

        cmd = [sys.executable, str(SCRIPTS_DIR / "verify_release_secrets.py")]
        proc = subprocess.run(cmd, env={**os.environ, **env}, capture_output=True, text=True)
        assert proc.returncode == 1

        combined_output = proc.stdout + proc.stderr
        # Verify secrets are NOT leaked in output
        assert secret_pass not in combined_output, "Keystore password leaked in output!"
        assert secret_alias not in combined_output, "Key alias leaked in output!"
        # Verify instructions are present
        assert "Repository -> Settings -> Secrets and variables -> Actions" in combined_output


# =============================================================================
# 2. Tests for scripts/generate_keystore_base64.py
# =============================================================================

class TestGenerateKeystoreBase64:
    """Validates keystore Base64 encoding and output isolation."""

    def test_encode_valid_keystore_file(self, tmp_path: Path):
        test_bytes = b"\x00\x01\x02\x03\x04AndroidKeystoreMockData\xff\xfe"
        ks_file = tmp_path / "test.jks"
        ks_file.write_bytes(test_bytes)

        encoded = encode_keystore_file(ks_file)
        expected = base64.b64encode(test_bytes).decode("ascii")

        assert encoded == expected
        assert "\n" not in encoded
        # Verify original file untouched
        assert ks_file.read_bytes() == test_bytes

    def test_encode_empty_file_rejected(self, tmp_path: Path):
        empty_file = tmp_path / "empty.jks"
        empty_file.write_bytes(b"")

        with pytest.raises(ValueError, match="empty \\(0 bytes\\)"):
            encode_keystore_file(empty_file)

    def test_encode_missing_file_rejected(self, tmp_path: Path):
        missing_file = tmp_path / "nonexistent.jks"
        with pytest.raises(FileNotFoundError):
            encode_keystore_file(missing_file)

    def test_encode_directory_rejected(self, tmp_path: Path):
        sub_dir = tmp_path / "not_a_file"
        sub_dir.mkdir()
        with pytest.raises(ValueError, match="not a file"):
            encode_keystore_file(sub_dir)

    def test_cli_stdout_mode(self, tmp_path: Path):
        test_bytes = b"sample mock keystore bytes for cli test 98765"
        ks_file = tmp_path / "cli_test.jks"
        ks_file.write_bytes(test_bytes)

        cmd = [
            sys.executable,
            str(SCRIPTS_DIR / "generate_keystore_base64.py"),
            "--file",
            str(ks_file),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        assert proc.returncode == 0

        expected_b64 = base64.b64encode(test_bytes).decode("ascii")
        assert proc.stdout.strip() == expected_b64
        # Stdout must contain exactly one line
        assert proc.stdout.count("\n") == 1

    def test_cli_output_file_mode(self, tmp_path: Path):
        test_bytes = b"sample mock keystore for output file mode"
        ks_file = tmp_path / "file_mode.jks"
        ks_file.write_bytes(test_bytes)
        out_txt = tmp_path / "output_secret.txt"

        cmd = [
            sys.executable,
            str(SCRIPTS_DIR / "generate_keystore_base64.py"),
            "--file",
            str(ks_file),
            "--output",
            str(out_txt),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        assert proc.returncode == 0
        assert out_txt.exists()

        expected_b64 = base64.b64encode(test_bytes).decode("ascii")
        assert out_txt.read_text(encoding="utf-8").strip() == expected_b64

    def test_cli_missing_file_fails_cleanly(self, tmp_path: Path):
        missing_file = tmp_path / "does_not_exist.jks"
        cmd = [
            sys.executable,
            str(SCRIPTS_DIR / "generate_keystore_base64.py"),
            "--file",
            str(missing_file),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        assert proc.returncode == 1
        assert "not found" in proc.stderr


# =============================================================================
# 3. Tests for .github/workflows/release-android.yml
# =============================================================================

class TestReleaseAndroidWorkflow:
    """Validates GitHub Actions release workflow structure, triggers, permissions, and security."""

    @pytest.fixture
    def workflow_yaml(self) -> dict:
        assert WORKFLOW_PATH.exists(), f"Workflow not found at {WORKFLOW_PATH}"
        content = WORKFLOW_PATH.read_text(encoding="utf-8")
        parsed = yaml.safe_load(content)
        assert isinstance(parsed, dict), "Parsed workflow YAML must be a dict"
        return parsed

    def test_workflow_triggers(self, workflow_yaml: dict):
        triggers = workflow_yaml.get("on") or workflow_yaml.get(True)
        assert triggers is not None, "Workflow missing 'on' triggers"

        # Check tag trigger
        push_trigger = triggers.get("push", {})
        tags = push_trigger.get("tags", [])
        assert "v*.*.*" in tags, "Workflow must trigger on 'v*.*.*' tags"

        # Check workflow_dispatch trigger
        dispatch_trigger = triggers.get("workflow_dispatch", {})
        assert dispatch_trigger is not None, "Workflow must support workflow_dispatch"
        inputs = dispatch_trigger.get("inputs", {})
        assert "release_tag" in inputs, "workflow_dispatch must support 'release_tag' input"

    def test_workflow_permissions_least_privilege(self, workflow_yaml: dict):
        perms = workflow_yaml.get("permissions", {})
        assert perms.get("contents") == "write", "Workflow requires 'contents: write' for release"
        # Verify no unnecessary elevated permissions
        assert "actions" not in perms or perms["actions"] != "write"
        assert "packages" not in perms or perms["packages"] != "write"
        assert "pull-requests" not in perms or perms["pull-requests"] != "write"

    def test_workflow_concurrency_configured(self, workflow_yaml: dict):
        concurrency = workflow_yaml.get("concurrency")
        assert concurrency is not None, "Workflow must configure concurrency"
        assert "release-android-" in str(concurrency), "Concurrency group must be tag-specific"

    def test_workflow_steps_structure(self, workflow_yaml: dict):
        raw_text = WORKFLOW_PATH.read_text(encoding="utf-8")

        # 1. Secret references
        for secret_name in REQUIRED_SECRET_KEYS:
            assert f"secrets.{secret_name}" in raw_text, f"Workflow must reference secrets.{secret_name}"

        # 2. Artifact naming
        assert "SyllabusTracker-${{ env.RELEASE_TAG }}-release.apk" in raw_text
        assert "SyllabusTracker-${{ env.RELEASE_TAG }}-release.aab" in raw_text
        assert "SHA256SUMS.txt" in raw_text

        # 3. Always cleanup step
        assert "if: always()" in raw_text, "Workflow must have cleanup with 'if: always()'"
        assert "syllabus-release-key.jks" in raw_text, "Cleanup must target ephemeral keystore"

        # 4. Production API fallback
        assert "https://syllabustrackerchecklist-production.up.railway.app/api" in raw_text

        # 5. Branch execution guard
        assert "Cannot publish a release from branch" in raw_text

        # 6. Bundle budget check
        assert "check_bundle_budget.py" in raw_text
