"""Deterministic syllabus noise filtering, section state machine, and post-extraction sanitizer.

Removes institutional headers/footers, page numbers, course metadata tables,
table column headers, course objectives, course outcomes (CO1-CO6), examination
schemes, and textbook/reference bibliographies while preserving genuine 5-tier
academic curriculum content.
"""

from __future__ import annotations

import re
from collections import Counter
from typing import Dict, List, Optional, Set, Tuple

from backend.app.schemas import (
    ExtractedCurriculum,
    ExtractedModule,
    ExtractedSemester,
    ExtractedSubject,
    ExtractedSubtopic,
    ExtractedYear,
)


class SectionType:
    """Deterministic section states for syllabus parsing."""

    PREAMBLE = "preamble"
    COURSE_METADATA = "course_metadata"
    SYLLABUS_CONTENT = "syllabus_content"
    COURSE_OBJECTIVES = "course_objectives"
    COURSE_OUTCOMES = "course_outcomes"
    EXAMINATION_SCHEME = "examination_scheme"
    LEARNING_RESOURCES = "learning_resources"
    REFERENCES = "references"
    INSTITUTIONAL_BOILERPLATE = "institutional_boilerplate"


EXCLUDED_SECTIONS: Set[str] = {
    SectionType.PREAMBLE,
    SectionType.COURSE_METADATA,
    SectionType.COURSE_OBJECTIVES,
    SectionType.COURSE_OUTCOMES,
    SectionType.EXAMINATION_SCHEME,
    SectionType.LEARNING_RESOURCES,
    SectionType.REFERENCES,
    SectionType.INSTITUTIONAL_BOILERPLATE,
}

# ---------------------------------------------------------------------------
# Compiled deterministic patterns
# ---------------------------------------------------------------------------

_PAGE_NUMBER_PATTERNS = [
    re.compile(r"^\[\s*page\s*\d+\s*\]$", re.IGNORECASE),
    re.compile(r"^(?:pag)?e\s*\d+\s*\]$", re.IGNORECASE),
    re.compile(r"^page\s*\|\s*\d+(?:\s*(?:of|/)\s*\d+)?$", re.IGNORECASE),
    re.compile(r"^page\s*\d+(?:\s*(?:of|/)\s*\d+)?$", re.IGNORECASE),
    re.compile(r"^[-–—]\s*\d+\s*[-–—]$"),
    re.compile(r"^\d+\s*/\s*\d+$"),
    re.compile(r"^\[\s*\d+\s*\]$"),
]

_INSTITUTIONAL_BOILERPLATE_PATTERNS = [
    re.compile(r"\bnaac\s+accredited\b", re.IGNORECASE),
    re.compile(r"\bnba\s+accredited\b", re.IGNORECASE),
    re.compile(r"\bautonomous\s+institute\b", re.IGNORECASE),
    re.compile(r"\bunder\s+ugc\s+act\b", re.IGNORECASE),
    re.compile(r"\bapproved\s+by\s+aicte\b", re.IGNORECASE),
    re.compile(r"\baffiliated\s+to\b", re.IGNORECASE),
    re.compile(r"\ball\s+rights\s+reserved\b", re.IGNORECASE),
    re.compile(
        r"^unit\s+syllabus\s+detailed\s+learning\s+outcomes\s+and\s+lab\s+exercises\.?$",
        re.IGNORECASE,
    ),
    re.compile(
        r"^internal(?:\s*/\s*external)?\s+examination\s+guidelines\s+and\s+grading\s+scheme\.?$",
        re.IGNORECASE,
    ),
    re.compile(r"^(?:ph|phone|tel|fax|web|website|e-?mail)\s*:\s*.*$", re.IGNORECASE),
    re.compile(r"^(?:https?://|www\.)\S+$", re.IGNORECASE),
    re.compile(r"\b\d{3}\s+g\.?\s*t\.?\s*road\b", re.IGNORECASE),
    re.compile(r"\b(?:pin|zip)\s*[-:]?\s*\d{5,6}\b", re.IGNORECASE),
    re.compile(r",\s*west\s+bengal\s*,?\s*india\b", re.IGNORECASE),
    re.compile(r"^[A-Z0-9\s&.,'-]{6,}\bINSTITUTE\s+OF\s+(?:ENGINEERING|TECHNOLOGY)\b.*$"),
    re.compile(
        r"^curriculum\s+for\s+undergraduate\s+degree\b.*\(w\.e\.f\.\s*ay\s*:",
        re.IGNORECASE,
    ),
]

_TABLE_HEADER_TOKENS: Set[str] = {
    "module",
    "no",
    "no.",
    "sl. no.",
    "sl no",
    "s. no.",
    "module no",
    "module no.",
    "description of topic",
    "description of topics",
    "topic description",
    "topics",
    "topic",
    "contact hrs",
    "contact hrs.",
    "contact hours",
    "hours",
    "hrs",
    "hrs.",
    "lectures",
    "lecture",
    "course contents",
    "course content",
}

_TABLE_HEADER_COMBO_RE = re.compile(
    r"^(?:sl\.?\s*no\.?|module(?:\s*no\.?)?|unit(?:\s*no\.?)?)\s*(?:\||\t|\s{2,}|\s)\s*"
    r"(?:no\.?\s*(?:\||\t|\s{2,}|\s)\s*)?"
    r"(?:description(?:\s+of\s+topics?)?|topics?|contents?)\s*"
    r"(?:(?:\||\t|\s{2,}|\s)\s*(?:contact\s*hrs?\.?|hours?|hrs?\.?|lectures?))?$",
    re.IGNORECASE,
)

# Course metadata key-value patterns
_METADATA_FIELD_PATTERNS: List[Tuple[str, re.Pattern[str]]] = [
    ("course_name", re.compile(r"^(?:course|subject)\s+(?:name|title)\s*[:\-]\s*(.+)$", re.IGNORECASE)),
    ("course_code", re.compile(r"^(?:course|subject)\s+code\s*[:\-]\s*(.+)$", re.IGNORECASE)),
    ("category", re.compile(r"^category\s*[:\-]\s*(.*)$", re.IGNORECASE)),
    ("semester", re.compile(r"^semester\s*[:\-]\s*(.+)$", re.IGNORECASE)),
    ("credits", re.compile(r"^credits?\s*[:\-]\s*(.*)$", re.IGNORECASE)),
    ("ltp", re.compile(r"^l\s*-\s*t\s*-\s*p(?:\s*-\s*s)?\s*[:\-]\s*(.*)$", re.IGNORECASE)),
    ("prerequisites", re.compile(r"^pre-?requisites?\s*[:\-]\s*(.*)$", re.IGNORECASE)),
    ("marks", re.compile(r"^(?:full|total|max(?:imum)?)\s+marks\s*[:\-]\s*(.*)$", re.IGNORECASE)),
    (
        "exam_component",
        re.compile(
            r"^(?:(?:end\s+)?semester\s+examination|continuous\s+assessment|internal\s+assessment|"
            r"practical\s+examination|attendance|theory|sessional)\s*[:\-]\s*\d*.*$",
            re.IGNORECASE,
        ),
    ),
]

# Section boundary headings
_SYLLABUS_CONTENT_HEADING_RE = re.compile(
    r"^(?:course\s+contents?|detailed\s+syllabus|syllabus\s+contents?|modules?)\s*:?\s*$",
    re.IGNORECASE,
)

_COURSE_OBJECTIVES_HEADING_RE = re.compile(
    r"^(?:course\s+objectives?|objectives?\s+of\s+the\s+course)\s*:?\s*$",
    re.IGNORECASE,
)

_COURSE_OUTCOMES_HEADING_RE = re.compile(
    r"^(?:course\s+outcomes?(?:\s*\(cos?\))?|learning\s+outcomes?)\s*:?\s*$",
    re.IGNORECASE,
)

_CO_CODE_LINE_RE = re.compile(
    r"^(?:CO\s*[-–:.]?\s*[1-9]\d*(?:\s*[:\-–.]\s*|\s+).*|after\s+completion\s+of\s+(?:the\s+)?course\b.*)$",
    re.IGNORECASE,
)

_EXAM_SCHEME_HEADING_RE = re.compile(
    r"^(?:examination\s+scheme|evaluation\s+scheme|assessment\s+scheme|grading\s+scheme)\s*:?\s*$",
    re.IGNORECASE,
)

_LEARNING_RESOURCES_HEADING_RE = re.compile(
    r"^(?:learning\s+resources?|text\s*books?|textbook\s+recommended)\s*:?\s*$",
    re.IGNORECASE,
)

_REFERENCES_HEADING_RE = re.compile(
    r"^(?:reference\s+books?|references?|suggested\s+readings?|recommended\s+books?)\s*:?\s*$",
    re.IGNORECASE,
)

# Genuine Module / Unit / Chapter heading
_MODULE_HEADING_RE = re.compile(
    r"^(?:#{1,4}\s*)?(?:module|unit|chapter)\s*[-–:\s]*(\d+|[ivxlcdm]+)\b(?:\s*[:\-–.]\s*(.*))?$",
    re.IGNORECASE,
)

# Book / bibliographic citation pattern (used in post-sanitizer for LLM/fallback parity)
_BIBLIOGRAPHY_CITATION_RE = re.compile(
    r"^(?:\d+[\.\)]\s*)?.+\bby\s+[A-Z][a-zA-Z.\s]{2,}(?:,|\.|;|\(|$)",
)

_PUBLISHER_KEYWORDS_RE = re.compile(
    r"\b(?:pearson|mcgraw[- ]hill|prentice\s+hall|phi\s+learning|wiley|springer|oxford\s+university\s+press|"
    r"cambridge\s+university\s+press|elsevier|cengage|s\.\s*chand|khanna\s+publishers|tmh|isbn|"
    r"\d+(?:st|nd|rd|th)\s+ed(?:ition)?\.?)\b",
    re.IGNORECASE,
)


# ---------------------------------------------------------------------------
# Helper classifiers
# ---------------------------------------------------------------------------


def is_page_number_artifact(line: str) -> bool:
    """Return True if line is a page number or margin artifact."""
    s = line.strip()
    if not s:
        return False
    return any(p.match(s) for p in _PAGE_NUMBER_PATTERNS)


def is_institutional_boilerplate(line: str) -> bool:
    """Return True if line is institutional header/footer/contact boilerplate."""
    s = line.strip()
    if not s:
        return False
    return any(p.search(s) for p in _INSTITUTIONAL_BOILERPLATE_PATTERNS)


def is_table_column_header(line: str) -> bool:
    """Return True if line is a standalone syllabus table column header or header row."""
    s = line.strip()
    if not s:
        return False
    # Never treat a genuine numbered module heading like "Module-1: Quantum Mechanics" as a table header
    if _MODULE_HEADING_RE.match(s):
        return False

    normalized = s.rstrip(":").strip().lower()
    if normalized in _TABLE_HEADER_TOKENS:
        return True

    if _TABLE_HEADER_COMBO_RE.match(s):
        return True

    # Pipe-delimited cells where every cell is a known header token
    if "|" in s:
        cells = [c.strip().rstrip(":").strip().lower() for c in s.split("|") if c.strip()]
        if cells and all(c in _TABLE_HEADER_TOKENS for c in cells):
            return True

    return False


def parse_course_metadata_line(line: str) -> Optional[Tuple[str, str]]:
    """If line is a course metadata key-value field, return (field_key, value); else None."""
    s = line.strip()
    if not s:
        return None
    for key, pattern in _METADATA_FIELD_PATTERNS:
        m = pattern.match(s)
        if m:
            val = m.group(1).strip() if m.lastindex and m.lastindex >= 1 else ""
            return key, val
    return None


def is_module_heading(line: str) -> Optional[Tuple[str, str]]:
    """If line is a genuine Module/Unit/Chapter heading, return (number_str, title_str)."""
    s = line.strip()
    if not s or is_table_column_header(s):
        return None
    m = _MODULE_HEADING_RE.match(s)
    if not m:
        return None
    mod_num = m.group(1).strip()
    mod_rest = (m.group(2) or "").strip()
    return mod_num, mod_rest


def classify_section_heading(line: str) -> Optional[str]:
    """Classify a line if it marks a known section transition."""
    s = line.strip()
    if not s:
        return None
    if _SYLLABUS_CONTENT_HEADING_RE.match(s):
        return SectionType.SYLLABUS_CONTENT
    if _COURSE_OBJECTIVES_HEADING_RE.match(s):
        return SectionType.COURSE_OBJECTIVES
    if _COURSE_OUTCOMES_HEADING_RE.match(s) or _CO_CODE_LINE_RE.match(s):
        return SectionType.COURSE_OUTCOMES
    if _EXAM_SCHEME_HEADING_RE.match(s):
        return SectionType.EXAMINATION_SCHEME
    if _LEARNING_RESOURCES_HEADING_RE.match(s):
        return SectionType.LEARNING_RESOURCES
    if _REFERENCES_HEADING_RE.match(s):
        return SectionType.REFERENCES
    return None


# ---------------------------------------------------------------------------
# Document-aware repeated header/footer detection
# ---------------------------------------------------------------------------


def _normalize_for_repetition(line: str) -> str:
    """Normalize whitespace, punctuation, and page digits for cross-page comparison."""
    s = re.sub(r"\s+", " ", line.strip()).lower()
    # Normalize trailing/embedded page numbers so "Page | 5" and "Page | 6" match
    s = re.sub(r"\b\d+\b", "#", s)
    s = re.sub(r"[^\w\s#]", "", s).strip()
    return s


def remove_repeated_headers_and_footers(pages_text: List[str]) -> List[str]:
    """
    Detect and remove repeated running headers and footers across >= 3 distinct pages.
    Conservative: combines repetition count (>= 3 pages) with header/footer page position
    and avoids removing genuine syllabus module/topic content.
    """
    if len(pages_text) < 3:
        return pages_text

    top_page_sets: Dict[str, Set[int]] = {}
    bottom_page_sets: Dict[str, Set[int]] = {}

    excluded_prefixes = (
        "unit",
        "module",
        "chapter",
        "course name",
        "course code",
        "subject",
        "year",
        "sem",
        "topic",
        "#",
        "*",
    )

    for page_idx, page_str in enumerate(pages_text):
        lines = [ln.strip() for ln in page_str.splitlines() if ln.strip()]
        if not lines:
            continue
        for ln in lines[:4]:
            if any(ln.lower().startswith(p) for p in excluded_prefixes):
                continue
            norm = _normalize_for_repetition(ln)
            if len(norm) >= 4:
                top_page_sets.setdefault(norm, set()).add(page_idx)

        for ln in lines[-3:]:
            if any(ln.lower().startswith(p) for p in excluded_prefixes):
                continue
            norm = _normalize_for_repetition(ln)
            if len(norm) >= 4:
                bottom_page_sets.setdefault(norm, set()).add(page_idx)

    repeated_top: Set[str] = {
        norm for norm, pg_set in top_page_sets.items() if len(pg_set) >= 3
    }
    repeated_bottom: Set[str] = {
        norm for norm, pg_set in bottom_page_sets.items() if len(pg_set) >= 3
    }

    if not repeated_top and not repeated_bottom:
        return pages_text

    cleaned_pages: List[str] = []
    for page_str in pages_text:
        lines = page_str.splitlines()
        non_empty_indices = [i for i, ln in enumerate(lines) if ln.strip()]
        top_cut = set(non_empty_indices[:4])
        bot_cut = set(non_empty_indices[-3:])

        filtered: List[str] = []
        for idx, line in enumerate(lines):
            s = line.strip()
            if not s:
                filtered.append(line)
                continue
            norm = _normalize_for_repetition(s)
            if idx in top_cut and norm in repeated_top:
                continue
            if idx in bot_cut and norm in repeated_bottom:
                continue
            filtered.append(line)
        cleaned_pages.append("\n".join(filtered))

    return cleaned_pages


def clean_syllabus_text(raw_text: str) -> str:
    """
    Line-level deterministic cleaning of page-number artifacts and institutional boilerplate.
    Preserves genuine academic content, numbered module topics, and equations.
    """
    if not raw_text:
        return ""

    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    cleaned_lines: List[str] = []

    for line in text.splitlines():
        s = line.strip()
        if not s:
            cleaned_lines.append("")
            continue
        if is_page_number_artifact(s):
            continue
        if is_institutional_boilerplate(s):
            continue
        cleaned_lines.append(line)

    result = "\n".join(cleaned_lines)
    result = re.sub(r"\n[ \t]*\n(?:[ \t]*\n)+", "\n\n", result)
    return result.strip()


# ---------------------------------------------------------------------------
# Post-extraction deterministic sanitizer (shared across rule-based & LLM)
# ---------------------------------------------------------------------------


def is_noise_subtopic_text(text: str) -> bool:
    """
    Determine whether a candidate subtopic title/source_text is administrative,
    pedagogical, bibliographic, or institutional noise that must never become a Tier-5 leaf.
    """
    s = text.strip()
    if not s:
        return True

    if is_page_number_artifact(s):
        return True

    if is_institutional_boilerplate(s):
        return True

    if is_table_column_header(s):
        return True

    if parse_course_metadata_line(s) is not None:
        return True

    section = classify_section_heading(s)
    if section is not None:
        return True

    # Bare CO1..CO6 or objective statements
    if re.match(r"^CO\s*[1-9]\d*\b", s, re.IGNORECASE):
        return True

    if re.match(r"^to\s+(?:understand|apply|utilize|analyze|design|evaluate|develop|demonstrate)\b", s, re.IGNORECASE):
        # Only filter if it looks like a numbered/standalone pedagogical objective sentence
        # ending with a period and without technical subtopic delimiters
        if s.endswith(".") and len(s.split()) >= 5:
            return True

    # Bibliographic textbook entries: "<Title> by <Author>" or publisher/edition metadata
    if _BIBLIOGRAPHY_CITATION_RE.match(s) and (
        _PUBLISHER_KEYWORDS_RE.search(s) or s.endswith(".") or " by " in s
    ):
        return True

    if _PUBLISHER_KEYWORDS_RE.search(s) and re.search(r"\b(?:edition|ed\.|isbn|press|publishers)\b", s, re.IGNORECASE):
        return True

    return False


def sanitize_extracted_curriculum(curriculum: ExtractedCurriculum) -> ExtractedCurriculum:
    """
    Deterministically sanitize an ExtractedCurriculum (from either rule-based or LLM extraction).
    Removes any leaked noise Tier-5 leaves, empty modules, and empty subjects while
    preserving genuine curriculum structure and metadata.
    """
    sanitized_years: List[ExtractedYear] = []

    for year in curriculum.years:
        sanitized_semesters: List[ExtractedSemester] = []
        for sem in year.semesters:
            sanitized_subjects: List[ExtractedSubject] = []
            for subj in sem.subjects:
                # Skip subjects that are actually institutional banners or excluded sections
                if is_institutional_boilerplate(subj.title) or classify_section_heading(subj.title) in EXCLUDED_SECTIONS:
                    continue

                sanitized_modules: List[ExtractedModule] = []
                for mod in subj.modules:
                    if is_table_column_header(mod.title) or classify_section_heading(mod.title) in EXCLUDED_SECTIONS:
                        continue

                    sanitized_topics: List[ExtractedSubtopic] = []
                    for top in mod.topics:
                        if is_noise_subtopic_text(top.title):
                            continue
                        if top.source_text and is_noise_subtopic_text(top.source_text) and top.source_text.strip() == top.title.strip():
                            continue
                        sanitized_topics.append(top)

                    if sanitized_topics:
                        sanitized_modules.append(
                            ExtractedModule(
                                title=mod.title,
                                module_number=mod.module_number,
                                contact_hours=mod.contact_hours,
                                topics=sanitized_topics,
                            )
                        )

                if sanitized_modules:
                    sanitized_subjects.append(
                        ExtractedSubject(
                            title=subj.title,
                            code=subj.code,
                            credits=subj.credits,
                            ltp=subj.ltp,
                            is_lab=subj.is_lab,
                            is_elective=subj.is_elective,
                            elective_group=subj.elective_group,
                            modules=sanitized_modules,
                        )
                    )

            if sanitized_subjects:
                sanitized_semesters.append(
                    ExtractedSemester(
                        title=sem.title,
                        semester_number=sem.semester_number,
                        subjects=sanitized_subjects,
                    )
                )

        if sanitized_semesters:
            sanitized_years.append(
                ExtractedYear(
                    title=year.title,
                    year_number=year.year_number,
                    semesters=sanitized_semesters,
                )
            )

    return ExtractedCurriculum(
        program_title=curriculum.program_title,
        years=sanitized_years,
    )
