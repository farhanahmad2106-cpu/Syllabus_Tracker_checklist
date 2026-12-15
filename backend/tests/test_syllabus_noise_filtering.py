"""Regression tests for deterministic university syllabus noise filtering (v1.9.1).

Covers:
- Institutional page headers/footers and page-number artifacts
- Repeated cross-page header/footer detection
- Course metadata table extraction & isolation (Course Name, Course Code, Credits, L-T-P, Marks)
- Syllabus table column header filtering
- Course Objectives & Course Outcomes (CO1-CO6) exclusion
- Learning Resources, Text Books, and Reference Books exclusion
- Genuine Module (Tier 4) and Subtopic (Tier 5) preservation
- Multi-page section continuity & course boundaries
- LLM and deterministic parser parity through the shared sanitizer
"""

from unittest.mock import patch
import pytest

from backend.app.config import settings
from backend.app.extractor import (
    SYSTEM_EXTRACTION_PROMPT,
    extract_curriculum,
    extract_curriculum_rule_based,
)
from backend.app.parser import ParsedDocument, clean_extracted_syllabus_text, remove_running_headers_and_footers
from backend.app.schemas import (
    ExtractedCurriculum,
    ExtractedModule,
    ExtractedSemester,
    ExtractedSubject,
    ExtractedSubtopic,
    ExtractedYear,
)
from backend.app.validation import canonicalize_extracted_curriculum


def _collect_all_subtopic_titles(curriculum: ExtractedCurriculum) -> list[str]:
    return [
        sub.title
        for y in curriculum.years
        for s in y.semesters
        for subj in s.subjects
        for mod in subj.modules
        for sub in mod.topics
    ]


def _collect_all_subjects(curriculum: ExtractedCurriculum) -> list[ExtractedSubject]:
    return [
        subj
        for y in curriculum.years
        for s in y.semesters
        for subj in s.subjects
    ]


def _build_mckv_synthetic_pages() -> list[tuple[int, str]]:
    """Synthetic multi-page fixture modeled on university B.Tech. syllabi (MCKV format)."""
    header = (
        "MCKV INSTITUTE OF ENGINEERING\n"
        "NAAC Accredited \"A\" Grade\n"
        "Autonomous Institute under UGC Act 1956\n"
        "Approved by AICTE\n"
        "Affiliated to Maulana Abul Kalam Azad University of Technology, West Bengal\n"
        "Curriculum for Undergraduate Degree (B.Tech.) in Computer Science and Engineering (AI and ML) (w.e.f. AY: 2022-23)"
    )
    footer = (
        "243 G.T. Road (N), Liluah, Howrah-711204, West Bengal, India\n"
        "Ph: +91 33 26549315/17\n"
        "Fax:\n"
        "Web: www.mckvie.edu.in/"
    )

    page1 = (
        f"{header}\n"
        "[Page 17]\n"
        "Course Name: Physics\n"
        "Course Code: BS-PH101\n"
        "Category: Basic Science Courses\n"
        "Semester: First\n"
        "Credit: 4.0\n"
        "L-T-P: 3-1-0\n"
        "Pre-Requisites: Mathematics course with vector calculus\n"
        "Full Marks: 100\n"
        "Examination Scheme:\n"
        "Semester Examination: 70\n"
        "Continuous Assessment: 25\n"
        "Attendance: 05\n"
        "Course Objectives:\n"
        "1. To understand convergence of sequence and series.\n"
        "2. To understand limit, continuity and partial derivatives.\n"
        "Course Contents:\n"
        "Module | No. | Description of Topic | Contact Hrs.\n"
        "Module-1: Foundations of Quantum Mechanics (8 Hours)\n"
        "- Introduction to Quantum Physics\n"
        "- Historical Development of Quantum Mechanics\n"
        "- Black Body Radiation\n"
        "- Planck's Hypothesis\n"
        "- Compton Effect\n"
        f"{footer}\n"
        "Page 5 of 35"
    )

    page2 = (
        f"{header}\n"
        "Page | 6\n"
        "Module-2: Schrödinger Wave Equation and Its Applications (10 Hours)\n"
        "- Wave-particle duality and de Broglie wavelength\n"
        "- Time-dependent and time-independent Schrödinger equation\n"
        "Module-6: Laser and Fiber Optics (6 Hours)\n"
        "- Introduction to Laser\n"
        "- Faraday's Law\n"
        "- Maxwell's Equations\n"
        "Course Outcomes (CO):\n"
        "After completion of the course, students will be able to:\n"
        "CO1 Understand basic principles of quantum mechanics.\n"
        "CO2 Apply Schrödinger equation to simple potential problems.\n"
        "CO3 Explain laser operation and optical fiber communication.\n"
        "Learning Resources:\n"
        "Text Books:\n"
        "1. Introduction to Quantum Mechanics by David J. Griffiths.\n"
        f"{footer}\n"
        "- 17 -"
    )

    page3 = (
        f"{header}\n"
        "e 17]\n"
        "2. Quantum Mechanics by Leonard I. Schiff.\n"
        "Reference Books:\n"
        "3. Quantum Physics by A. N. Konar.\n"
        "Course Name: Mathematics-I\n"
        "Course Code: BS-M101\n"
        "Category: Basic Science Courses\n"
        "Semester: First\n"
        "Credit: 4.0\n"
        "L-T-P: 3-1-0\n"
        "Module-1: Calculus and Matrices\n"
        "1. Mean value theorems and Taylor series expansion\n"
        "2. Eigenvalues and eigenvectors of matrices\n"
        "Suggested Reading:\n"
        "1. Higher Engineering Mathematics by B. S. Grewal.\n"
        f"{footer}\n"
        "Page 18"
    )

    return [(17, page1), (18, page2), (19, page3)]


# Test Group A — Institutional Noise
def test_institutional_headers_footers_and_page_numbers_filtered():
    pages = _build_mckv_synthetic_pages()
    doc = ParsedDocument(
        text="\n\n".join(p for _, p in pages),
        pages=pages,
        has_reliable_pages=True,
        source_filename="synthetic_mckv.pdf",
    )
    curriculum = extract_curriculum_rule_based(doc)
    leaves = _collect_all_subtopic_titles(curriculum)
    joined = "\n".join(leaves)

    noise_tokens = [
        "[Page 17]",
        "Page | 6",
        "Page 5 of 35",
        "- 17 -",
        "e 17]",
        "MCKV INSTITUTE OF ENGINEERING",
        "NAAC Accredited",
        "UGC Act 1956",
        "Approved by AICTE",
        "Affiliated to Maulana Abul Kalam Azad",
        "243 G.T. Road",
        "26549315/17",
        "www.mckvie.edu.in",
        "Curriculum for Undergraduate Degree",
    ]
    for token in noise_tokens:
        assert token not in joined, f"Noise token leaked into leaves: {token}"


def test_repeated_headers_preserve_legitimate_repeated_academic_topics():
    pages = [
        "UNIVERSITY BANNER HEADER\nModule-1: Basics\n- Linear Equations\nFOOTER TEXT",
        "UNIVERSITY BANNER HEADER\nModule-2: Intermediate\n- Linear Equations\nFOOTER TEXT",
        "UNIVERSITY BANNER HEADER\nModule-3: Advanced\n- Eigenvalues\nFOOTER TEXT",
    ]
    cleaned = remove_running_headers_and_footers(pages)
    for page in cleaned:
        assert "UNIVERSITY BANNER HEADER" not in page
        assert "FOOTER TEXT" not in page
    assert "Linear Equations" in cleaned[0]
    assert "Linear Equations" in cleaned[1]
    assert "Eigenvalues" in cleaned[2]


# Test Group B — Course Metadata
def test_course_metadata_preserved_on_subjects_and_never_becomes_leaves():
    pages = _build_mckv_synthetic_pages()
    doc = ParsedDocument(
        text="\n\n".join(p for _, p in pages),
        pages=pages,
        has_reliable_pages=True,
        source_filename="synthetic_mckv.pdf",
    )
    curriculum = extract_curriculum_rule_based(doc)
    subjects = _collect_all_subjects(curriculum)
    assert len(subjects) == 2

    physics, math1 = subjects[0], subjects[1]
    assert physics.title == "Physics"
    assert physics.code == "BS-PH101"
    assert physics.credits == 4.0
    assert physics.ltp == "3-1-0"

    assert math1.title == "Mathematics-I"
    assert math1.code == "BS-M101"
    assert math1.credits == 4.0
    assert math1.ltp == "3-1-0"

    leaves = _collect_all_subtopic_titles(curriculum)
    for meta_noise in [
        "Course Name:",
        "Course Code:",
        "Basic Science Courses",
        "Full Marks",
        "Semester Examination",
        "Continuous Assessment",
        "Attendance",
        "Pre-Requisites",
    ]:
        assert all(meta_noise not in leaf for leaf in leaves)


# Test Group C, D, E, F — Table Headers, Objectives, Outcomes, Textbooks
def test_table_headers_objectives_outcomes_and_textbooks_excluded():
    pages = _build_mckv_synthetic_pages()
    doc = ParsedDocument(
        text="\n\n".join(p for _, p in pages),
        pages=pages,
        has_reliable_pages=True,
        source_filename="synthetic_mckv.pdf",
    )
    curriculum = extract_curriculum_rule_based(doc)
    leaves = _collect_all_subtopic_titles(curriculum)
    joined = "\n".join(leaves)

    excluded_items = [
        "Description of Topic",
        "Contact Hrs",
        "To understand convergence",
        "To understand limit",
        "After completion of the course",
        "CO1",
        "CO2",
        "CO3",
        "David J. Griffiths",
        "Leonard I. Schiff",
        "A. N. Konar",
        "B. S. Grewal",
    ]
    for item in excluded_items:
        assert item not in joined, f"Excluded item leaked into Tier-5 leaves: {item}"


# Test Group G & H — Genuine Curriculum Preservation & Multi-Page Continuity
def test_genuine_modules_and_subtopics_preserved_across_pages():
    pages = _build_mckv_synthetic_pages()
    doc = ParsedDocument(
        text="\n\n".join(p for _, p in pages),
        pages=pages,
        has_reliable_pages=True,
        source_filename="synthetic_mckv.pdf",
    )
    curriculum = extract_curriculum_rule_based(doc)
    subjects = _collect_all_subjects(curriculum)
    physics, math1 = subjects[0], subjects[1]

    physics_mod_titles = [m.title for m in physics.modules]
    assert any("Module-1: Foundations of Quantum Mechanics" in t for t in physics_mod_titles)
    assert any("Module-2: Schrödinger Wave Equation" in t for t in physics_mod_titles)
    assert any("Module-6: Laser and Fiber Optics" in t for t in physics_mod_titles)

    physics_leaves = [sub.title for m in physics.modules for sub in m.topics]
    for expected_topic in [
        "Introduction to Quantum Physics",
        "Historical Development of Quantum Mechanics",
        "Black Body Radiation",
        "Planck's Hypothesis",
        "Compton Effect",
        "Introduction to Laser",
        "Faraday's Law",
        "Maxwell's Equations",
    ]:
        assert expected_topic in physics_leaves

    # Numbered genuine topics inside Mathematics-I Module-1 must remain intact
    math_leaves = [sub.title for m in math1.modules for sub in m.topics]
    assert "Mean value theorems and Taylor series expansion" in math_leaves
    assert "Eigenvalues and eigenvectors of matrices" in math_leaves


# Test Group I — LLM and Deterministic Parity
def test_llm_and_deterministic_paths_share_sanitizer(monkeypatch):
    monkeypatch.setattr(settings, "EXTRACTION_PROVIDER", "openai")
    dirty_llm_curriculum = ExtractedCurriculum(
        program_title="B.Tech CSE (AI & ML)",
        years=[
            ExtractedYear(
                title="Academic Year 1",
                year_number=1,
                semesters=[
                    ExtractedSemester(
                        title="Semester 1",
                        semester_number=1,
                        subjects=[
                            ExtractedSubject(
                                title="Physics",
                                code="BS-PH101",
                                modules=[
                                    ExtractedModule(
                                        title="Module-1: Foundations of Quantum Mechanics",
                                        module_number="1",
                                        topics=[
                                            ExtractedSubtopic(title="Black Body Radiation", source_text="Black Body Radiation"),
                                            ExtractedSubtopic(title="Course Code: BS-PH101", source_text="Course Code: BS-PH101"),
                                            ExtractedSubtopic(title="CO1 Understand quantum mechanics.", source_text="CO1 Understand quantum mechanics."),
                                            ExtractedSubtopic(title="Introduction to Quantum Mechanics by David J. Griffiths.", source_text="Introduction to Quantum Mechanics by David J. Griffiths."),
                                            ExtractedSubtopic(title="[Page 17]", source_text="[Page 17]"),
                                        ],
                                    )
                                ],
                            )
                        ],
                    )
                ],
            )
        ],
    )

    doc = ParsedDocument(text="Physics\nBlack Body Radiation", source_filename="llm_test.pdf")
    with patch("backend.app.extractor.extract_curriculum_with_llm", return_value=dirty_llm_curriculum):
        result = extract_curriculum(doc)

    leaves = _collect_all_subtopic_titles(result)
    assert leaves == ["Black Body Radiation"]
    assert "Course Objectives" in SYSTEM_EXTRACTION_PROMPT
    assert "Course Outcomes" in SYSTEM_EXTRACTION_PROMPT

    # Final 5-tier canonicalization also enforces sanitizer
    canonical, _ = canonicalize_extracted_curriculum(
        extracted=dirty_llm_curriculum,
        source_filename="llm_test.pdf",
        source_document_text="Black Body Radiation",
        syllabus_id="syl_test_noise",
    )
    canonical_leaves = [
        top.title
        for y in canonical.years
        for s in y.semesters
        for subj in s.subjects
        for m in subj.modules
        for top in m.topics
    ]
    assert canonical_leaves == ["Black Body Radiation"]
