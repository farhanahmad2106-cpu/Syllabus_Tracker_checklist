"""
Deterministic Curriculum Comparison, Transfer Credit Estimation & Prerequisite Gap Analyzer.

Phase 18 — Cycle C: Production-grade analytical comparison engine.
Strictly read-only: Never mutates syllabus hierarchy, completion history, enrollment, or credit records.
Operates on canonical 5-tier academic hierarchy (Year -> Semester -> Subject -> Module -> Subtopic Leaf).
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlmodel import Session, select

from backend.app.database import SyllabusRecord, get_completed_leaf_ids
from backend.app.exceptions import SyllabusNotFoundError
from backend.app.progress import is_subject_enrolled
from backend.app.schemas import (
    CurriculumGapItem,
    HierarchicalSyllabus,
    Module,
    ModuleAlignmentItem,
    Subject,
    SubjectAlignmentItem,
    Subtopic,
    SyllabusComparisonAnalysisResponse,
)

# Configurable Algorithm Thresholds
DEFAULT_LEAF_THRESHOLD: float = 0.45
DEFAULT_SUBJECT_THRESHOLD: float = 0.60
DEFAULT_FULL_MATCH_THRESHOLD: float = 0.80
DEFAULT_MODULE_THRESHOLD: float = 0.40
ALGORITHM_VERSION: str = "1.0.0-deterministic"

TRANSFER_DISCLAIMER: str = (
    "These values are academic planning estimates based on syllabus similarity and recorded completion. "
    "Official transfer-credit decisions are made by the receiving institution."
)

ACADEMIC_STOP_WORDS: Set[str] = {
    "and", "or", "the", "in", "of", "to", "for", "a", "an", "with",
    "intro", "introduction", "basics", "fundamentals", "overview",
    "part", "unit", "module", "chapter", "lecture",
}

# Meaningful academic/technical abbreviations preserved during normalization
PRESERVED_TECHNICAL_TERMS: Set[str] = {
    "sql", "api", "ai", "os", "dbms", "http", "cpu", "gpu", "tcp",
    "ip", "udp", "css", "html", "js", "ts", "ml", "nlp", "iot",
    "oop", "dsa", "c", "cpp", "java", "python", "rust", "go", "r",
}


def normalize_academic_text(text: str) -> str:
    """
    Unicode normalization, case-folding, delimiter conversion, and whitespace collapse.
    Preserves numbers, course codes, and technical abbreviations.
    """
    if not text:
        return ""
    # Unicode KD normalization and lowercasing
    normalized = unicodedata.normalize("NFKD", text).lower()
    # Replace separators, slashes, hyphens, and punctuation with spaces
    cleaned = re.sub(r"[^\w\s]", " ", normalized)
    # Collapse repeated whitespace
    return " ".join(cleaned.split())


def tokenize_academic_text(text: str) -> List[str]:
    """
    Tokenizes normalized academic text, removing generic academic stop words
    while strictly preserving technical abbreviations and domain-specific tokens.
    """
    normalized = normalize_academic_text(text)
    if not normalized:
        return []
    raw_tokens = normalized.split()
    tokens: List[str] = []
    for t in raw_tokens:
        if t in PRESERVED_TECHNICAL_TERMS:
            tokens.append(t)
        elif t in ACADEMIC_STOP_WORDS:
            continue
        elif len(t) > 1 or t.isdigit():
            tokens.append(t)
    return tokens


def jaccard_similarity(tokens_a: List[str] | Set[str], tokens_b: List[str] | Set[str]) -> float:
    """Calculate deterministic token Jaccard similarity between two token collections."""
    set_a = set(tokens_a)
    set_b = set(tokens_b)
    if not set_a and not set_b:
        return 1.0
    if not set_a or not set_b:
        return 0.0
    intersection = len(set_a & set_b)
    union = len(set_a | set_b)
    return intersection / union if union > 0 else 0.0


def character_trigram_similarity(text_a: str, text_b: str) -> float:
    """Compute character 3-gram Dice coefficient for typo and spelling resilience."""
    clean_a = normalize_academic_text(text_a).replace(" ", "")
    clean_b = normalize_academic_text(text_b).replace(" ", "")
    if clean_a == clean_b:
        return 1.0
    if len(clean_a) < 3 or len(clean_b) < 3:
        return 1.0 if clean_a == clean_b else 0.0

    trigrams_a = [clean_a[i : i + 3] for i in range(len(clean_a) - 2)]
    trigrams_b = [clean_b[i : i + 3] for i in range(len(clean_b) - 2)]

    set_a = set(trigrams_a)
    set_b = set(trigrams_b)
    intersection = len(set_a & set_b)
    total = len(set_a) + len(set_b)
    return (2.0 * intersection) / total if total > 0 else 0.0


def compute_similarity(
    text_a: str,
    text_b: str,
    code_a: Optional[str] = None,
    code_b: Optional[str] = None,
) -> float:
    """
    Transparent composite similarity scoring in [0.0, 1.0].
    Combines exact title matching, course code matching, token Jaccard, and character 3-grams.
    """
    norm_a = normalize_academic_text(text_a)
    norm_b = normalize_academic_text(text_b)

    if norm_a and norm_a == norm_b:
        return 1.0

    # Course code exact match
    if code_a and code_b:
        clean_code_a = re.sub(r"[\s\-_]", "", code_a.lower())
        clean_code_b = re.sub(r"[\s\-_]", "", code_b.lower())
        if clean_code_a and clean_code_a == clean_code_b:
            return 1.0

    tokens_a = tokenize_academic_text(text_a)
    tokens_b = tokenize_academic_text(text_b)
    jaccard = jaccard_similarity(tokens_a, tokens_b)
    trigram = character_trigram_similarity(text_a, text_b)

    # Weighted combination: 60% token overlap + 40% character trigram
    score = (0.60 * jaccard) + (0.40 * trigram)

    # Check for direct phrase containment (e.g. "Data Structures" inside "Advanced Data Structures")
    if norm_a and norm_b:
        if norm_a in norm_b or norm_b in norm_a:
            containment = min(len(norm_a), len(norm_b)) / max(len(norm_a), len(norm_b))
            score = max(score, containment)

    return min(1.0, max(0.0, score))


class ExtractedSubjectData:
    """Flattened academic data for an enrolled subject."""
    def __init__(self, subject: Subject, semester_title: str):
        self.subject = subject
        self.semester_title = semester_title
        self.credits = self._resolve_credits(subject.credits)
        self.modules: List[Module] = subject.modules or []
        self.leaves: List[Subtopic] = [t for m in self.modules for t in (m.topics or [])]

    @staticmethod
    def _resolve_credits(val: Optional[float]) -> float:
        if val is None or math.isnan(val) or math.isinf(val) or val <= 0:
            return 1.0
        return float(val)


def extract_enrolled_subjects(syllabus: HierarchicalSyllabus) -> List[ExtractedSubjectData]:
    """Collects all enrolled subjects from a 5-tier syllabus, excluding unchosen electives."""
    result: List[ExtractedSubjectData] = []
    for yr in syllabus.years or []:
        for sem in yr.semesters or []:
            for subj in sem.subjects or []:
                if is_subject_enrolled(subj):
                    result.append(ExtractedSubjectData(subj, sem.title))
    return result


def analyze_curriculum_comparison(
    session: Session,
    source_syllabus_id: str,
    target_syllabus_id: str,
    current_user_id: Optional[str] = None,
) -> SyllabusComparisonAnalysisResponse:
    """
    Main analytical comparison engine.
    Compares source_syllabus_id against target_syllabus_id with strict multi-tenant ownership,
    hierarchical candidate matching, 1-to-1 leaf deduplication, credit estimation, and gap generation.
    """
    # Step 1: Validate Ownership & Retrieve Records
    rec_src_stmt = select(SyllabusRecord).where(SyllabusRecord.id == source_syllabus_id)
    rec_tgt_stmt = select(SyllabusRecord).where(SyllabusRecord.id == target_syllabus_id)

    if current_user_id is not None:
        rec_src_stmt = rec_src_stmt.where(SyllabusRecord.user_id == current_user_id)
        rec_tgt_stmt = rec_tgt_stmt.where(SyllabusRecord.user_id == current_user_id)

    rec_src = session.scalar(rec_src_stmt)
    rec_tgt = session.scalar(rec_tgt_stmt)

    if not rec_src:
        raise SyllabusNotFoundError(source_syllabus_id)
    if not rec_tgt:
        raise SyllabusNotFoundError(target_syllabus_id)

    # Guest isolation: If caller is unauthenticated, neither syllabus may belong to an authenticated user
    if current_user_id is None:
        if rec_src.user_id is not None or rec_tgt.user_id is not None:
            raise SyllabusNotFoundError(
                source_syllabus_id if rec_src.user_id is not None else target_syllabus_id
            )

    # Step 2: Parse Canonical Hierarchies
    src_syllabus = HierarchicalSyllabus.model_validate(json.loads(str(rec_src.hierarchy_json)))
    tgt_syllabus = HierarchicalSyllabus.model_validate(json.loads(str(rec_tgt.hierarchy_json)))

    # Step 3: Fetch Source Completion Records
    source_completed_ids = set(get_completed_leaf_ids(session, source_syllabus_id))

    # Step 4: Extract Enrolled Academic Content
    src_subjects = extract_enrolled_subjects(src_syllabus)
    tgt_subjects = extract_enrolled_subjects(tgt_syllabus)

    # Step 5: Candidate Pair Generation & 1-to-1 Subject Matching
    # Precompute pairwise subject similarities
    candidate_pairs: List[Tuple[float, ExtractedSubjectData, ExtractedSubjectData]] = []
    for tgt_subj in tgt_subjects:
        for src_subj in src_subjects:
            title_sim = compute_similarity(
                tgt_subj.subject.title,
                src_subj.subject.title,
                tgt_subj.subject.code,
                src_subj.subject.code,
            )

            # Module title overlap estimate
            tgt_mod_titles = [m.title for m in tgt_subj.modules]
            src_mod_titles = [m.title for m in src_subj.modules]
            tgt_mod_tokens = [tok for t in tgt_mod_titles for tok in tokenize_academic_text(t)]
            src_mod_tokens = [tok for s in src_mod_titles for tok in tokenize_academic_text(s)]
            mod_sim = jaccard_similarity(tgt_mod_tokens, src_mod_tokens) if tgt_mod_tokens and src_mod_tokens else 0.0

            # Composite match strength: 50% title + 50% module similarity
            comp_score = max(title_sim, (0.50 * title_sim) + (0.50 * mod_sim))
            if comp_score >= DEFAULT_SUBJECT_THRESHOLD:
                candidate_pairs.append((comp_score, tgt_subj, src_subj))

    # Greedy stable 1-to-1 matching (deterministic tie-breaking by IDs)
    candidate_pairs.sort(
        key=lambda x: (x[0], x[1].subject.id, x[2].subject.id),
        reverse=True,
    )

    matched_tgt_to_src: Dict[str, Tuple[ExtractedSubjectData, float]] = {}
    used_src_subjects: Set[str] = set()

    for score, tgt_s, src_s in candidate_pairs:
        if tgt_s.subject.id not in matched_tgt_to_src and src_s.subject.id not in used_src_subjects:
            matched_tgt_to_src[tgt_s.subject.id] = (src_s, score)
            used_src_subjects.add(src_s.subject.id)

    # Step 6: Detailed Subject, Module, and Leaf Alignments
    subject_alignments: List[SubjectAlignmentItem] = []
    module_alignments: List[ModuleAlignmentItem] = []
    used_source_leaves: Set[str] = set()

    # Track matched target leaves: tgt_leaf_id -> (src_leaf_id, is_completed)
    target_leaf_matches: Dict[str, Tuple[str, bool]] = {}

    total_target_leaves_count = sum(len(ts.leaves) for ts in tgt_subjects)

    for tgt_subj in tgt_subjects:
        src_match_info = matched_tgt_to_src.get(tgt_subj.subject.id)
        src_subj = src_match_info[0] if src_match_info else None
        subj_sim = src_match_info[1] if src_match_info else 0.0

        subj_matched_leaves = 0
        subj_matched_modules = 0
        completed_matched_leaves_in_subj = 0

        if src_subj:
            # 1-to-1 Module Matching within Aligned Subject
            used_src_mods: Set[str] = set()
            for tgt_mod in tgt_subj.modules:
                best_mod: Optional[Module] = None
                best_mod_score: float = 0.0

                for candidate_src_mod in src_subj.modules:
                    if candidate_src_mod.id in used_src_mods:
                        continue
                    m_sim = compute_similarity(tgt_mod.title, candidate_src_mod.title)
                    if m_sim > best_mod_score and m_sim >= DEFAULT_MODULE_THRESHOLD:
                        best_mod_score = m_sim
                        best_mod = candidate_src_mod

                mod_matched_leaves = 0
                tgt_mod_leaf_ids = [t.id for t in (tgt_mod.topics or [])]

                if best_mod:
                    used_src_mods.add(best_mod.id)
                    subj_matched_modules += 1

                    # 1-to-1 Leaf Matching within Module
                    for tgt_leaf in tgt_mod.topics or []:
                        best_leaf: Optional[Subtopic] = None
                        best_leaf_score: float = 0.0

                        for src_leaf in best_mod.topics or []:
                            if src_leaf.id in used_source_leaves:
                                continue
                            l_sim = compute_similarity(tgt_leaf.title, src_leaf.title)
                            if l_sim > best_leaf_score and l_sim >= DEFAULT_LEAF_THRESHOLD:
                                best_leaf_score = l_sim
                                best_leaf = src_leaf

                        if best_leaf:
                            used_source_leaves.add(best_leaf.id)
                            is_comp = best_leaf.id in source_completed_ids
                            target_leaf_matches[tgt_leaf.id] = (best_leaf.id, is_comp)
                            mod_matched_leaves += 1
                            subj_matched_leaves += 1
                            if is_comp:
                                completed_matched_leaves_in_subj += 1

                # Cross-module fallback within same subject for unassigned target leaves
                for tgt_leaf in tgt_mod.topics or []:
                    if tgt_leaf.id in target_leaf_matches:
                        continue
                    # Search across all available unused leaves in the source subject
                    best_fb_leaf: Optional[Subtopic] = None
                    best_fb_score: float = 0.0
                    for candidate_src_mod in src_subj.modules:
                        for src_leaf in candidate_src_mod.topics or []:
                            if src_leaf.id in used_source_leaves:
                                continue
                            l_sim = compute_similarity(tgt_leaf.title, src_leaf.title)
                            if l_sim > best_fb_score and l_sim >= DEFAULT_LEAF_THRESHOLD:
                                best_fb_score = l_sim
                                best_fb_leaf = src_leaf

                    if best_fb_leaf:
                        used_source_leaves.add(best_fb_leaf.id)
                        is_comp = best_fb_leaf.id in source_completed_ids
                        target_leaf_matches[tgt_leaf.id] = (best_fb_leaf.id, is_comp)
                        mod_matched_leaves += 1
                        subj_matched_leaves += 1
                        if is_comp:
                            completed_matched_leaves_in_subj += 1

                # Determine module status
                mod_leaf_total = len(tgt_mod_leaf_ids)
                if best_mod is None:
                    mod_status = "missing_gap"
                elif mod_leaf_total > 0 and mod_matched_leaves == mod_leaf_total:
                    mod_status = "full_match"
                elif mod_matched_leaves > 0:
                    mod_status = "partial_match"
                else:
                    mod_status = "partial_match" if best_mod_score >= DEFAULT_FULL_MATCH_THRESHOLD else "missing_gap"

                module_alignments.append(
                    ModuleAlignmentItem(
                        source_module_id=best_mod.id if best_mod else None,
                        source_module_title=best_mod.title if best_mod else None,
                        target_subject_id=tgt_subj.subject.id,
                        target_module_id=tgt_mod.id,
                        target_module_title=tgt_mod.title,
                        similarity_percent=round(best_mod_score * 100, 1),
                        matched_leaves_count=mod_matched_leaves,
                        total_target_leaves=mod_leaf_total,
                        module_status=mod_status,
                    )
                )

        # Subject Transfer Status & Completion Calculation
        tot_tgt_leaves = len(tgt_subj.leaves)
        leaf_coverage_ratio = (subj_matched_leaves / tot_tgt_leaves) if tot_tgt_leaves > 0 else 1.0

        if src_subj is None or subj_sim < DEFAULT_SUBJECT_THRESHOLD:
            transfer_status = "missing_gap"
        elif subj_sim >= DEFAULT_FULL_MATCH_THRESHOLD and leaf_coverage_ratio >= 0.80:
            transfer_status = "full_match"
        else:
            transfer_status = "partial_match"

        source_comp_pct = (
            round((completed_matched_leaves_in_subj / subj_matched_leaves) * 100, 1)
            if subj_matched_leaves > 0
            else 0.0
        )

        subject_alignments.append(
            SubjectAlignmentItem(
                source_subject_id=src_subj.subject.id if src_subj else None,
                source_subject_title=src_subj.subject.title if src_subj else None,
                target_subject_id=tgt_subj.subject.id,
                target_subject_title=tgt_subj.subject.title,
                similarity_percent=round(subj_sim * 100, 1),
                matched_leaves_count=subj_matched_leaves,
                total_target_leaves=tot_tgt_leaves,
                matched_modules_count=subj_matched_modules,
                total_target_modules=len(tgt_subj.modules),
                target_credits=tgt_subj.credits,
                source_completion_percent=source_comp_pct,
                transfer_status=transfer_status,
            )
        )

    # Step 7: Curriculum Overlap & Credit Mathematics
    matched_target_leaf_count = len(target_leaf_matches)
    overall_overlap_pct = (
        round((matched_target_leaf_count / total_target_leaves_count) * 100, 1)
        if total_target_leaves_count > 0
        else 0.0
    )

    total_target_credits = sum(ts.credits for ts in tgt_subjects)

    # Equivalence credits: Target subjects with transfer_status in full_match or partial_match
    syllabus_equiv_credits = sum(
        align.target_credits
        for align in subject_alignments
        if align.transfer_status in ("full_match", "partial_match")
    )

    # Completed transfer credits: Equivalent subjects where 100% of matched leaves are completed
    completed_transfer_credits = sum(
        align.target_credits
        for align in subject_alignments
        if align.transfer_status in ("full_match", "partial_match")
        and align.source_completion_percent >= 100.0
        and align.matched_leaves_count > 0
    )

    estimated_transfer_credits = completed_transfer_credits

    # Step 8: Structured Gap Generation & Deterministic Catch-Up Ordering
    curriculum_gaps: List[CurriculumGapItem] = []
    order_idx = 1

    # 1. Missing Subjects
    for align in subject_alignments:
        if align.transfer_status == "missing_gap":
            tgt_subj_data = next((ts for ts in tgt_subjects if ts.subject.id == align.target_subject_id), None)
            missing_ids = [leaf.id for leaf in (tgt_subj_data.leaves if tgt_subj_data else [])]
            missing_titles = [leaf.title for leaf in (tgt_subj_data.leaves if tgt_subj_data else [])]
            curriculum_gaps.append(
                CurriculumGapItem(
                    gap_id=f"gap_subj_{align.target_subject_id}",
                    gap_type="missing_subject",
                    target_subject_id=align.target_subject_id,
                    target_subject_title=align.target_subject_title,
                    missing_leaf_ids=missing_ids,
                    missing_leaf_titles=missing_titles,
                    gap_severity="high",
                    target_coverage_percent=0.0,
                    recommended_order=order_idx,
                    prerequisite_gap=False,
                    explanation=(
                        f"Target course '{align.target_subject_title}' has no equivalent course in the source curriculum. "
                        f"All {len(missing_ids)} topic(s) must be taken."
                    ),
                )
            )
            order_idx += 1

    # 2. Missing Modules (in matched subjects)
    for mod_align in module_alignments:
        if mod_align.module_status == "missing_gap":
            # Locate parent target subject
            parent_subj = next(
                (ts for ts in tgt_subjects if any(m.id == mod_align.target_module_id for m in ts.modules)),
                None,
            )
            if parent_subj and matched_tgt_to_src.get(parent_subj.subject.id):
                # Only report as missing module if parent subject is partially/fully matched
                tgt_mod = next(m for m in parent_subj.modules if m.id == mod_align.target_module_id)
                missing_ids = [leaf.id for leaf in (tgt_mod.topics or []) if leaf.id not in target_leaf_matches]
                missing_titles = [leaf.title for leaf in (tgt_mod.topics or []) if leaf.id not in target_leaf_matches]

                curriculum_gaps.append(
                    CurriculumGapItem(
                        gap_id=f"gap_mod_{mod_align.target_module_id}",
                        gap_type="missing_module",
                        target_subject_id=parent_subj.subject.id,
                        target_subject_title=parent_subj.subject.title,
                        target_module_id=mod_align.target_module_id,
                        target_module_title=mod_align.target_module_title,
                        missing_leaf_ids=missing_ids,
                        missing_leaf_titles=missing_titles,
                        gap_severity="high",
                        target_coverage_percent=0.0,
                        recommended_order=order_idx,
                        prerequisite_gap=False,
                        explanation=(
                            f"Module '{mod_align.target_module_title}' in '{parent_subj.subject.title}' has no direct coverage in the source curriculum."
                        ),
                    )
                )
                order_idx += 1

    # 3. Missing Leaves (granular topic gaps within partially matched modules)
    for tgt_subj in tgt_subjects:
        if tgt_subj.subject.id not in matched_tgt_to_src:
            continue
        for tgt_mod in tgt_subj.modules:
            missing_ids = [leaf.id for leaf in (tgt_mod.topics or []) if leaf.id not in target_leaf_matches]
            missing_titles = [leaf.title for leaf in (tgt_mod.topics or []) if leaf.id not in target_leaf_matches]

            # Only report if module itself wasn't already reported as an entire missing module
            mod_align = next((m for m in module_alignments if m.target_module_id == tgt_mod.id), None)
            if missing_ids and mod_align and mod_align.module_status != "missing_gap":
                curriculum_gaps.append(
                    CurriculumGapItem(
                        gap_id=f"gap_leaves_{tgt_mod.id}",
                        gap_type="missing_leaf",
                        target_subject_id=tgt_subj.subject.id,
                        target_subject_title=tgt_subj.subject.title,
                        target_module_id=tgt_mod.id,
                        target_module_title=tgt_mod.title,
                        missing_leaf_ids=missing_ids,
                        missing_leaf_titles=missing_titles,
                        gap_severity="medium",
                        target_coverage_percent=round(
                            ((len(tgt_mod.topics or []) - len(missing_ids)) / len(tgt_mod.topics or [])) * 100, 1
                        ) if tgt_mod.topics else 0.0,
                        recommended_order=order_idx,
                        prerequisite_gap=False,
                        explanation=(
                            f"{len(missing_ids)} topic(s) in module '{tgt_mod.title}' have no equivalent in the source syllabus."
                        ),
                    )
                )
                order_idx += 1

    # 4. Incomplete Leaves (topic equivalent exists, but was not marked complete in source)
    for tgt_subj in tgt_subjects:
        if tgt_subj.subject.id not in matched_tgt_to_src:
            continue
        for tgt_mod in tgt_subj.modules:
            incomplete_ids = [
                leaf.id
                for leaf in (tgt_mod.topics or [])
                if leaf.id in target_leaf_matches and not target_leaf_matches[leaf.id][1]
            ]
            incomplete_titles = [
                leaf.title
                for leaf in (tgt_mod.topics or [])
                if leaf.id in target_leaf_matches and not target_leaf_matches[leaf.id][1]
            ]

            if incomplete_ids:
                curriculum_gaps.append(
                    CurriculumGapItem(
                        gap_id=f"gap_incomp_{tgt_mod.id}",
                        gap_type="incomplete_leaf",
                        target_subject_id=tgt_subj.subject.id,
                        target_subject_title=tgt_subj.subject.title,
                        target_module_id=tgt_mod.id,
                        target_module_title=tgt_mod.title,
                        incomplete_leaf_ids=incomplete_ids,
                        incomplete_leaf_titles=incomplete_titles,
                        gap_severity="low",
                        target_coverage_percent=round(
                            (len(incomplete_ids) / len(tgt_mod.topics or [])) * 100, 1
                        ) if tgt_mod.topics else 0.0,
                        recommended_order=order_idx,
                        prerequisite_gap=False,
                        explanation=(
                            f"{len(incomplete_ids)} topic(s) in '{tgt_mod.title}' have matching topics in source curriculum but are not yet marked complete."
                        ),
                    )
                )
                order_idx += 1

    return SyllabusComparisonAnalysisResponse(
        source_syllabus_id=source_syllabus_id,
        source_syllabus_title=src_syllabus.title,
        target_syllabus_id=target_syllabus_id,
        target_syllabus_title=tgt_syllabus.title,
        overall_overlap_percent=overall_overlap_pct,
        syllabus_equivalence_credits=round(syllabus_equiv_credits, 1),
        completed_transfer_credits=round(completed_transfer_credits, 1),
        estimated_transfer_credits=round(estimated_transfer_credits, 1),
        total_target_credits=round(total_target_credits, 1),
        eligible_target_subject_count=len(tgt_subjects),
        eligible_source_subject_count=len(src_subjects),
        matched_subject_count=len(matched_tgt_to_src),
        matched_module_count=len([m for m in module_alignments if m.module_status in ("full_match", "partial_match")]),
        matched_target_leaf_count=matched_target_leaf_count,
        total_target_leaf_count=total_target_leaves_count,
        subject_alignments=subject_alignments,
        module_alignments=module_alignments,
        curriculum_gaps=curriculum_gaps,
        algorithm_version=ALGORITHM_VERSION,
        similarity_thresholds={
            "leaf_threshold": DEFAULT_LEAF_THRESHOLD,
            "subject_threshold": DEFAULT_SUBJECT_THRESHOLD,
            "full_match_threshold": DEFAULT_FULL_MATCH_THRESHOLD,
            "module_threshold": DEFAULT_MODULE_THRESHOLD,
        },
        transfer_estimation_disclaimer=TRANSFER_DISCLAIMER,
    )
