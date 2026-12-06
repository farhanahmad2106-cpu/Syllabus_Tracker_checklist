"""Anki (.apkg) and CSV Flashcard Deck Export Service (Phase 21 Cycle B).

Guarantees:
- Zero-file-bucket / in-memory generation: uses sqlite3 `:memory:`, `io.BytesIO`,
  `io.StringIO`, and `zipfile.ZipFile` with zero disk/bucket persistence.
- Multi-tenant ownership enforcement via syllabus `user_id` checks.
- Canonical elective exclusion via `backend.app.progress.is_subject_enrolled`.
- Strict 5-tier academic hierarchy resolution (Year -> Semester -> Subject -> Module -> Subtopic).
- Read-only operation: never mutates flashcards, revision schedules, completions, or hierarchy.
- Bounded memory/CPU limits with explicit HTTP 413/422 error mapping.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import html
import io
import json
import re
import sqlite3
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple
import zipfile

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.database import get_syllabus_record
from backend.app.exceptions import SyllabusNotFoundError, SyllabusTrackerError
from backend.app.models import RevisionSchedule, StudyFlashcard
from backend.app.progress import is_subject_enrolled
from backend.app.schemas import HierarchicalSyllabus, Module, Subject

# Bounded resource limits aligned with deployment memory budgets
MAX_EXPORT_FLASHCARDS = 5000
MAX_EXPORT_FIELD_CHARS = 32_768
MAX_EXPORT_RESPONSE_BYTES = 10 * 1024 * 1024  # 10 MiB

ANKI_COLLECTION_SCHEMA_VERSION = 11
ANKI_NOTE_TYPE_NAME = "Syllabus Tracker Basic"
ANKI_FIELD_SEPARATOR = "\x1f"
_SQLITE_IN_CHUNK_SIZE = 400

_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@")
_CSV_LEADING_TRIM = " \t\r\n\x00\x0b\x0c"

CSV_HEADERS: Tuple[str, ...] = (
    "Front",
    "Back",
    "Tags",
    "Subject",
    "Module",
    "Difficulty",
    "SM2_Interval_Days",
    "SM2_Ease_Factor",
    "SM2_Repetitions",
    "SM2_Next_Review",
)


class FlashcardExportScopeError(SyllabusTrackerError):
    """Raised when the requested export scope node is invalid, unsupported, or unenrolled."""

    def __init__(self, message: str):
        super().__init__(message)


class EmptyFlashcardExportError(SyllabusTrackerError):
    """Raised when no eligible enrolled flashcards exist for export."""

    def __init__(self, message: str = "No flashcards are available in the selected enrolled scope."):
        super().__init__(message)


class FlashcardExportTooLargeError(SyllabusTrackerError):
    """Raised when an export exceeds configured flashcard, field, or payload size limits."""

    def __init__(self, message: str):
        super().__init__(message)


class FlashcardExportIntegrityError(SyllabusTrackerError):
    """Raised when in-memory export generation or integrity validation fails."""

    def __init__(self, message: str = "Failed to generate a valid flashcard export package."):
        super().__init__(message)


@dataclass(frozen=True)
class _LeafHierarchyMeta:
    subject_id: str
    subject_title: str
    subject_code: Optional[str]
    module_id: str
    module_title: str
    subtopic_id: str
    subtopic_title: str


@dataclass(frozen=True)
class ExportableFlashcard:
    """Normalized, read-only flashcard representation for CSV and Anki .apkg serialization."""

    flashcard_id: int
    leaf_id: str
    front: str
    back: str
    syllabus_title: str
    subject_name: str
    subject_code: Optional[str]
    module_name: str
    subtopic_name: str
    citation_label: str
    source_quote: str
    source_type: str
    created_by: str
    difficulty: str
    sm2_interval_days: Optional[int]
    sm2_ease_factor: Optional[float]
    sm2_repetitions: Optional[int]
    sm2_next_review: Optional[str]
    sm2_is_suspended: Optional[bool]
    hierarchical_tags: Tuple[str, ...]

    @property
    def tags_str(self) -> str:
        return " ".join(self.hierarchical_tags)


@dataclass(frozen=True)
class ExportableDeckContext:
    """Resolved export scope metadata and eligible normalized flashcards."""

    syllabus_id: str
    syllabus_title: str
    scope_type: str  # "syllabus" | "subject" | "module"
    scope_label: str
    deck_name: str
    safe_filename_base: str
    flashcards: Tuple[ExportableFlashcard, ...]


def sanitize_export_slug(raw_name: Optional[str], fallback: str = "syllabus", max_len: int = 80) -> str:
    """Build a safe ASCII filename slug free of path traversal or header-injection characters."""
    cleaned = re.sub(r"[^a-zA-Z0-9_\-]+", "_", (raw_name or "").strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_-")
    if max_len > 0 and len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rstrip("_-")
    return cleaned or fallback


def sanitize_csv_cell(value: Optional[str]) -> str:
    """
    Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, or leading control/whitespace)
    by prefixing a single quote while preserving all original characters intact.
    """
    if value is None:
        return ""
    text = str(value)
    if not text:
        return ""
    stripped = text.lstrip(_CSV_LEADING_TRIM)
    if stripped and stripped[0] in _CSV_FORMULA_PREFIXES:
        return f"'{text}"
    if text[0] in ("\t", "\r", "\n"):
        return f"'{text}"
    return text


def normalize_anki_tag_segment(raw_value: Optional[str], fallback: str = "Topic") -> str:
    """Normalize a human-readable academic label into a valid Anki tag segment (no spaces)."""
    if not raw_value:
        return fallback
    # Replace whitespace and Anki-unsafe tag separators with underscores while keeping Unicode word chars
    cleaned = re.sub(r"[:\s/\\,;\"'<>|]+", "_", raw_value.strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    return cleaned or fallback


def build_hierarchical_anki_tags(
    syllabus_title: str,
    subject_name: str,
    module_name: str,
    difficulty: Optional[str] = None,
) -> Tuple[str, ...]:
    """Construct deduplicated Anki-compatible hierarchical tags preserving academic classification."""
    syl_seg = normalize_anki_tag_segment(syllabus_title, "Syllabus")
    subj_seg = normalize_anki_tag_segment(subject_name, "Subject")
    mod_seg = normalize_anki_tag_segment(module_name, "Module")

    tags: List[str] = [
        f"Syllabus::{syl_seg}",
        f"Subject::{subj_seg}",
        f"Module::{mod_seg}",
    ]
    if difficulty and difficulty.strip():
        diff_seg = normalize_anki_tag_segment(difficulty, "Normal")
        tags.append(f"Difficulty::{diff_seg}")

    return tuple(dict.fromkeys(tags))


def _chunked(items: Sequence[str], size: int) -> Iterable[Sequence[str]]:
    for idx in range(0, len(items), size):
        yield items[idx : idx + size]


def _stable_anki_int_id(seed: str, floor: int = 1_000_000_000_000) -> int:
    """Derive a deterministic positive 53-bit-safe integer ID for Anki models/decks."""
    digest = hashlib.sha256(seed.encode("utf-8")).digest()
    raw = int.from_bytes(digest[:8], "big") & ((1 << 48) - 1)
    return floor + (raw % 8_000_000_000_000)


def _stable_anki_guid(syllabus_id: str, flashcard_id: int, index: int) -> str:
    """Derive a deterministic collision-resistant Anki note GUID."""
    digest = hashlib.sha256(f"{syllabus_id}:{flashcard_id}:{index}".encode("utf-8")).hexdigest()
    return digest[:16]


def _collect_enrolled_hierarchy_index(
    syllabus: HierarchicalSyllabus,
) -> Tuple[
    Dict[str, Subject],
    Dict[str, Tuple[Subject, Module]],
    Dict[str, _LeafHierarchyMeta],
]:
    """
    Walk the canonical 5-tier hierarchy once and index subjects, modules, and enrolled leaves.
    """
    all_subjects: Dict[str, Subject] = {}
    all_modules: Dict[str, Tuple[Subject, Module]] = {}
    enrolled_leaves: Dict[str, _LeafHierarchyMeta] = {}

    for yr in syllabus.years:
        for sem in yr.semesters:
            for subj in sem.subjects:
                all_subjects[subj.id] = subj
                subj_enrolled = is_subject_enrolled(subj)
                for mod in subj.modules:
                    all_modules[mod.id] = (subj, mod)
                    if not subj_enrolled:
                        continue
                    for topic in mod.topics:
                        enrolled_leaves.setdefault(
                            topic.id,
                            _LeafHierarchyMeta(
                                subject_id=subj.id,
                                subject_title=subj.title,
                                subject_code=subj.code,
                                module_id=mod.id,
                                module_title=mod.title,
                                subtopic_id=topic.id,
                                subtopic_title=topic.title,
                            ),
                        )

    return all_subjects, all_modules, enrolled_leaves


def get_exportable_flashcards(
    session: Session,
    syllabus_id: str,
    node_id: Optional[str] = None,
    user_id: Optional[str] = None,
    *,
    max_flashcards: int = MAX_EXPORT_FLASHCARDS,
    max_field_chars: int = MAX_EXPORT_FIELD_CHARS,
) -> ExportableDeckContext:
    """
    Resolve authorized, enrolled, read-only flashcards and SM-2 metadata for a syllabus or
    Tier-3 Subject / Tier-4 Module scope.
    """
    rec = get_syllabus_record(session, syllabus_id, user_id=user_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)
    if rec.user_id is not None and (not user_id or user_id != rec.user_id):
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    all_subjects, all_modules, enrolled_leaves = _collect_enrolled_hierarchy_index(syllabus)

    # Resolve export scope & eligible enrolled leaf IDs
    scope_type = "syllabus"
    scope_label = syllabus.title
    deck_name = syllabus.title
    safe_base = sanitize_export_slug(syllabus.title, fallback="syllabus")

    if node_id is not None:
        clean_node_id = node_id.strip()
        if not clean_node_id:
            raise FlashcardExportScopeError("Scope node_id must not be blank.")

        if clean_node_id in all_subjects:
            subj = all_subjects[clean_node_id]
            if not is_subject_enrolled(subj):
                raise FlashcardExportScopeError(
                    "Requested subject is an unenrolled or excluded elective and cannot be exported."
                )
            scope_type = "subject"
            scope_label = subj.title
            deck_name = f"{syllabus.title}::{subj.title}"
            safe_base = sanitize_export_slug(f"{syllabus.title}_{subj.title}", fallback="subject")
            eligible_leaf_ids = {
                t.id for mod in subj.modules for t in mod.topics if t.id in enrolled_leaves
            }
        elif clean_node_id in all_modules:
            subj, mod = all_modules[clean_node_id]
            if not is_subject_enrolled(subj):
                raise FlashcardExportScopeError(
                    "Requested module belongs to an unenrolled or excluded elective and cannot be exported."
                )
            scope_type = "module"
            scope_label = f"{subj.title} - {mod.title}"
            deck_name = f"{syllabus.title}::{subj.title}::{mod.title}"
            safe_base = sanitize_export_slug(
                f"{syllabus.title}_{subj.title}_{mod.title}", fallback="module"
            )
            eligible_leaf_ids = {
                t.id for t in mod.topics if t.id in enrolled_leaves
            }
        else:
            # Rejects Tier-1 Year, Tier-2 Semester, Tier-5 Subtopic, nonexistent, or cross-syllabus nodes
            # without leaking existence of nodes in other syllabi.
            raise FlashcardExportScopeError(
                f"Scope node '{clean_node_id}' is not a valid enrolled Subject or Module in this syllabus."
            )
    else:
        eligible_leaf_ids = set(enrolled_leaves.keys())

    if not eligible_leaf_ids:
        raise EmptyFlashcardExportError(
            "No enrolled flashcards are available in the selected scope."
        )

    # Query flashcards bounded to eligible enrolled leaf IDs without loading excluded electives
    sorted_leaf_ids = sorted(eligible_leaf_ids)
    matched_cards: List[StudyFlashcard] = []
    for chunk in _chunked(sorted_leaf_ids, _SQLITE_IN_CHUNK_SIZE):
        remaining_budget = (max_flashcards + 1) - len(matched_cards)
        if remaining_budget <= 0:
            break
        stmt = (
            select(StudyFlashcard)
            .where(
                StudyFlashcard.syllabus_id == syllabus_id,
                StudyFlashcard.leaf_id.in_(chunk),
            )
            .order_by(StudyFlashcard.created_at.asc(), StudyFlashcard.id.asc())
            .limit(remaining_budget)
        )
        matched_cards.extend(session.scalars(stmt).all())

    if not matched_cards:
        raise EmptyFlashcardExportError(
            "No flashcards found in the selected enrolled scope."
        )

    if len(matched_cards) > max_flashcards:
        raise FlashcardExportTooLargeError(
            f"Export exceeds maximum allowed limit of {max_flashcards} flashcards."
        )

    # Sort deterministically across chunks by (created_at, id)
    matched_cards.sort(key=lambda c: (c.created_at, c.id or 0))

    # Fetch SM-2 RevisionSchedules in chunked read-only query for matched leaves
    matched_leaf_ids = sorted({c.leaf_id for c in matched_cards})
    schedules_by_leaf: Dict[str, RevisionSchedule] = {}
    for chunk in _chunked(matched_leaf_ids, _SQLITE_IN_CHUNK_SIZE):
        sched_stmt = select(RevisionSchedule).where(
            RevisionSchedule.syllabus_id == syllabus_id,
            RevisionSchedule.leaf_id.in_(chunk),
        )
        for sched in session.scalars(sched_stmt).all():
            schedules_by_leaf[sched.leaf_id] = sched

    normalized_cards: List[ExportableFlashcard] = []
    for card in matched_cards:
        meta = enrolled_leaves.get(card.leaf_id)
        if not meta:
            continue

        front_text = str(card.front_question or "")
        back_text = str(card.back_answer or "")
        if len(front_text) > max_field_chars or len(back_text) > max_field_chars:
            raise FlashcardExportTooLargeError(
                f"Flashcard field exceeds maximum allowed length of {max_field_chars} characters."
            )

        sched = schedules_by_leaf.get(card.leaf_id)
        # StudyFlashcard schema has no difficulty field; keep neutral empty representation rather than fabricating.
        difficulty_val = ""
        tags = build_hierarchical_anki_tags(
            syllabus_title=syllabus.title,
            subject_name=meta.subject_title,
            module_name=meta.module_title,
            difficulty=difficulty_val,
        )

        normalized_cards.append(
            ExportableFlashcard(
                flashcard_id=card.id or 0,
                leaf_id=card.leaf_id,
                front=front_text,
                back=back_text,
                syllabus_title=syllabus.title,
                subject_name=meta.subject_title,
                subject_code=meta.subject_code,
                module_name=meta.module_title,
                subtopic_name=meta.subtopic_title,
                citation_label=str(card.citation_label or ""),
                source_quote=str(card.source_quote or ""),
                source_type=str(card.source_type or "official_syllabus"),
                created_by=str(card.created_by or "ai_grounded"),
                difficulty=difficulty_val,
                sm2_interval_days=sched.interval_days if sched else None,
                sm2_ease_factor=round(float(sched.ease_factor), 2) if sched else None,
                sm2_repetitions=sched.repetition_count if sched else None,
                sm2_next_review=(
                    sched.next_review_date.isoformat()
                    if sched and sched.next_review_date
                    else None
                ),
                sm2_is_suspended=bool(sched.is_suspended) if sched else None,
                hierarchical_tags=tags,
            )
        )

    if not normalized_cards:
        raise EmptyFlashcardExportError(
            "No flashcards found in the selected enrolled scope."
        )

    return ExportableDeckContext(
        syllabus_id=syllabus.id,
        syllabus_title=syllabus.title,
        scope_type=scope_type,
        scope_label=scope_label,
        deck_name=deck_name,
        safe_filename_base=safe_base,
        flashcards=tuple(normalized_cards),
    )


def render_flashcards_csv_bytes(
    deck: ExportableDeckContext,
    *,
    max_response_bytes: int = MAX_EXPORT_RESPONSE_BYTES,
) -> Tuple[bytes, str]:
    """Serialize resolved flashcards into UTF-8 (with BOM) CSV bytes with formula-injection protection."""
    buf = io.StringIO(newline="")
    try:
        writer = csv.writer(buf, lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
        writer.writerow(CSV_HEADERS)

        for fc in deck.flashcards:
            writer.writerow([
                sanitize_csv_cell(fc.front),
                sanitize_csv_cell(fc.back),
                sanitize_csv_cell(fc.tags_str),
                sanitize_csv_cell(fc.subject_name),
                sanitize_csv_cell(fc.module_name),
                sanitize_csv_cell(fc.difficulty),
                "" if fc.sm2_interval_days is None else str(fc.sm2_interval_days),
                "" if fc.sm2_ease_factor is None else f"{fc.sm2_ease_factor:.2f}",
                "" if fc.sm2_repetitions is None else str(fc.sm2_repetitions),
                "" if fc.sm2_next_review is None else fc.sm2_next_review,
            ])

        csv_bytes = buf.getvalue().encode("utf-8-sig")
    finally:
        buf.close()

    if len(csv_bytes) > max_response_bytes:
        raise FlashcardExportTooLargeError(
            f"Generated CSV exceeds maximum allowed size of {max_response_bytes} bytes."
        )

    filename = f"{deck.safe_filename_base}-flashcards.csv"
    return csv_bytes, filename


def export_flashcards_csv(
    session: Session,
    syllabus_id: str,
    node_id: Optional[str] = None,
    user_id: Optional[str] = None,
    *,
    max_flashcards: int = MAX_EXPORT_FLASHCARDS,
    max_field_chars: int = MAX_EXPORT_FIELD_CHARS,
    max_response_bytes: int = MAX_EXPORT_RESPONSE_BYTES,
) -> Tuple[bytes, str]:
    """Resolve enrolled flashcards and serialize them to an in-memory UTF-8 CSV attachment."""
    deck = get_exportable_flashcards(
        session=session,
        syllabus_id=syllabus_id,
        node_id=node_id,
        user_id=user_id,
        max_flashcards=max_flashcards,
        max_field_chars=max_field_chars,
    )
    return render_flashcards_csv_bytes(deck, max_response_bytes=max_response_bytes)


def _format_plain_html_text(raw: str) -> str:
    """HTML-escape flashcard content safely and preserve line breaks for Anki rendering."""
    escaped = html.escape(raw, quote=True)
    return escaped.replace("\r\n", "\n").replace("\r", "\n").replace("\n", "<br>")


def _build_anki_back_html(fc: ExportableFlashcard) -> str:
    """Build Anki Back field HTML containing escaped answer plus informational provenance & SM-2 metadata."""
    answer_html = _format_plain_html_text(fc.back)

    breadcrumb = html.escape(
        f"{fc.subject_name} > {fc.module_name} > {fc.subtopic_name}", quote=True
    )
    citation_html = html.escape(fc.citation_label, quote=True) if fc.citation_label else ""

    if fc.sm2_interval_days is not None and fc.sm2_ease_factor is not None and fc.sm2_repetitions is not None:
        next_rev = html.escape(fc.sm2_next_review or "Unscheduled", quote=True)
        paused_note = " (Paused)" if fc.sm2_is_suspended else ""
        sm2_summary = (
            f"SM-2 Metadata{paused_note}: Interval {fc.sm2_interval_days}d | "
            f"Ease {fc.sm2_ease_factor:.2f} | Repetitions {fc.sm2_repetitions} | "
            f"Next Review {next_rev}"
        )
    else:
        sm2_summary = "SM-2 Metadata: Not yet reviewed"

    meta_parts = [f"<div><strong>Hierarchy:</strong> {breadcrumb}</div>"]
    if citation_html:
        meta_parts.append(f"<div><strong>Citation:</strong> {citation_html}</div>")
    meta_parts.append(f"<div>{sm2_summary}</div>")

    meta_block = (
        '<hr style="margin:14px 0;border:none;border-top:1px solid #d4d4d8;">'
        '<div style="font-size:12px;color:#52525b;text-align:left;line-height:1.45;">'
        + "".join(meta_parts)
        + "</div>"
    )
    return f"{answer_html}{meta_block}"


def _create_anki_collection_sqlite(deck: ExportableDeckContext) -> bytes:
    """
    Build an Anki 2.1 compatible (`ver=11`) SQLite `collection.anki2` database strictly in memory.
    Always closes the `:memory:` SQLite connection before returning bytes.
    """
    now_sec = int(datetime.now(timezone.utc).timestamp())
    now_ms = now_sec * 1000

    deck_id = _stable_anki_int_id(f"deck:{deck.syllabus_id}:{deck.deck_name}")
    model_id = _stable_anki_int_id(f"model:{ANKI_NOTE_TYPE_NAME}")

    conf_json = json.dumps(
        {
            "nextPos": len(deck.flashcards) + 1,
            "estTimes": True,
            "activeDecks": [deck_id],
            "sortType": "noteFld",
            "timeLim": 0,
            "sortBackwards": False,
            "addToCur": True,
            "curDeck": deck_id,
            "newBury": True,
            "newSpread": 0,
            "dueCounts": True,
            "curModel": str(model_id),
            "collapseTime": 1200,
        },
        ensure_ascii=False,
    )

    models_json = json.dumps(
        {
            str(model_id): {
                "id": model_id,
                "name": ANKI_NOTE_TYPE_NAME,
                "type": 0,
                "mod": now_sec,
                "usn": 0,
                "sortf": 0,
                "did": deck_id,
                "tmpls": [
                    {
                        "name": "Card 1",
                        "ord": 0,
                        "qfmt": "{{Front}}",
                        "afmt": '{{FrontSide}}\n\n<hr id="answer">\n\n{{Back}}',
                        "bqfmt": "",
                        "bafmt": "",
                        "did": None,
                        "bfont": "",
                        "bsize": 0,
                    }
                ],
                "flds": [
                    {
                        "name": "Front",
                        "ord": 0,
                        "sticky": False,
                        "rtl": False,
                        "font": "Arial",
                        "size": 20,
                        "media": [],
                    },
                    {
                        "name": "Back",
                        "ord": 1,
                        "sticky": False,
                        "rtl": False,
                        "font": "Arial",
                        "size": 20,
                        "media": [],
                    },
                ],
                "css": (
                    ".card {\n"
                    " font-family: arial;\n"
                    " font-size: 20px;\n"
                    " text-align: center;\n"
                    " color: black;\n"
                    " background-color: white;\n"
                    "}\n"
                ),
                "latexPre": (
                    "\\documentclass[12pt]{article}\n"
                    "\\special{papersize=3in,5in}\n"
                    "\\usepackage[utf8]{inputenc}\n"
                    "\\usepackage{amssymb,amsmath}\n"
                    "\\pagestyle{empty}\n"
                    "\\setlength{\\parindent}{0in}\n"
                    "\\begin{document}\n"
                ),
                "latexPost": "\\end{document}",
                "latexsvg": False,
                "req": [[0, "any", [0]]],
                "tags": [],
                "vers": [],
            }
        },
        ensure_ascii=False,
    )

    def _deck_entry(did: int, name: str, desc: str) -> Dict[str, object]:
        return {
            "id": did,
            "name": name,
            "mod": now_sec,
            "usn": 0,
            "lrnToday": [0, 0],
            "revToday": [0, 0],
            "newToday": [0, 0],
            "timeToday": [0, 0],
            "collapsed": False,
            "browserCollapsed": False,
            "desc": desc,
            "dyn": 0,
            "conf": 1,
            "extendNew": 10,
            "extendRev": 50,
        }

    decks_json = json.dumps(
        {
            "1": _deck_entry(1, "Default", ""),
            str(deck_id): _deck_entry(
                deck_id,
                deck.deck_name,
                f"Exported from Syllabus Tracker ({deck.scope_label}).",
            ),
        },
        ensure_ascii=False,
    )

    dconf_json = json.dumps(
        {
            "1": {
                "id": 1,
                "name": "Default",
                "mod": 0,
                "usn": 0,
                "maxTaken": 60,
                "autoplay": True,
                "timer": 0,
                "replayq": True,
                "new": {
                    "bury": False,
                    "delays": [1, 10],
                    "initialFactor": 2500,
                    "ints": [1, 4, 7],
                    "order": 1,
                    "perDay": 20,
                    "separate": True,
                },
                "rev": {
                    "bury": False,
                    "ease4": 1.3,
                    "fuzz": 0.05,
                    "ivlFct": 1.0,
                    "maxIvl": 36500,
                    "minSpace": 1,
                    "perDay": 200,
                },
                "lapse": {
                    "delays": [10],
                    "leechAction": 0,
                    "leechFails": 8,
                    "minInt": 1,
                    "mult": 0.0,
                },
            }
        },
        ensure_ascii=False,
    )

    conn = sqlite3.connect(":memory:")
    try:
        cur = conn.cursor()
        cur.executescript(
            """
            CREATE TABLE col (
                id              integer primary key,
                crt             integer not null,
                mod             integer not null,
                scm             integer not null,
                ver             integer not null,
                dty             integer not null,
                usn             integer not null,
                ls              integer not null,
                conf            text not null,
                models          text not null,
                decks           text not null,
                dconf           text not null,
                tags            text not null
            );
            CREATE TABLE notes (
                id              integer primary key,
                guid            text not null,
                mid             integer not null,
                mod             integer not null,
                usn             integer not null,
                tags            text not null,
                flds            text not null,
                sfld            integer not null,
                csum            integer not null,
                flags           integer not null,
                data            text not null
            );
            CREATE TABLE cards (
                id              integer primary key,
                nid             integer not null,
                did             integer not null,
                ord             integer not null,
                mod             integer not null,
                usn             integer not null,
                type            integer not null,
                queue           integer not null,
                due             integer not null,
                ivl             integer not null,
                factor          integer not null,
                reps            integer not null,
                lapses          integer not null,
                left            integer not null,
                odue            integer not null,
                odid            integer not null,
                flags           integer not null,
                data            text not null
            );
            CREATE TABLE revlog (
                id              integer primary key,
                cid             integer not null,
                usn             integer not null,
                ease            integer not null,
                ivl             integer not null,
                lastIvl         integer not null,
                factor          integer not null,
                time            integer not null,
                type            integer not null
            );
            CREATE TABLE graves (
                usn             integer not null,
                oid             integer not null,
                type            integer not null
            );
            CREATE INDEX ix_notes_usn on notes (usn);
            CREATE INDEX ix_cards_usn on cards (usn);
            CREATE INDEX ix_revlog_usn on revlog (usn);
            CREATE INDEX ix_cards_nid on cards (nid);
            CREATE INDEX ix_cards_sched on cards (did, queue, due);
            CREATE INDEX ix_revlog_cid on revlog (cid);
            CREATE INDEX ix_notes_csum on notes (csum);
            """
        )

        cur.execute(
            """
            INSERT INTO col (id, crt, mod, scm, ver, dty, usn, ls, conf, models, decks, dconf, tags)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                1,
                now_sec,
                now_ms,
                now_ms,
                ANKI_COLLECTION_SCHEMA_VERSION,
                0,
                0,
                0,
                conf_json,
                models_json,
                decks_json,
                dconf_json,
                "{}",
            ),
        )

        # Deterministic strictly increasing 13-digit IDs for notes and cards
        base_id = max(now_ms, 1_700_000_000_000)
        for idx, fc in enumerate(deck.flashcards):
            note_id = base_id + (idx * 2)
            card_id = base_id + (idx * 2) + 1
            guid = _stable_anki_guid(deck.syllabus_id, fc.flashcard_id, idx)

            front_html = _format_plain_html_text(fc.front)
            back_html = _build_anki_back_html(fc)
            flds = f"{front_html}{ANKI_FIELD_SEPARATOR}{back_html}"

            # Plain-text sort field + Anki 32-bit SHA-1 checksum
            sfld = " ".join(fc.front.split())
            csum = int(hashlib.sha1(sfld.encode("utf-8")).hexdigest()[:8], 16)
            tags_field = f" {fc.tags_str} " if fc.tags_str else ""

            cur.execute(
                """
                INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    note_id,
                    guid,
                    model_id,
                    now_sec,
                    0,
                    tags_field,
                    flds,
                    sfld,
                    csum,
                    0,
                    "",
                ),
            )

            # Initialize as Anki "new" card (type=0, queue=0) without fabricating Anki revlog history
            cur.execute(
                """
                INSERT INTO cards (
                    id, nid, did, ord, mod, usn, type, queue, due,
                    ivl, factor, reps, lapses, left, odue, odid, flags, data
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    card_id,
                    note_id,
                    deck_id,
                    0,
                    now_sec,
                    0,
                    0,
                    0,
                    idx + 1,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    "{}",
                ),
            )

        conn.commit()
        return conn.serialize()
    finally:
        conn.close()


def verify_apkg_bytes_in_memory(apkg_bytes: bytes) -> None:
    """
    Reopen generated `.apkg` ZIP and `collection.anki2` strictly in memory to verify
    archive integrity, media manifest JSON, SQLite tables, indexes, and foreign relationships.
    """
    if not apkg_bytes:
        raise FlashcardExportIntegrityError("Generated Anki package is empty.")

    zip_buf = io.BytesIO(apkg_bytes)
    try:
        with zipfile.ZipFile(zip_buf, "r") as zf:
            bad_member = zf.testzip()
            if bad_member is not None:
                raise FlashcardExportIntegrityError(f"Corrupt ZIP member detected: {bad_member}")

            names = set(zf.namelist())
            if "collection.anki2" not in names or "media" not in names:
                raise FlashcardExportIntegrityError("Anki package missing required entries.")

            media_raw = zf.read("media").decode("utf-8")
            media_obj = json.loads(media_raw)
            if not isinstance(media_obj, dict):
                raise FlashcardExportIntegrityError("Invalid media manifest JSON in Anki package.")

            anki2_bytes = zf.read("collection.anki2")
    except FlashcardExportIntegrityError:
        raise
    except Exception as exc:
        raise FlashcardExportIntegrityError("Generated Anki ZIP archive failed verification.") from exc
    finally:
        zip_buf.close()

    vconn = sqlite3.connect(":memory:")
    try:
        vconn.deserialize(anki2_bytes)
        cur = vconn.cursor()

        integrity_row = cur.execute("PRAGMA integrity_check").fetchone()
        if not integrity_row or integrity_row[0] != "ok":
            raise FlashcardExportIntegrityError("SQLite integrity check failed for collection.anki2.")

        tables = {
            row[0]
            for row in cur.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        required_tables = {"col", "notes", "cards", "revlog", "graves"}
        if not required_tables.issubset(tables):
            raise FlashcardExportIntegrityError("Anki collection missing required schema tables.")

        col_row = cur.execute("SELECT ver, models, decks FROM col WHERE id = 1").fetchone()
        if not col_row or col_row[0] != ANKI_COLLECTION_SCHEMA_VERSION:
            raise FlashcardExportIntegrityError("Invalid Anki collection metadata row.")

        models_map = json.loads(col_row[1])
        decks_map = json.loads(col_row[2])

        orphan_cards = cur.execute(
            "SELECT COUNT(*) FROM cards LEFT JOIN notes ON cards.nid = notes.id WHERE notes.id IS NULL"
        ).fetchone()[0]
        if orphan_cards != 0:
            raise FlashcardExportIntegrityError("Orphaned card references found in collection.anki2.")

        note_mids = {str(r[0]) for r in cur.execute("SELECT DISTINCT mid FROM notes").fetchall()}
        if not note_mids.issubset(set(models_map.keys())):
            raise FlashcardExportIntegrityError("Card note model references missing from col.models.")

        card_dids = {str(r[0]) for r in cur.execute("SELECT DISTINCT did FROM cards").fetchall()}
        if not card_dids.issubset(set(decks_map.keys())):
            raise FlashcardExportIntegrityError("Card deck references missing from col.decks.")

        revlog_count = cur.execute("SELECT COUNT(*) FROM revlog").fetchone()[0]
        if revlog_count != 0:
            raise FlashcardExportIntegrityError("Unexpected revlog entries in exported deck.")
    except FlashcardExportIntegrityError:
        raise
    except Exception as exc:
        raise FlashcardExportIntegrityError("SQLite verification failed for collection.anki2.") from exc
    finally:
        vconn.close()


def render_flashcards_apkg_bytes(
    deck: ExportableDeckContext,
    *,
    max_response_bytes: int = MAX_EXPORT_RESPONSE_BYTES,
) -> Tuple[bytes, str]:
    """Serialize resolved flashcards into a verified, in-memory Anki 2.1 `.apkg` ZIP archive."""
    anki2_bytes = _create_anki_collection_sqlite(deck)

    zip_buf = io.BytesIO()
    try:
        with zipfile.ZipFile(zip_buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("collection.anki2", anki2_bytes)
            zf.writestr("media", b"{}")
        apkg_bytes = zip_buf.getvalue()
    finally:
        zip_buf.close()

    if len(apkg_bytes) > max_response_bytes:
        raise FlashcardExportTooLargeError(
            f"Generated Anki package exceeds maximum allowed size of {max_response_bytes} bytes."
        )

    verify_apkg_bytes_in_memory(apkg_bytes)
    filename = f"{deck.safe_filename_base}-flashcards.apkg"
    return apkg_bytes, filename


def export_flashcards_apkg(
    session: Session,
    syllabus_id: str,
    node_id: Optional[str] = None,
    user_id: Optional[str] = None,
    *,
    max_flashcards: int = MAX_EXPORT_FLASHCARDS,
    max_field_chars: int = MAX_EXPORT_FIELD_CHARS,
    max_response_bytes: int = MAX_EXPORT_RESPONSE_BYTES,
) -> Tuple[bytes, str]:
    """Resolve enrolled flashcards and serialize them into an in-memory verified Anki `.apkg`."""
    deck = get_exportable_flashcards(
        session=session,
        syllabus_id=syllabus_id,
        node_id=node_id,
        user_id=user_id,
        max_flashcards=max_flashcards,
        max_field_chars=max_field_chars,
    )
    return render_flashcards_apkg_bytes(deck, max_response_bytes=max_response_bytes)
