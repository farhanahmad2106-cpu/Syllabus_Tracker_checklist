"""Comprehensive Backend Test Suite for Phase 21 — Cycle B:
Anki (.apkg) & CSV Flashcard Deck Export.

Covers:
1. CSV generation: header order, UTF-8 BOM, quoting, multiline, Unicode, formula injection
   protection (`=`, `+`, `-`, `@`, whitespace/control prefixes), neutral null SM-2 cells.
2. Genuine Anki 2.1 `.apkg` generation: ZIP integrity (`testzip()`), `collection.anki2` + `media`
   manifest, SQLite `PRAGMA integrity_check`, schema `ver=11`, 5 tables, 7 indexes,
   `Syllabus Tracker Basic` note type & Card 1 template, deck naming (`::`), tags, HTML XSS
   escaping, Unicode, informational SM-2 metadata, new-card state & empty `revlog`.
3. Hierarchical scope filtering: entire syllabus, Tier-3 Subject, Tier-4 Module, rejection of
   unsupported tiers (Year, Semester, Subtopic), nonexistent nodes, and cross-syllabus nodes.
4. Canonical elective exclusion: `mandatory` & `selected` included; `excluded`, `pending`,
   and `is_enrolled=False` strictly excluded without deleting source DB records.
5. Multi-tenant security: owner allowed, cross-user returns 404, `AUTH_REQUIRED` returns 401,
   client-supplied `user_id` ignored, no SQL/path/token leakage in sanitized 500s.
6. Strictly read-only execution: StudyFlashcard, RevisionSchedule, LeafCompletion, hierarchy untouched.
7. Bounded resource limits & cleanup: 422 empty deck, 413 oversized deck/field/payload,
   connection closure & sanitized 500 on ZIP/SQLite failure.
"""

from __future__ import annotations

import csv
from datetime import date, datetime, timezone
import hashlib
import io
import json
import sqlite3
from unittest.mock import patch
import zipfile

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select

from backend.app.config import settings
from backend.app.database import (
    create_study_flashcard,
    get_completed_leaf_ids,
    save_syllabus,
    update_leaf_completion,
    upsert_google_user,
)
from backend.app.models import (
    LeafCompletionRecord,
    RevisionSchedule,
    StudyFlashcard,
    SyllabusRecord,
)
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    Semester,
    Subject,
    Subtopic,
)
from backend.app.services.anki_export import (
    ANKI_COLLECTION_SCHEMA_VERSION,
    ANKI_FIELD_SEPARATOR,
    ANKI_NOTE_TYPE_NAME,
    CSV_HEADERS,
    EmptyFlashcardExportError,
    FlashcardExportIntegrityError,
    FlashcardExportScopeError,
    FlashcardExportTooLargeError,
    export_flashcards_apkg,
    export_flashcards_csv,
    get_exportable_flashcards,
    sanitize_csv_cell,
)
from backend.app.services.auth_service import create_session_jwt


def make_flashcard_export_syllabus(syllabus_id: str = "syl_anki_b") -> HierarchicalSyllabus:
    """Create a 5-tier syllabus with mandatory, selected, pending, excluded, and unenrolled subjects."""
    # Mandatory Subject 1: Computer Science (2 modules, 3 leaves)
    leaf_arr = Subtopic(
        id="leaf_arr",
        title="Arrays & Linked Lists",
        source_text="Contiguous memory arrays and linked nodes.",
        order_index=0,
    )
    leaf_tree = Subtopic(
        id="leaf_tree",
        title="Balanced Trees",
        source_text="AVL and Red-Black trees maintain logarithmic height.",
        order_index=1,
    )
    mod_ds = Module(
        id="mod_ds",
        module_number="Module 1",
        title="Data Structures",
        topics=[leaf_arr, leaf_tree],
        order_index=0,
    )

    leaf_graph = Subtopic(
        id="leaf_graph",
        title="Graph Traversal",
        source_text="BFS and DFS explore vertices in O(V+E).",
        order_index=0,
    )
    mod_algo = Module(
        id="mod_algo",
        module_number="Module 2",
        title="Graph Algorithms",
        topics=[leaf_graph],
        order_index=1,
    )

    subj_cs = Subject(
        id="subj_cs",
        code="CS201",
        title="Computer Science",
        is_elective=False,
        is_enrolled=True,
        enrollment_status="mandatory",
        modules=[mod_ds, mod_algo],
        order_index=0,
    )

    # Selected Elective Subject 2: Distributed Systems (enrolled)
    leaf_raft = Subtopic(
        id="leaf_raft",
        title="Raft Consensus",
        source_text="Leader election and log replication.",
        order_index=0,
    )
    mod_dist = Module(
        id="mod_dist",
        module_number="Module 1",
        title="Consensus Protocols",
        topics=[leaf_raft],
        order_index=0,
    )
    subj_dist = Subject(
        id="subj_dist",
        code="CS410",
        title="Distributed Systems",
        is_elective=True,
        is_enrolled=True,
        enrollment_status="selected",
        modules=[mod_dist],
        order_index=1,
    )

    # Excluded Elective Subject 3 (must be excluded)
    leaf_excl = Subtopic(
        id="leaf_excl",
        title="Excluded Compiler Theory",
        source_text="LR(1) parser construction.",
        order_index=0,
    )
    mod_excl = Module(
        id="mod_excl",
        title="Parsing",
        topics=[leaf_excl],
        order_index=0,
    )
    subj_excl = Subject(
        id="subj_excl",
        code="CS499",
        title="Compiler Design",
        is_elective=True,
        is_enrolled=False,
        enrollment_status="excluded",
        modules=[mod_excl],
        order_index=2,
    )

    # Pending Elective Subject 4 (stale is_enrolled=True, but status='pending' -> excluded!)
    leaf_pend = Subtopic(
        id="leaf_pend",
        title="Pending Quantum Circuits",
        source_text="Qubit superposition gates.",
        order_index=0,
    )
    mod_pend = Module(
        id="mod_pend",
        title="Quantum Computing",
        topics=[leaf_pend],
        order_index=0,
    )
    subj_pend = Subject(
        id="subj_pend",
        code="CS488",
        title="Quantum Basics",
        is_elective=True,
        is_enrolled=True,
        enrollment_status="pending",
        modules=[mod_pend],
        order_index=3,
    )

    # Unenrolled legacy Subject 5 (is_enrolled=False)
    leaf_unenrolled = Subtopic(
        id="leaf_unenrolled",
        title="Unenrolled Graphics",
        source_text="Ray tracing pipeline.",
        order_index=0,
    )
    subj_unenrolled = Subject(
        id="subj_unenrolled",
        code="CS477",
        title="Computer Graphics",
        is_elective=True,
        is_enrolled=False,
        enrollment_status="excluded",
        modules=[Module(id="mod_gfx", title="Rendering", topics=[leaf_unenrolled], order_index=0)],
        order_index=4,
    )

    sem1 = Semester(
        id="sem_1",
        title="Semester 1",
        semester_number=1,
        subjects=[subj_cs, subj_dist, subj_excl, subj_pend, subj_unenrolled],
        order_index=0,
    )
    yr1 = AcademicYear(id="yr_1", title="Year 1", semesters=[sem1], order_index=0)

    return HierarchicalSyllabus(
        id=syllabus_id,
        title="B.Tech Honors CS",
        source_filename="btech_cs.pdf",
        schema_version=2,
        years=[yr1],
    )


def seed_flashcard_export_data(db_session, syllabus_id: str = "syl_anki_b", user_id: str | None = None):
    """Persist syllabus, flashcards across enrolled & excluded subjects, completions, and SM-2 schedules."""
    syl = make_flashcard_export_syllabus(syllabus_id)
    save_syllabus(db_session, syl, user_id=user_id)

    now = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)

    cards = [
        StudyFlashcard(
            syllabus_id=syllabus_id,
            leaf_id="leaf_arr",
            front_question='What is O(1) access, and why "contiguous" matters?',
            back_answer="Line 1: Constant-time indexing.\nLine 2: Cache-friendly memory layout <script>alert(1)</script>.",
            citation_label="CS201 > Data Structures (p. 4)",
            source_quote="Contiguous memory arrays",
            source_type="official_syllabus",
            created_by="ai_grounded",
            created_at=now,
            updated_at=now,
        ),
        StudyFlashcard(
            syllabus_id=syllabus_id,
            leaf_id="leaf_tree",
            front_question="Unicode check: αβγ — 日本語 — العربية AVL rotation?",
            back_answer="Balances height to O(log n) using LL, RR, LR, RL rotations.",
            citation_label="CS201 > Data Structures (p. 7)",
            source_quote="AVL and Red-Black trees",
            source_type="official_syllabus",
            created_by="ai_grounded",
            created_at=now,
            updated_at=now,
        ),
        StudyFlashcard(
            syllabus_id=syllabus_id,
            leaf_id="leaf_graph",
            front_question="=HYPERLINK(\"http://evil.example\",\"Click\")",
            back_answer="\t+CMD|'/C calc'!A0",
            citation_label="CS201 > Graph Algorithms",
            source_quote="BFS and DFS explore vertices",
            source_type="personal_note",
            created_by="manual",
            created_at=now,
            updated_at=now,
        ),
        StudyFlashcard(
            syllabus_id=syllabus_id,
            leaf_id="leaf_raft",
            front_question="How does Raft ensure leader safety?",
            back_answer="Term numbers + majority quorum votes.",
            citation_label="CS410 > Consensus Protocols",
            source_quote="Leader election and log replication",
            source_type="official_syllabus",
            created_by="deterministic_fallback",
            created_at=now,
            updated_at=now,
        ),
        # Excluded / pending / unenrolled cards that MUST NOT be exported
        StudyFlashcard(
            syllabus_id=syllabus_id,
            leaf_id="leaf_excl",
            front_question="EXCLUDED_CARD_COMPILER",
            back_answer="Must never appear in export.",
            citation_label="CS499",
            source_quote="LR(1)",
            source_type="official_syllabus",
            created_by="ai_grounded",
            created_at=now,
            updated_at=now,
        ),
        StudyFlashcard(
            syllabus_id=syllabus_id,
            leaf_id="leaf_pend",
            front_question="PENDING_CARD_QUANTUM",
            back_answer="Must never appear in export.",
            citation_label="CS488",
            source_quote="Qubit",
            source_type="official_syllabus",
            created_by="ai_grounded",
            created_at=now,
            updated_at=now,
        ),
        StudyFlashcard(
            syllabus_id=syllabus_id,
            leaf_id="leaf_unenrolled",
            front_question="UNENROLLED_CARD_GFX",
            back_answer="Must never appear in export.",
            citation_label="CS477",
            source_quote="Ray tracing",
            source_type="official_syllabus",
            created_by="ai_grounded",
            created_at=now,
            updated_at=now,
        ),
    ]
    for c in cards:
        create_study_flashcard(db_session, c)

    # Seed SM-2 schedule for leaf_arr and leaf_raft (leave leaf_tree & leaf_graph unreviewed!)
    db_session.add(
        RevisionSchedule(
            syllabus_id=syllabus_id,
            leaf_id="leaf_arr",
            algorithm_version="sm2-v1",
            repetition_count=3,
            ease_factor=2.65,
            interval_days=14,
            next_review_date=date(2026, 12, 20),
            last_reviewed_at=now,
            last_quality=4,
            is_suspended=False,
        )
    )
    db_session.add(
        RevisionSchedule(
            syllabus_id=syllabus_id,
            leaf_id="leaf_raft",
            algorithm_version="sm2-v1",
            repetition_count=1,
            ease_factor=2.3,
            interval_days=1,
            next_review_date=date(2026, 12, 7),
            last_reviewed_at=now,
            last_quality=2,
            is_suspended=False,
        )
    )
    # Historical completion on excluded elective (must remain intact)
    update_leaf_completion(db_session, syl, "leaf_excl", True)
    db_session.commit()


class TestCsvFlashcardExport:
    """Tests for CSV generation, formula injection protection, quoting, Unicode, and SM-2 metadata."""

    def test_formula_injection_sanitizer_preserves_text_and_blocks_prefixes(self):
        assert sanitize_csv_cell("=1+1") == "'=1+1"
        assert sanitize_csv_cell("+SUM(A1:A2)") == "'+SUM(A1:A2)"
        assert sanitize_csv_cell("-2+3") == "'-2+3"
        assert sanitize_csv_cell("@HYPERLINK()") == "'@HYPERLINK()"
        assert sanitize_csv_cell("  \t=cmd|' /C calc'!A0") == "'  \t=cmd|' /C calc'!A0"
        assert sanitize_csv_cell("\r\n+evil") == "'\r\n+evil"
        assert sanitize_csv_cell("\tNormal") == "'\tNormal"
        assert sanitize_csv_cell("2 + 2 = 4") == "2 + 2 = 4"
        assert sanitize_csv_cell(None) == ""

    def test_csv_export_headers_bom_unicode_quoting_and_sm2_metadata(self, db_session):
        seed_flashcard_export_data(db_session)

        csv_bytes, filename = export_flashcards_csv(db_session, "syl_anki_b")
        assert filename == "B_Tech_Honors_CS-flashcards.csv"
        assert csv_bytes.startswith(b"\xef\xbb\xbf")  # UTF-8 BOM

        decoded = csv_bytes.decode("utf-8-sig")
        rows = list(csv.reader(io.StringIO(decoded)))
        assert tuple(rows[0]) == CSV_HEADERS
        assert len(rows) == 5  # Header + 4 enrolled cards (3 excluded/pending/unenrolled omitted)

        # Row 1: leaf_arr (commas, quotes, multiline, SM-2 present)
        r1 = rows[1]
        assert r1[0] == 'What is O(1) access, and why "contiguous" matters?'
        assert r1[1] == "Line 1: Constant-time indexing.\nLine 2: Cache-friendly memory layout <script>alert(1)</script>."
        assert "Subject::Computer_Science" in r1[2]
        assert "Module::Data_Structures" in r1[2]
        assert r1[3] == "Computer Science"
        assert r1[4] == "Data Structures"
        assert r1[5] == ""  # Neutral empty difficulty (not fabricated)
        assert r1[6] == "14"
        assert r1[7] == "2.65"
        assert r1[8] == "3"
        assert r1[9] == "2026-12-20"

        # Row 2: leaf_tree (Unicode preserved, no SM-2 -> empty cells, never "None")
        r2 = rows[2]
        assert "αβγ — 日本語 — العربية" in r2[0]
        assert r2[6:10] == ["", "", "", ""]

        # Row 3: leaf_graph (Formula injection escaped)
        r3 = rows[3]
        assert r3[0].startswith("'=")
        assert r3[1].startswith("'\t+")

        # Excluded cards never appear
        all_text = "\n".join("\t".join(r) for r in rows)
        assert "EXCLUDED_CARD_COMPILER" not in all_text
        assert "PENDING_CARD_QUANTUM" not in all_text
        assert "UNENROLLED_CARD_GFX" not in all_text


class TestAnkiApkgExport:
    """Tests for genuine Anki 2.1 `.apkg` archive structure, SQLite schema, templates, and integrity."""

    def test_apkg_structure_schema_indexes_templates_xss_and_sm2_metadata(self, db_session):
        seed_flashcard_export_data(db_session)

        apkg_bytes, filename = export_flashcards_apkg(db_session, "syl_anki_b")
        assert filename == "B_Tech_Honors_CS-flashcards.apkg"

        with zipfile.ZipFile(io.BytesIO(apkg_bytes), "r") as zf:
            assert zf.testzip() is None
            assert set(zf.namelist()) == {"collection.anki2", "media"}
            assert json.loads(zf.read("media").decode("utf-8")) == {}
            anki2_bytes = zf.read("collection.anki2")

        conn = sqlite3.connect(":memory:")
        try:
            conn.deserialize(anki2_bytes)
            cur = conn.cursor()

            assert cur.execute("PRAGMA integrity_check").fetchone()[0] == "ok"

            tables = {
                r[0]
                for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            }
            assert {"col", "notes", "cards", "revlog", "graves"}.issubset(tables)

            indexes = {
                r[0]
                for r in cur.execute("SELECT name FROM sqlite_master WHERE type='index'").fetchall()
            }
            assert {
                "ix_notes_usn",
                "ix_cards_usn",
                "ix_revlog_usn",
                "ix_cards_nid",
                "ix_cards_sched",
                "ix_revlog_cid",
                "ix_notes_csum",
            }.issubset(indexes)

            col_row = cur.execute(
                "SELECT id, ver, conf, models, decks, dconf, tags FROM col"
            ).fetchone()
            assert col_row[0] == 1
            assert col_row[1] == ANKI_COLLECTION_SCHEMA_VERSION

            conf = json.loads(col_row[2])
            models = json.loads(col_row[3])
            decks = json.loads(col_row[4])
            dconf = json.loads(col_row[5])

            assert "1" in dconf
            assert "1" in decks  # Default deck required by Anki 2.1
            assert len(models) == 1
            model_key, model_obj = next(iter(models.items()))
            assert model_obj["name"] == ANKI_NOTE_TYPE_NAME
            assert [f["name"] for f in model_obj["flds"]] == ["Front", "Back"]
            assert model_obj["tmpls"][0]["qfmt"] == "{{Front}}"
            assert "{{Back}}" in model_obj["tmpls"][0]["afmt"]
            assert conf["curModel"] == model_key

            deck_names = {d["name"] for d in decks.values()}
            assert "B.Tech Honors CS" in deck_names

            notes = cur.execute("SELECT id, guid, mid, tags, flds, sfld, csum FROM notes").fetchall()
            cards = cur.execute(
                "SELECT id, nid, did, type, queue, due, ivl, factor, reps, lapses, data FROM cards"
            ).fetchall()
            assert len(notes) == 4
            assert len(cards) == 4
            assert len({n[0] for n in notes}) == 4
            assert len({n[1] for n in notes}) == 4
            assert len({c[0] for c in cards}) == 4

            # No fabricated Anki revlog history; cards initialized as new (type=0, queue=0)
            assert cur.execute("SELECT COUNT(*) FROM revlog").fetchone()[0] == 0
            for c in cards:
                assert c[3] == 0 and c[4] == 0 and c[6] == 0 and c[7] == 0 and c[8] == 0
                assert str(c[2]) in decks

            note_ids = {n[0] for n in notes}
            for c in cards:
                assert c[1] in note_ids

            # Verify HTML escaping, Unicode, csum, tags, and informational SM-2 metadata
            first_note = notes[0]
            assert str(first_note[2]) == model_key
            assert first_note[3].startswith(" ") and first_note[3].endswith(" ")
            assert "Subject::Computer_Science" in first_note[3]
            assert "Module::Data_Structures" in first_note[3]

            front_html, back_html = first_note[4].split(ANKI_FIELD_SEPARATOR)
            assert "&quot;contiguous&quot;" in front_html
            assert "&lt;script&gt;alert(1)&lt;/script&gt;" in back_html
            assert "<script>" not in back_html
            assert "Interval 14d | Ease 2.65 | Repetitions 3 | Next Review 2026-12-20" in back_html

            expected_csum = int(hashlib.sha1(str(first_note[5]).encode("utf-8")).hexdigest()[:8], 16)
            assert first_note[6] == expected_csum

            # Unicode note
            assert "αβγ — 日本語 — العربية" in notes[1][4]
            assert "SM-2 Metadata: Not yet reviewed" in notes[1][4]
        finally:
            conn.close()


class TestExportScopeAndElectiveRules:
    """Tests for Subject, Module, invalid tier, and elective exclusion rules."""

    def test_subject_and_module_scope_filtering_and_deck_names(self, db_session):
        seed_flashcard_export_data(db_session)

        # Tier-3 Subject export: includes both mod_ds (2) and mod_algo (1) = 3 cards
        subj_deck = get_exportable_flashcards(db_session, "syl_anki_b", node_id="subj_cs")
        assert subj_deck.scope_type == "subject"
        assert subj_deck.deck_name == "B.Tech Honors CS::Computer Science"
        assert len(subj_deck.flashcards) == 3
        assert {c.module_name for c in subj_deck.flashcards} == {
            "Data Structures",
            "Graph Algorithms",
        }

        # Tier-4 Module export: includes only mod_ds = 2 cards
        mod_bytes, mod_fname = export_flashcards_apkg(db_session, "syl_anki_b", node_id="mod_ds")
        assert mod_fname == "B_Tech_Honors_CS_Computer_Science_Data_Structures-flashcards.apkg"
        with zipfile.ZipFile(io.BytesIO(mod_bytes), "r") as zf:
            anki2 = zf.read("collection.anki2")
        conn = sqlite3.connect(":memory:")
        try:
            conn.deserialize(anki2)
            decks = json.loads(conn.execute("SELECT decks FROM col WHERE id=1").fetchone()[0])
            assert any(
                d["name"] == "B.Tech Honors CS::Computer Science::Data Structures"
                for d in decks.values()
            )
            assert conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0] == 2
        finally:
            conn.close()

    def test_rejects_unsupported_tiers_excluded_electives_and_cross_syllabus_nodes(self, db_session):
        seed_flashcard_export_data(db_session, "syl_primary")
        other_syl = HierarchicalSyllabus(
            id="syl_other",
            title="Other Syllabus",
            source_filename="other.pdf",
            schema_version=2,
            years=[
                AcademicYear(
                    id="yr_other",
                    title="Year 1",
                    semesters=[
                        Semester(
                            id="sem_other",
                            title="Sem 1",
                            subjects=[
                                Subject(
                                    id="subj_other",
                                    title="Other Subj",
                                    modules=[Module(id="mod_other", title="Other Mod", topics=[])],
                                )
                            ],
                        )
                    ],
                )
            ],
        )
        save_syllabus(db_session, other_syl)
        db_session.commit()

        for bad_node in [
            "yr_1",          # Tier 1
            "sem_1",         # Tier 2
            "leaf_arr",      # Tier 5
            "subj_excl",     # Excluded elective
            "mod_excl",      # Module under excluded elective
            "subj_pend",     # Pending elective
            "mod_pend",      # Module under pending elective
            "subj_other",    # Cross-syllabus Subject
            "mod_other",     # Cross-syllabus Module
            "nonexistent",   # Missing ID
            "   ",           # Blank
        ]:
            with pytest.raises(FlashcardExportScopeError):
                get_exportable_flashcards(db_session, "syl_primary", node_id=bad_node)


class TestSecurityAndReadOnlyGuarantees:
    """Multi-tenant isolation, endpoint HTTP contracts, and read-only regression tests."""

    def test_endpoint_ownership_auth_and_headers(self, client: TestClient, db_session, monkeypatch):
        user_a = upsert_google_user(db_session, "sub_exp_a", "a@uni.edu", "Alice")
        user_b = upsert_google_user(db_session, "sub_exp_b", "b@uni.edu", "Bob")
        seed_flashcard_export_data(db_session, "syl_owned_a", user_id=user_a.id)

        token_a = create_session_jwt(user_a)
        token_b = create_session_jwt(user_b)

        # Owner succeeds for CSV and APKG
        csv_res = client.get(
            "/api/syllabus/syl_owned_a/flashcards/export/csv",
            headers={"Authorization": f"Bearer {token_a}"},
        )
        assert csv_res.status_code == 200
        assert "text/csv" in csv_res.headers["content-type"]
        assert 'attachment; filename="B_Tech_Honors_CS-flashcards.csv"' == csv_res.headers["content-disposition"]

        apkg_res = client.get(
            "/api/syllabus/syl_owned_a/flashcards/export/apkg?node_id=subj_cs",
            headers={"Authorization": f"Bearer {token_a}"},
        )
        assert apkg_res.status_code == 200
        assert apkg_res.headers["content-type"] == "application/octet-stream"
        assert 'attachment; filename="B_Tech_Honors_CS_Computer_Science-flashcards.apkg"' == apkg_res.headers["content-disposition"]

        # Cross-user access -> 404 (even if client passes user_id query param)
        for fmt in ("csv", "apkg"):
            r_other = client.get(
                f"/api/syllabus/syl_owned_a/flashcards/export/{fmt}?user_id={user_a.id}",
                headers={"Authorization": f"Bearer {token_b}"},
            )
            assert r_other.status_code == 404

            r_anon = client.get(f"/api/syllabus/syl_owned_a/flashcards/export/{fmt}")
            assert r_anon.status_code == 404

        # When AUTH_REQUIRED=True, unauthenticated access returns 401
        monkeypatch.setattr(settings, "AUTH_REQUIRED", True)
        assert client.get("/api/syllabus/syl_owned_a/flashcards/export/csv").status_code == 401
        assert client.get("/api/syllabus/syl_owned_a/flashcards/export/apkg").status_code == 401

    def test_exports_are_strictly_read_only(self, db_session):
        seed_flashcard_export_data(db_session, "syl_ro")

        cards_before = [
            (c.id, c.leaf_id, c.front_question, c.back_answer, c.updated_at)
            for c in db_session.scalars(
                select(StudyFlashcard).where(StudyFlashcard.syllabus_id == "syl_ro").order_by(StudyFlashcard.id)
            ).all()
        ]
        sched_before = [
            (s.id, s.leaf_id, s.interval_days, s.ease_factor, s.repetition_count, s.next_review_date, s.is_suspended)
            for s in db_session.scalars(
                select(RevisionSchedule).where(RevisionSchedule.syllabus_id == "syl_ro").order_by(RevisionSchedule.id)
            ).all()
        ]
        completions_before = set(get_completed_leaf_ids(db_session, "syl_ro"))
        hierarchy_before = db_session.get(SyllabusRecord, "syl_ro").hierarchy_json

        export_flashcards_csv(db_session, "syl_ro")
        export_flashcards_apkg(db_session, "syl_ro")

        cards_after = [
            (c.id, c.leaf_id, c.front_question, c.back_answer, c.updated_at)
            for c in db_session.scalars(
                select(StudyFlashcard).where(StudyFlashcard.syllabus_id == "syl_ro").order_by(StudyFlashcard.id)
            ).all()
        ]
        sched_after = [
            (s.id, s.leaf_id, s.interval_days, s.ease_factor, s.repetition_count, s.next_review_date, s.is_suspended)
            for s in db_session.scalars(
                select(RevisionSchedule).where(RevisionSchedule.syllabus_id == "syl_ro").order_by(RevisionSchedule.id)
            ).all()
        ]
        completions_after = set(get_completed_leaf_ids(db_session, "syl_ro"))
        hierarchy_after = db_session.get(SyllabusRecord, "syl_ro").hierarchy_json

        assert cards_before == cards_after
        assert sched_before == sched_after
        assert completions_before == completions_after
        assert hierarchy_before == hierarchy_after
        # Excluded elective cards and completion record remain intact in DB
        assert len(cards_after) == 7
        assert "leaf_excl" in completions_after


class TestResourceLimitsAndFailureSafety:
    """Tests for empty deck, resource bounds (413), connection closure, and sanitized 500s."""

    def test_empty_deck_returns_422(self, client: TestClient, db_session):
        syl = make_flashcard_export_syllabus("syl_empty_cards")
        save_syllabus(db_session, syl)
        db_session.commit()

        assert client.get("/api/syllabus/syl_empty_cards/flashcards/export/csv").status_code == 422
        assert client.get("/api/syllabus/syl_empty_cards/flashcards/export/apkg").status_code == 422

        with pytest.raises(EmptyFlashcardExportError):
            export_flashcards_csv(db_session, "syl_empty_cards")

    def test_oversized_deck_field_and_response_rejected(self, client: TestClient, db_session, monkeypatch):
        seed_flashcard_export_data(db_session, "syl_limits")

        # Exceed max_flashcards
        with pytest.raises(FlashcardExportTooLargeError):
            export_flashcards_csv(db_session, "syl_limits", max_flashcards=2)

        # Exceed max_field_chars
        with pytest.raises(FlashcardExportTooLargeError):
            export_flashcards_apkg(db_session, "syl_limits", max_field_chars=10)

        # Exceed max_response_bytes
        with pytest.raises(FlashcardExportTooLargeError):
            export_flashcards_csv(db_session, "syl_limits", max_response_bytes=32)

        # Endpoint maps FlashcardExportTooLargeError -> 413
        monkeypatch.setattr("backend.app.services.anki_export.MAX_EXPORT_FLASHCARDS", 2)
        with patch(
            "backend.app.main.export_flashcards_csv",
            side_effect=FlashcardExportTooLargeError("Export exceeds maximum allowed limit."),
        ):
            res = client.get("/api/syllabus/syl_limits/flashcards/export/csv")
            assert res.status_code == 413

    def test_sqlite_and_zip_failure_cleanup_and_sanitized_500(self, client: TestClient, db_session):
        seed_flashcard_export_data(db_session, "syl_fail_safe")

        # Verify SQLite connection is closed even if serialize() raises
        closed_tracker = {"closed": False}
        real_connect = sqlite3.connect

        class TrackedConnection:
            def __init__(self, inner):
                self._inner = inner

            def cursor(self):
                return self._inner.cursor()

            def commit(self):
                return self._inner.commit()

            def serialize(self):
                raise RuntimeError("Simulated SQLite serialization crash /tmp/secret.db SELECT *")

            def close(self):
                closed_tracker["closed"] = True
                return self._inner.close()

        with patch(
            "backend.app.services.anki_export.sqlite3.connect",
            side_effect=lambda *a, **kw: TrackedConnection(real_connect(*a, **kw)),
        ):
            with pytest.raises(RuntimeError):
                export_flashcards_apkg(db_session, "syl_fail_safe")
            assert closed_tracker["closed"] is True

        # Endpoint sanitizes internal exceptions (never leaks SQL, paths, or tokens)
        with patch(
            "backend.app.main.export_flashcards_apkg",
            side_effect=FlashcardExportIntegrityError("SQLITE /var/data/prod.db SELECT * FROM users"),
        ):
            res = client.get("/api/syllabus/syl_fail_safe/flashcards/export/apkg")
            assert res.status_code == 500
            body = res.json()["detail"]
            assert "/var/data" not in body
            assert "SELECT" not in body
