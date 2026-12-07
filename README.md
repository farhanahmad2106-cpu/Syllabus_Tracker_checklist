# 📚 Hierarchical Syllabus Checklist & Progress Tracker

### A Local-First Academic Management Platform with AI-Powered Syllabus Extraction, Five-Tier Curriculum Navigation, Progress Analytics, and Cross-Platform Study Tools

[![Production](https://img.shields.io/badge/Production-Live-success?style=for-the-badge)](https://z-syllabus.vercel.app)
[![Frontend](https://img.shields.io/badge/Frontend-React%2019-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Backend](https://img.shields.io/badge/Backend-FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Database](https://img.shields.io/badge/Database-SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Mobile](https://img.shields.io/badge/Mobile-Capacitor%207-119EFF?style=for-the-badge&logo=capacitor&logoColor=white)](https://capacitorjs.com/)
[![CI Pipeline](https://github.com/farhanahmad2106-cpu/Syllabus_Tracker_checklist/actions/workflows/ci.yml/badge.svg)](https://github.com/farhanahmad2106-cpu/Syllabus_Tracker_checklist/actions/workflows/ci.yml)

**Hierarchical Syllabus Checklist & Progress Tracker** transforms static university syllabus documents into structured, interactive, and trackable academic curricula.

Upload a PDF, DOCX, DOC, or TXT syllabus, or provide a supported university syllabus URL. The application extracts the curriculum, organizes it into a canonical five-tier academic hierarchy, and generates an interactive checklist with evidence-backed topics, automatic progress calculation, elective enrollment, study planning, revision scheduling, and AI-powered study assistance.

Built with a privacy-conscious, local-first architecture, the platform combines deterministic document processing, configurable local/cloud AI providers, SQLite persistence, offline-first synchronization, and a shared-codebase mobile application.

**Live Application:** https://z-syllabus.vercel.app

---

## 🌐 Production Deployment

| Component | Platform | Endpoint | Status |
|---|---|---|---|
| Web Application | Vercel | [z-syllabus.vercel.app](https://z-syllabus.vercel.app) | 🟢 Live |
| Installable PWA | Vercel | [Open Application](https://z-syllabus.vercel.app) | 🟢 Live |
| REST API | Railway | [Production API](https://syllabustrackerchecklist-production.up.railway.app) | 🟢 Live |
| Interactive API Documentation | Railway / FastAPI | [Swagger UI](https://syllabustrackerchecklist-production.up.railway.app/docs) | 🟢 Live |
| API Liveness | Railway | [GET /health](https://syllabustrackerchecklist-production.up.railway.app/health) | 🟢 Live |
| API Readiness | Railway | [GET /ready](https://syllabustrackerchecklist-production.up.railway.app/ready) | 🟢 Live |

> Production availability and endpoint behavior depend on the current hosting environment. The API health and readiness endpoints provide operational diagnostics.

---

## 📑 Table of Contents

- [Overview](#-overview)
- [Core Philosophy](#-core-philosophy)
- [Five-Tier Curriculum Architecture](#-five-tier-curriculum-architecture)
- [Key Features](#-key-features)
- [Application Architecture](#-application-architecture)
- [Technology Stack](#-technology-stack)
- [Getting Started](#-getting-started)
- [Environment Configuration](#-environment-configuration)
- [AI Provider Configuration](#-ai-provider-configuration)
- [Global Windows CLI](#-global-windows-cli)
- [Offline-First Architecture](#-offline-first-architecture)
- [Phase 15 — Cycle A: Pomodoro Focus Timer & Study Session Analytics](#-phase-15--cycle-a-pomodoro-focus-timer--study-session-analytics)
- [Phase 16: AI Exam Question Generator, Smart Daily Study Agenda & Frontend Bundle Optimization](#-phase-16-ai-exam-question-generator-smart-daily-study-agenda--frontend-bundle-optimization)
- [Phase 17 — Cycle A: Interactive Quiz & Timed Mock Exam Mode, Guided Self-Grading & Offline Synchronization](#-phase-17--cycle-a-interactive-quiz--timed-mock-exam-mode-guided-self-grading--offline-synchronization)
- [Phase 17 — Cycle B: Multi-Syllabus Master Daily Agenda & Cross-Course Study Planner](#-phase-17--cycle-b-multi-syllabus-master-daily-agenda--cross-course-study-planner)
- [Phase 17 — Cycle C: Automated GitHub Actions CI/CD & Cross-Platform Build Verification Pipeline](#-phase-17--cycle-c-automated-github-actions-cicd--cross-platform-build-verification-pipeline)
- [Phase 18 — Cycle A: Automated GitHub Release & Cryptographically Signed Android APK/AAB Pipeline](#-phase-18--cycle-a-automated-github-release--cryptographically-signed-android-apkaab-pipeline)
- [Phase 18 — Cycle B: Google OAuth 2.0 ID-Token Authentication, Secure Multi-User Syllabus Persistence & Zero-File-Bucket Architecture](#-phase-18--cycle-b-google-oauth-20-id-token-authentication-secure-multi-user-syllabus-persistence--zero-file-bucket-architecture)
- [Phase 18 — Cycle B (ii): Spaced-Repetition Smart Notifications & Exam Countdown Reminders](#-phase-18--cycle-b-ii-spaced-repetition-smart-notifications--exam-countdown-reminders)
- [Phase 18 — Cycle C: Syllabus Comparison, Transfer Credit Estimation & Prerequisite Gap Analyzer](#-phase-18--cycle-c-syllabus-comparison-transfer-credit-estimation--prerequisite-gap-analyzer)
- [Phase 19 — Cycle A: AI Study Coach & 7-Day Personalized Remediation Plan Generator](#-phase-19--cycle-a-ai-study-coach--7-day-personalized-remediation-plan-generator)
- [Phase 19 — Cycle B: Natural-Language Syllabus Q&A with Inline Citation Deep-Links](#-phase-19--cycle-b-natural-language-syllabus-qa-with-inline-citation-deep-links)
- [Phase 19 — Cycle C: Exportable PDF & Markdown Semester Progress and Mastery Report Cards](#-phase-19--cycle-c-exportable-pdf--markdown-semester-progress-and-mastery-report-cards)
- [Phase 21 — Cycle A: Native Android Google Sign-In](#-phase-21--cycle-a-native-android-google-sign-in)
- [Phase 21 — Cycle B: Anki & CSV Flashcard Export](#-phase-21--cycle-b-anki--csv-flashcard-export)
- [Phase 21 — Cycle C: Peer Study Groups & Opt-In Accountability Leaderboards](#-phase-21--cycle-c-peer-study-groups--opt-in-accountability-leaderboards)
- [Analytics and Spaced Repetition](#-analytics-and-spaced-repetition)
- [AI Study Assistant and RAG](#-ai-study-assistant-and-rag)
- [Multi-Syllabus Comparison and GPA Planner](#-multi-syllabus-comparison-and-gpa-planner)
- [Mobile Application](#-mobile-application)
- [API and Operational Endpoints](#-api-and-operational-endpoints)
- [Security and Privacy](#-security-and-privacy)
- [Project Structure](#-project-structure)
- [Testing and Quality Assurance](#-testing-and-quality-assurance)
- [End-to-End Testing & Mobile Viewport Audit](#-end-to-end-testing--mobile-viewport-audit)
- [Deployment](#-deployment)
- [Troubleshooting](#-troubleshooting)
- [Roadmap](#-roadmap)
- [Contributing](#-contributing)
- [License](#-license)

---

## 🎯 Overview

University syllabi are commonly distributed as static documents containing semesters, subjects, modules, topics, practical courses, electives, and credit information.

Manually converting these documents into actionable study plans is time-consuming and makes it difficult to track academic progress consistently.

This project solves that problem by converting syllabus documents into a structured academic management system.

### What the application provides

- Automated syllabus document ingestion.
- Deterministic document preprocessing and structured extraction.
- Configurable local and cloud AI extraction providers.
- Five-tier hierarchical curriculum organization.
- Evidence-backed topic extraction and source traceability.
- Elective selection and enrollment management.
- Historical progress preservation.
- Cascading completion and real-time academic analytics.
- Module and subject study deadlines.
- Personal Markdown notes and curated learning resources.
- Multi-format export and database backup.
- University syllabus URL ingestion.
- Installable Progressive Web Application.
- Offline-first persistence and synchronization.
- Study analytics and SM-2 spaced repetition.
- Grounded AI study assistance and flashcard generation.
- Multi-syllabus comparison and GPA/credit planning.
- Native Android and iOS packaging through Capacitor.

### Supported syllabus input formats

| Input | Support | Processing |
|---|---|---|
| PDF | ✅ | Text extraction and page-aware evidence |
| DOCX | ✅ | Structured document parsing |
| DOC | ✅ | Headless LibreOffice conversion |
| TXT | ✅ | Plain-text extraction |
| University Portal URL | ✅ | Secure HTML/document discovery |
| Native Shared Files | ✅ | Android/iOS document sharing integration |
| PWA Shared Files | ✅ | Web Share Target integration |

Scanned PDF processing is available through an optional Docling fallback when enabled and appropriately configured.

---

## 🧠 Core Philosophy

The platform follows six engineering principles.

| Principle | Implementation |
|---|---|
| Local-First | SQLite persistence and IndexedDB offline storage |
| Evidence-Based | Verbatim source excerpts and document offsets |
| Deterministic | Rule-based extraction and reproducible progress calculations |
| AI-Assisted | Configurable local and cloud extraction providers |
| History-Preserving | Historical completion records survive elective changes |
| Cross-Platform | Shared React application across Web, PWA, Android, and iOS |

AI is used as an extraction and reasoning assistant, not as an unrestricted source of academic truth.

Every extracted topic should remain traceable to its original syllabus evidence, with uncertain results marked for review.

---

## 🏗️ Five-Tier Curriculum Architecture

The application uses a strict canonical five-tier academic hierarchy.

```text
DOCUMENT ROOT
│
├── ACADEMIC YEAR (Tier 1)
│   │
│   ├── SEMESTER (Tier 2)
│   │   │
│   │   ├── SUBJECT / COURSE (Tier 3)
│   │   │   │
│   │   │   ├── MODULE / UNIT (Tier 4)
│   │   │   │   │
│   │   │   │   ├── SUBTOPIC / TOPIC (Tier 5)
│   │   │   │   ├── SUBTOPIC / TOPIC (Tier 5)
│   │   │   │   └── SUBTOPIC / TOPIC (Tier 5)
│   │   │   │
│   │   │   └── MODULE / UNIT
│   │   │
│   │   └── SUBJECT / COURSE
│   │
│   └── SEMESTER
│
└── ACADEMIC YEAR
```

### Canonical hierarchy

| Tier | Entity | Responsibility |
|---|---|---|
| Root | Document Container | Holds the imported curriculum |
| Tier 1 | Academic Year | Organizes academic years |
| Tier 2 | Semester | Organizes semester-level curricula |
| Tier 3 | Subject / Course | Represents enrolled academic courses |
| Tier 4 | Module / Unit | Organizes course content |
| Tier 5 | Subtopic / Topic | Represents individually trackable learning units |

The hierarchy is preserved throughout extraction, database persistence, UI navigation, analytics, search, export, and AI retrieval.

### Academic year inference

When academic year information is not explicitly available, semester-to-year inference uses integer arithmetic:

\[
\text{Academic Year} =
\left\lceil \frac{\text{Semester Number}}{2} \right\rceil
\]

Explicitly supplied academic-year information takes precedence over inferred values.

---

## ✨ Key Features

### 1. Deterministic Multi-Format Document Ingestion

Convert academic documents into structured curriculum data.

**Capabilities:**

- PDF parsing using `pypdf`.
- DOCX parsing using `python-docx`.
- Legacy DOC conversion through headless LibreOffice.
- Plain-text processing.
- Optional Docling-based scanned-document fallback.
- Header, footer, and page-number noise removal.
- Split-table reconstruction.
- Document offset tracking.
- Secure temporary file handling.
- Bounded extraction time and retry budgets.

**Configured processing limits:**

| Parameter | Default | Purpose |
|---|---:|---|
| `MAX_UPLOAD_SIZE_MB` | 50 MiB | Maximum upload size |
| `MAX_PDF_PAGES` | 1,000 | PDF page-count validation |
| `MAX_EXTRACTED_TEXT_CHARS` | 1,500,000 | Extracted text boundary |
| `EXTRACTION_TIMEOUT_SECONDS` | 180 | Extraction time limit |
| `EXTRACTION_MAX_RETRIES` | 3 | Bounded retry budget |
| `ENABLE_DOCLING_FALLBACK` | False | Optional scanned-document processing |

These are application defaults and should be verified against the active deployment configuration.

### 2. Hot-Switchable Dual-Provider AI Engine

The extraction engine supports two provider categories.

**Local inference**

- Ollama.
- `llama3.1:8b`.
- `qwen2.5:7b`.
- Instructor-based structured output.

**Cloud inference**

- OpenAI-compatible API endpoints.
- OpenAI.
- Groq.
- OpenRouter.
- Configurable compatible models.

Provider selection is controlled through:

```env
EXTRACTION_PROVIDER=ollama
```

or:

```env
EXTRACTION_PROVIDER=openai
```

The extraction pipeline incorporates:

- Structured Pydantic output.
- Bounded retries.
- Deterministic rule-based fallback.
- Untrusted document-content isolation.
- Prompt-injection resistance.
- Evidence-grounded extraction.
- Human-review status for uncertain results.

### 3. Evidence Traceability and Source Verification

Every extracted Tier 5 topic is designed to preserve its relationship with the original syllabus.

| Field | Purpose |
|---|---|
| `source_text` | Exact verbatim source excerpt |
| `source_page` | One-based physical document page |
| `source_start_offset` | Starting position in canonical document text |
| `source_end_offset` | Ending position in canonical document text |
| `grounding_status` | Evidence verification status |

Supported grounding states:

- `verified`
- `needs_review`

This architecture helps users verify extracted content rather than relying entirely on AI-generated interpretations.

### 4. Elective Course Enrollment

The elective onboarding workflow allows students to select their actual academic enrollment before finalizing the checklist.

**Workflow:**

```text
Syllabus Upload
      │
      ▼
Curriculum Extraction
      │
      ▼
Elective Review
      │
      ▼
Student Enrollment Selection
      │
      ▼
Atomic Enrollment Finalization
      │
      ▼
Active Academic Checklist
```

**Key behavior:**

- Interactive elective onboarding modal.
- Mandatory courses remain enrolled.
- Electives can be included or excluded.
- Excluded electives do not contribute to active progress.
- Historical completion records are preserved.
- Re-enrollment restores previously recorded completion history.

Relevant frontend component:

```text
ElectiveOnboardingModal.tsx
```

Relevant API workflow:

```http
GET  /api/syllabus/{id}/review
POST /api/syllabus/{id}/finalize-enrollment
```

### 5. Contextual Laboratory and Practical Course Handling

The extraction engine identifies laboratory and practical subjects through contextual classification.

```json
{
  "is_lab": true
}
```

**Behavior:**

- Laboratory subjects receive a `Lab Course` badge.
- Lab course branches initialize in a collapsed state.
- Laboratory topics remain part of the standard curriculum hierarchy.
- Completion weighting remains uniform.

Laboratory classification is informational and does not independently modify academic progress calculations.

### 6. Module Contact-Hour Metadata

Module-level declared contact hours are extracted and preserved.

```json
{
  "contact_hours": 12
}
```

**Behavior:**

- Optional integer metadata.
- Informational module badge.
- Displayed only when the value is positive.
- Does not change completion weighting.

### 7. Cascading Tri-State Progress Tracking

The application derives parent completion states from enrolled descendant leaves.

| State | Meaning |
|---|---|
| ☑ Checked | All enrolled descendant leaves completed |
| ◐ Indeterminate | Some enrolled descendant leaves completed |
| ☐ Unchecked | No enrolled descendant leaves completed |

Zero-leaf branches display `0/0` and `0%`.

**Important persistence invariant:**

Only valid Tier 5 leaf completion identifiers are persisted.

Parent completion states and percentages are calculated dynamically from the underlying leaf records.

This avoids inconsistent parent-child completion states.

### 8. Dynamic Academic Analytics

Progress is calculated at every hierarchy level:

- Module.
- Subject.
- Semester.
- Academic Year.
- Overall Program.

The interface provides:

- Completion percentages.
- Completed and remaining topic counts.
- Fractional progress.
- Enrolled-course progress.
- Laboratory workload visibility.
- Overall curriculum completion.

### 9. Adaptive Theme System

The application supports:

- Dark theme.
- Light theme.
- System theme.

Implementation includes:

- Centralized semantic design tokens.
- Persistent theme preference.
- First-paint flash prevention.
- Smooth theme transitions.
- Contrast-conscious UI styling.

Theme preference is stored using:

```text
syllabus_tracker_theme
```

### 10. Global Command Palette and Instant Search

A unified keyboard-driven command palette supports navigation across the application.

**Shortcuts:**

| Platform | Shortcut |
|---|---|
| Windows / Linux | `Ctrl + K` |
| macOS | `Cmd + K` |

Searchable entities include:

- Academic years.
- Semesters.
- Subjects.
- Modules.
- Topics.
- Personal notes.
- Bookmarks and resources.

Additional capabilities:

- Fuzzy search.
- Keyboard navigation.
- Deep hierarchy navigation.
- Automatic tree expansion.
- Contextual entity selection.

### 11. Responsive Mobile Experience

The application supports responsive layouts from approximately 360px to 2560px viewport widths.

Mobile-specific functionality includes:

- Slide-over sidebar drawers.
- Touch-friendly interaction targets.
- Viewport-aware bottom sheets.
- Safe-area inset support.
- Topic notes drawer.
- Responsive academic hierarchy navigation.

---

## 📈 Study Analytics and Spaced Repetition

### Study Activity Tracking

The backend maintains historical study activity records using SQLite.

Relevant event tables:

```text
completion_events
revision_events
```

These records support historical analysis independently of the current checklist state.

### Study Analytics API

```http
GET /api/syllabus/{id}/analytics
```

Provides:

- 14-day study velocity.
- Current study streak.
- Longest study streak.
- Completion history.
- Heuristic exam-risk forecasting.

### SM-2 Spaced Repetition Engine

The platform implements a deterministic `sm2-v1` revision scheduler.

The algorithm calculates review intervals using:

- Previous review history.
- Repetition count.
- Easiness factor.
- Recall performance.
- Review interval.

The easiness factor is bounded:

\[
EF \geq 1.3
\]

### Daily Revision Queue

```http
GET /api/syllabus/{id}/revisions/due
```

Review evaluation shortcuts:

| Key | Rating | Meaning |
|---|---|---|
| `1` | Again | Recall failed |
| `2` | Hard | Difficult recall |
| `3` | Good | Successful recall |
| `4` | Easy | Effortless recall |

The revision scheduler connects topic-level learning progress with long-term memory retention.

---

## 🗺️ Interactive Visual Curriculum Mastery & Prerequisite Dependency Graph (Phase 14 — Cycle C)

The platform includes an interactive, client-side **Visual Curriculum Mastery & Prerequisite Dependency Map** integrated directly into the Analytics Dashboard. It provides students with a visual representation of their enrolled academic journey, semester progressions, module-level breakdowns, and foundation readiness without introducing external network or AI dependencies.

### Key Capabilities

- **Deterministic Academic Graph Engine (`frontend/src/lib/curriculumGraph.ts`)**:
  - Pure TypeScript engine with zero external graph libraries (offline-ready for Web, PWA, Android, and iOS).
  - **Strict Leaf-Weighted Progress**: Subject and semester progress is strictly calculated from leaf topics (`completedEnrolledLeaves / totalEnrolledLeaves * 100`). Academic credits are informational metadata and never bias progress weighting.
  - **Elective Isolation**: Non-enrolled elective subjects and unselected elective branches are strictly excluded from both the visualization and the mastery denominator.
  - **Effective Credit Resolution**: Accurately honors zero-credit subjects (seminars, zero-credit labs) and prioritizes GPA academic plan credit overrides.
  - **Laboratory Differentiation**: Automatically identifies laboratory courses via `is_lab`, course code naming conventions, and title heuristics (`Lab`, `Practical`, `Workshop`, `Studio`).

- **Rule-Based Prerequisite & Academic Progression Inference**:
  - **Rule A (Explicit Sequence)**: Matches course sequences with shared stems using Roman numerals (`I`, `II`), Arabic numbers (`1`, `2`), or standardized course codes (`CS101` $\rightarrow$ `CS201`).
  - **Rule B (Advanced Progression)**: Identifies progression paths such as *Data Structures* $\rightarrow$ *Advanced Data Structures* or *Machine Learning* $\rightarrow$ *Deep Learning*.
  - **Rule C (Core Academic Foundations)**: Curated academic dictionary linking fundamental disciplines (e.g., *Linear Algebra* $\rightarrow$ *Computer Graphics*, *Operating Systems* $\rightarrow$ *Distributed Systems*, *Algorithms* $\rightarrow$ *Artificial Intelligence*).
  - **Rule D (Strict Chronological Acyclic Constraint)**: Enforces that `source.semesterIndex < target.semesterIndex`. Same-semester, backward, or cyclic dependencies are rejected.
  - **Rule E (Confidence Scoring & Explainability)**: Assigns `high`, `medium`, or `low` confidence with transparent explanatory rationale.
  - **Rule F (Foundation Satisfaction Threshold)**: Evaluates prerequisite readiness using `FOUNDATION_SATISFACTION_THRESHOLD = 70%`. Prerequisite edges render as solid emerald lines if $\geq 70\%$ and dashed warning amber lines if $< 70\%$.
  - **Rule G (Deduplication)**: When multiple heuristics match between two subjects, the edge with the highest confidence is preserved.

- **Interactive Visual Canvas (`frontend/src/components/CurriculumMasteryMap.tsx`)**:
  - **Horizontal Semester Columns & Vertical Subject Stacks**: Clean, responsive layout showcasing semester completion stats, enrolled credit tallies, and subject cards.
  - **SVG Cubic Bézier Connectors**: Smooth cubic Bézier spline paths with directional arrowhead markers linking prerequisite subjects across semester columns.
  - **Interactive Dependency Highlighting**: Hovering or focusing a subject highlights upstream prerequisite requirements (amber) and downstream subjects unlocked (blue) while dimming unrelated cards.
  - **Subject Mastery Inspector Drawer**: Clicking any subject reveals comprehensive details including course codes, credits, risk diagnostics, module-level progress breakdown, and a deep-link button.
  - **Deep Syllabus Navigation**: "Jump to Syllabus Tree" transitions directly to the canonical tree workspace, expands all ancestor nodes, and focuses the target subject.
  - **Filtering & Canvas Controls**: Quick-filter pills (*All Enrolled*, *At Risk / Behind*, *In Progress*, *Mastered*), zoom in/out/reset controls, link visibility toggle, and collapsible legend.
  - **Prominent Academic Disclaimer**: Always clearly states: *"Inferred Academic Progression — Not Officially Verified Prerequisites"*.

- **Automated Test Coverage**:
  - 24 unit tests for curriculum graph construction, credit overrides, risk resolution, and inference rules (`frontend/src/__tests__/curriculumGraph.test.ts`).
  - 8 component tests for interactive rendering, filter toggling, SVG connectors, and inspector drawers (`frontend/src/__tests__/CurriculumMasteryMap.test.tsx`).
  - 8 analytics dashboard integration tests covering tab switching and deep navigation (`frontend/src/__tests__/AnalyticsDashboard.test.tsx`).
  - Total: 40 tests passing with 100% type safety and production build verification.

---

## 🗓️ Study Pacing and Target Deadlines

Students can configure completion deadlines for individual modules and subjects.

The application tracks progress against configured target dates.

Supported visual statuses:

- `on-track`
- `ahead`
- `behind`
- `overdue`

The pacing system uses completion progress and study velocity to provide contextual deadline awareness.

---

## 📝 Personal Notes, Resources, and Export

### Markdown Topic Notes

Students can maintain personal notes against individual syllabus topics.

Capabilities:

- Topic-linked Markdown notes.
- Persistent personal notes.
- Searchable notes.
- Resource bookmarks.
- Curated external reference links.

### Multi-Format Export

Supported export formats:

| Format | Purpose |
|---|---|
| Markdown | Readable academic documentation |
| JSON | Structured curriculum data (Schema 2.2) |
| Encrypted Archive (`.json`) | AES-256-GCM encrypted portable snapshot with PBKDF2-HMAC-SHA256 |
| Printable HTML | Self-contained printable syllabus |
| RFC 5545 iCalendar (`.ics`) | Exam deadlines & SM-2 revision schedules |
| Subscribed Calendar Feed | Live synchronization with Google, Apple & Outlook calendars |
| Full Workspace Backup | Full academic snapshot with notes, resources, plans & flashcards |

For comprehensive calendar specifications, event identity algorithms, elective exclusion invariants, and subscription setup guides, refer to [docs/CALENDAR_INTEGRATION.md](file:///c:/Farhan%20Ahmad/Code%20Languages/Mr.%20Z/Anti%20Gravity/Syllabus_Tracker/docs/CALENDAR_INTEGRATION.md).

### Encrypted Schema 2.2 Backup & Cross-Device Restore

The platform provides full-fidelity Schema 2.2 portable exports and cross-device restoration with optional passphrase encryption.

- **Cryptographic Foundation**: AES-256-GCM encryption with PBKDF2-HMAC-SHA256 key derivation (600,000 iterations, 16-byte random salt, 12-byte random nonce, AAD envelope verification). Constant-time verification prevents side-channel analysis.
- **Export Formats**: Standard unencrypted Schema 2.2 JSON or encrypted `.json` archives. Includes complete academic hierarchy, leaf completions, notes, resources, deadlines, SM-2 revision schedules, GPA academic plans, and flashcard decks.
- **Restoration Modes**:
  - `clone`: Creates a new independent syllabus with newly mapped entity IDs and fresh cryptographic tokens.
  - `replace`: Overwrites all completion state, revision schedules, notes, resources, plans, and flashcards of the current syllabus.
  - `merge`: Non-destructively unions completion records, preserves newer revisions, updates notes with timestamp conflict arbitration, and deduplicates flashcards and resources.
- **Backward Compatibility**: Fully backward-compatible with Schema 2.0 and Schema 2.1 legacy backups.

Relevant endpoints:

```http
POST /api/syllabus/{id}/export/archive
GET  /api/syllabus/{id}/export/json
POST /api/syllabus/restore-backup
```

---

## 🔗 Phase 15 — Cycle B: Read-Only Shareable Progress Links

Phase 15 Cycle B introduces **Revocable, Token-Authenticated Read-Only Shareable Progress Links** for syllabi. Authenticated students can generate high-entropy bearer links enabling mentors, academic advisors, and study partners to inspect curriculum progress, mastery percentages, completed topic counts, study streaks, and approved learning resources without needing to authenticate or create an account.

### Key Capabilities & Architectural Guarantees

- **Live Read-Only Progress Snapshot**: The shared URL displays the student's *current, live progress* whenever the link is opened or refreshed, reflecting real-time completions without maintaining a detached or stagnant fork.
- **Strict Read-Only Isolation**: Possession of a share token grants read-only access strictly to the dedicated `GET /api/shared/{token}` endpoint. Share tokens cannot be used to authenticate mutations, update checklist items, edit notes, view other syllabi, or access private user profiles.
- **Zero Exposure of Private Notes**: Student personal notes (`TopicNote`) are **never exposed under any circumstances**, maintaining total study privacy.
- **Opt-In Resource Sharing with URL Sanitization**: Curated reference bookmarks (`TopicResource`) attached to enrolled topics/modules are excluded by default and shared only when the owner explicitly opts in (`include_resources = true`). Even when enabled, URLs are strictly filtered for safe `http://` or `https://` schemes, rejecting any credentials or secret-bearing parameters.
- **Canonical 5-Tier Hierarchy & Elective Exclusion**: The shared view faithfully preserves the Document Root $\rightarrow$ Year $\rightarrow$ Semester $\rightarrow$ Subject $\rightarrow$ Module $\rightarrow$ Subtopic hierarchy. Unenrolled or excluded electives (`is_enrolled == False`) are strictly omitted from the visual tree and progress calculations.
- **Leaf-Only Progress Weighting**: Derived parent percentages match the authoritative progress service (`calculate_syllabus_progress`), weighting each enrolled Tier-5 leaf equally. No parent completion states are independently persisted.
- **Cryptographic Token Lifecycle**:
  - Tokens are generated using Python's CSPRNG (`secrets.token_urlsafe(32)`), providing 256 bits of cryptographic entropy.
  - Plaintext tokens are **never stored in SQLite, never logged, and never returned by status endpoints**; only SHA-256 digests (`hashlib.sha256`) are persisted.
  - Public token verification uses constant-time comparison (`hmac.compare_digest`) to prevent timing side-channel attacks.
  - Link rotation atomically invalidates previous tokens immediately.
  - Revocation immediately disables public access; all invalid, expired, or revoked tokens return HTTP 404 Not Found without leaking internal error details.
- **Security Headers & Cache Protection**: Public responses return `Cache-Control: no-store, max-age=0` and `Referrer-Policy: no-referrer` to prevent browser, CDN, or proxy caching of sensitive academic data.
- **PWA & Offline Compatibility**: The shared progress view works in SPA mode (`/?share=<token>`) without writing tokens to IndexedDB or entering synchronization outboxes.

### API Endpoints

#### 1. Generate or Rotate Share Link (Owner-Only)

```http
POST /api/syllabus/{syllabus_id}/share-link
Content-Type: application/json

{
  "include_resources": false
}
```

**Response (200 OK):**

```json
{
  "share_url": "https://example.com/?share=...",
  "token": "...",
  "include_resources": false,
  "created_at": "2026-11-26T10:00:00Z"
}
```

*Note:* Plaintext bearer tokens are returned exactly once upon initial generation or rotation.

#### 2. Get Share Link Status (Owner-Only)

```http
GET /api/syllabus/{syllabus_id}/share-link
```

**Response (200 OK):**

```json
{
  "share_enabled": true,
  "include_resources": false,
  "created_at": "2026-11-26T10:00:00Z"
}
```

Returns safe status metadata without revealing the plaintext token or stored hash.

#### 3. Revoke Share Link (Owner-Only)

```http
DELETE /api/syllabus/{syllabus_id}/share-link
```

**Response (204 No Content)**

Immediately invalidates public access and clears stored token hashes.

#### 4. Public Shared Syllabus Snapshot (Public Bearer Endpoint)

```http
GET /api/shared/{token}
```

**Response (200 OK):**

```json
{
  "title": "Computer Science & Engineering",
  "created_at": "2026-01-01T00:00:00Z",
  "updated_at": "2026-11-26T10:00:00Z",
  "years": [
    {
      "id": "yr_1",
      "title": "Year 1",
      "year_number": 1,
      "completed_leaves": 12,
      "total_leaves": 24,
      "progress_percent": 50.0,
      "semesters": [ ... ]
    }
  ],
  "analytics": {
    "overall_percentage": 50.0,
    "completed_leaves": 12,
    "total_leaves": 24,
    "total_focus_minutes": 360,
    "current_streak_days": 7
  },
  "resources": null
}
```

### Verification & Testing Instructions

Run the backend verification suite:

```powershell
backend\venv\Scripts\python.exe -m pytest backend/tests/test_shared_progress.py -v
```

Run frontend typecheck and tests:

```powershell
npm --prefix frontend run typecheck
npm --prefix frontend test -- --run
npm --prefix frontend run build
```

---

## 📝 Exam Past-Paper & Practice Question Bank Mapper (Phase 15 — Cycle C)

The platform provides a practice question and previous-year question (PYQ) bank mapper integrated directly into the syllabus hierarchy and analytics engine. It allows students to map past-paper questions, mock exam problems, difficulty levels, exam years, marks, and solution notes directly to canonical curriculum modules and subtopics, and track their preparation readiness independently from leaf completion.

### Key Capabilities & Invariants

1. **Canonical Hierarchy & Attachment Enforcement**:
   - Practice questions may **only** attach to **Tier-4 Modules** or **Tier-5 Subtopic Leaves**.
   - Attachment attempts to Year (Tier 1), Semester (Tier 2), Subject (Tier 3), or non-existent nodes are strictly rejected with HTTP 422 Unprocessable Content.
   - Preserves the canonical 5-tier curriculum tree without modifying node parent-child structures.

2. **Leaf-Only Completion Isolation**:
   - Practice question readiness states (`unattempted`, `needs_practice`, `solved`) are tracked in an isolated subsystem.
   - Solving or resetting questions never changes syllabus leaf completion checkboxes or course progress percentages.
   - Toggling syllabus leaf completion never alters practice question readiness statuses.

3. **Elective Course Exclusion**:
   - Practice questions attached to unselected or unenrolled elective courses (`is_enrolled == False`) remain safely preserved.
   - Unenrolled elective questions are strictly excluded from active readiness calculations, subject-level breakdowns, and aggregate analytics rollups.

4. **Schema 2.2+ Backup & Restore**:
   - **Export**: Emits all practice questions mapped to valid syllabus nodes under `practice_questions` in the backup envelope.
   - **Replace Mode**: Drops old questions and loads the backup questions cleanly.
   - **Merge Mode**: Preserves existing destination questions; deduplicates incoming questions using deterministic fingerprinting (`dest_node_id + ":" + norm_text + ":" + norm_year + ":" + norm_paper`).
   - **Clone Mode**: Generates new syllabus and question IDs (`pq_<uuid>`), remapping node associations to cloned curriculum nodes.
   - **Backward Compatibility**: Restoring older backup envelopes (Schema 2.0/2.1/2.2) lacking the `practice_questions` array completes safely with 0 restored questions.

### REST API Endpoints

#### 1. List Practice Questions

```http
GET /api/syllabus/{syllabus_id}/questions?node_id={node_id}&difficulty={difficulty}&readiness_status={status}
```

Returns filtered questions, overall readiness summary, and per-node count indices:

```json
{
  "questions": [
    {
      "id": "pq_3fa85f64-5717-4562-b3fc-2c963f66afa6",
      "syllabus_id": "syl_1",
      "node_id": "mod_1",
      "question_text": "State and prove Master's Theorem for divide-and-conquer recurrences.",
      "answer_notes": "T(n) = aT(n/b) + f(n); consider cases comparing f(n) with n^(log_b a).",
      "exam_year": 2024,
      "paper_label": "End-Term Paper A",
      "difficulty": "medium",
      "marks": 10.0,
      "readiness_status": "solved",
      "created_at": "2026-11-28T00:00:00Z",
      "updated_at": "2026-11-28T00:00:00Z"
    }
  ],
  "summary": {
    "total": 1,
    "unattempted": 0,
    "needs_practice": 0,
    "solved": 1,
    "readiness_percent": 100.0
  },
  "node_counts": {
    "mod_1": 1
  }
}
```

#### 2. Create Practice Question

```http
POST /api/syllabus/{syllabus_id}/questions
Content-Type: application/json

{
  "node_id": "mod_1",
  "question_text": "State and prove Master's Theorem for divide-and-conquer recurrences.",
  "answer_notes": "Consider cases comparing f(n) with n^(log_b a).",
  "exam_year": 2024,
  "paper_label": "End-Term Paper A",
  "difficulty": "medium",
  "marks": 10.0,
  "readiness_status": "unattempted"
}
```

#### 3. Update Practice Question

```http
PATCH /api/syllabus/{syllabus_id}/questions/{question_id}
Content-Type: application/json

{
  "readiness_status": "solved"
}
```

#### 4. Delete Practice Question

```http
DELETE /api/syllabus/{syllabus_id}/questions/{question_id}
```

#### 5. Exam Readiness Analytics

```http
GET /api/syllabus/{syllabus_id}/questions/readiness
```

Returns aggregate readiness and enrolled subject-level breakdowns:

```json
{
  "overall": {
    "total": 45,
    "unattempted": 10,
    "needs_practice": 15,
    "solved": 20,
    "readiness_percent": 44.44
  },
  "by_subject": [
    {
      "subject_id": "subj_algorithms",
      "subject_name": "Design & Analysis of Algorithms",
      "is_enrolled": true,
      "total_questions": 20,
      "solved_questions": 15,
      "needs_practice_questions": 3,
      "unattempted_questions": 2,
      "readiness_percent": 75.0
    }
  ]
}
```

### Verification & Testing Instructions

Run backend practice questions test suite:

```powershell
backend\venv\Scripts\python.exe -m pytest backend/tests/test_practice_questions.py -v
```

Run frontend typecheck, tests, and production build:

```powershell
npm --prefix frontend run typecheck
npm --prefix frontend test -- src/__tests__/PracticeQuestionsModal.test.tsx
npm --prefix frontend run build
```

---

## ⚡ Phase 16: AI Exam Question Generator, Smart Daily Study Agenda & Frontend Bundle Optimization

Phase 16 transforms the syllabus checklist and question tracker into an intelligent, grounded, and actionable exam-preparation system across three integrated engineering cycles.

### 🧠 Cycle A: AI Exam Question & Mock Paper Generator

- **API Endpoint:** `POST /api/syllabus/{syllabus_id}/questions/generate`
- **Grounded Synthesis Contract:**
  - Extracts verbatim topic excerpts and student notes as authoritative grounding material.
  - Encloses untrusted text inside inert `<untrusted_syllabus_content>` tags to prevent prompt injection.
  - Generates examination questions with exact verbatim `source_quote` references.
  - Strict Tier Validation: Targets must be Tier-4 Modules or Tier-5 Subtopics; Tier 1–3 nodes, foreign nodes, and unenrolled electives are rejected with HTTP 422.
  - **Zero-Hallucination Offline Fallback:** If local Ollama or cloud LLMs are unreachable or offline, the system deterministically extracts clauses and concept definitions from curriculum evidence without hallucinating, tagging them as `deterministic_fallback`.
  - **Deduplication:** Filters out existing questions using normalized text hashing to avoid redundant cards.
  - **Completion Isolation:** Question generation never mutates syllabus completion records or corrupts academic progress metrics.

```http
POST /api/syllabus/{syllabus_id}/questions/generate
Content-Type: application/json

{
  "node_id": "mod_dynamic_programming",
  "count": 3,
  "difficulty": "medium",
  "paper_label": "Midterm AI Mock",
  "exam_year": 2024
}
```

### 📅 Cycle B: Smart Daily Study Agenda & Priority Scheduling

- **API Endpoint:** `GET /api/syllabus/{syllabus_id}/agenda?daily_minutes=90`
- **Deterministic Priority Queues:**
  1. **Queue 1 (Highest):** Overdue deadlines (`days_remaining < 0`) and urgent approaching deadlines ($\le 7$ days).
  2. **Queue 2 (Medium):** Due SM-2 spaced repetition review cards (`next_review_date <= today`).
  3. **Queue 3 (Lower):** Practice question weak spots (`needs_practice`) and unattempted question cards.
- **Cross-Queue Deduplication:** If a topic belongs to multiple queues (e.g. overdue deadline AND due SM-2 review), it is consolidated into a single actionable task item with combined `task_reasons`.
- **Pomodoro Time Allocation:** Allocates tasks in 25-minute study intervals strictly within the selected `daily_target_minutes` budget (30–360 minutes).
- **Interactive UI Panel (`frontend/src/components/DailyAgendaPanel.tsx`):**
  - Integrated directly into the Analytics Dashboard overview tab.
  - Target budget selector pills (`60m`, `90m`, `120m`, `180m`).
  - Readiness score and priority counters.
  - Action buttons: "Start Focus" (launches 25m Pomodoro timer directly for that topic) and "Topic" (deep-navigates into curriculum tree).
  - Unenrolled elective topics are strictly excluded from the study agenda.

### 🚀 Cycle C: Frontend Bundle Code-Splitting & Cold-Start Optimization

- **Route & Component Code-Splitting:**
  - Secondary modals and heavy tools in `App.tsx` lazy-loaded via `React.lazy()` and `<React.Suspense>`:
    - `AnalyticsDashboard`
    - `CurriculumMasteryMap` (in `AnalyticsDashboard.tsx`)
    - `PracticeQuestionsModal`
    - `StudyAssistantDrawer`
    - `FlashcardDeckModal`
    - `CompareSyllabiModal`
    - `AcademicPlanModal`
    - `SharedSyllabusView`
- **Manual Vendor Chunking (`vite.config.ts`):**
  - Configured `vendor-react` and `vendor-lucide` chunk separation.
  - Result: Every single bundle chunk is well under 300 kB (and strictly below the 500 kB threshold).
  - Main initial application bundle size is reduced to ~271 kB (~63 kB gzipped) for instant PWA cold-start and mobile responsiveness.

### Verification Commands

```powershell
# Backend Phase 16 test suite (12 tests)
backend\venv\Scripts\python.exe -m pytest backend/tests/test_phase16_features.py -v

# Frontend Phase 16 test suite (10 tests)
npm --prefix frontend test -- src/__tests__/PracticeQuestionsModal.test.tsx src/__tests__/DailyAgendaPanel.test.tsx --run

# Frontend TypeScript verification
npm --prefix frontend run typecheck

# Production build and chunk size audit
npm --prefix frontend run build
```

---

## ⏱️ Phase 17 — Cycle A: Interactive Quiz & Timed Mock Exam Mode, Guided Self-Grading & Offline Synchronization

Phase 17 introduces a complete, distraction-free examination workflow that bridges practice question banks and exam readiness tracking. Students can launch timed mock exams from enrolled Tier-4 Modules or Tier-5 Subtopics, write grounded responses under timed pressure, evaluate their answers against grounded solution notes through guided self-grading, and synchronize their question readiness and attempt history locally and remotely.

### 🎯 Core Three-Stage Examination Workflow

```
[ Setup Stage ] ─────────► [ Active Timed Exam ] ─────────► [ Guided Self-Grading ] ─────────► [ Readiness Sync & History ]
• Scope: Module/Topic     • Distraction-free runner         • Solution notes & quotes        • Score: ((C + 0.5P)/T)*100
• Filters: All / Weak     • Countdown timer (MM:SS)         • Student answer side-by-side    • Update pq readiness
• Count: 3, 5, 10, All    • Navigation & review flags       • Self-grade: C / P / I          • Outbox sync if offline
• Time limit: 1-240m      • Draft answer persistence        • Mandatory completion check     • Client-attempt idempotency
```

1. **Stage 1: Scope Target & Session Configuration:**
   - **Target Scope Validation:** Targeted node must be an enrolled Tier-4 Module or Tier-5 Subtopic belonging to the active syllabus. Tier 1–3 nodes, foreign nodes, and unenrolled electives are rejected with HTTP `422 Unprocessable Entity`.
   - **Question Filters:** Supports `all` (entire enrolled question bank) and `unattempted_and_needs_practice` (targeting unvisited questions and weak spots).
   - **Exam Sizing:** Configurable counts of 3, 5, 10, or all available questions with deterministic ordering.
   - **Time Limits:** Configurable limits (1–240 minutes) with timestamp-based server expiration (`expires_at`).
2. **Stage 2: Active Timed Examination Runner:**
   - Distraction-free exam view hiding all `answer_notes` and `source_quote` groundings until submission.
   - Timestamp-based countdown timer with visual warning when $\le 20\%$ time remains. Automatic transition to grading when time expires.
   - Local and remote auto-saving of written student responses (`PUT /api/syllabus/{syllabus_id}/exams/{session_id}/answers`).
   - Question navigator with completion checks and review flags.
3. **Stage 3: Guided Self-Grading & Grounding Comparison:**
   - Concluding or expiring the exam triggers session completion (`POST .../exams/{session_id}/finish`), unlocking official `answer_notes` and verbatim `source_quote` citations.
   - Side-by-side or stacked presentation: Student's locked written response vs. official grounded solution notes.
   - Evaluation buttons for each question:
     - **Correct (100%):** Marks question as `solved`.
     - **Partial (50%):** Marks question as `needs_practice`.
     - **Incorrect (0%):** Marks question as `needs_practice`.
   - Dynamic real-time score computation:
     $$\text{Score \%} = \left(\frac{\text{Correct} + 0.5 \times \text{Partial}}{\text{Total Questions}}\right) \times 100$$
4. **Finalization, Idempotency & Readiness Synchronization:**
   - Transactional submission via `POST /api/syllabus/{syllabus_id}/exams/submit`.
   - **Idempotency Guarantee:** Client generates a deterministic `client_attempt_id` per finalization. The backend computes a SHA-256 fingerprint over `(syllabus_id, node_id, total_questions, correct_count, partial_count, incorrect_count, score_percent, results)`. Identical retransmissions return HTTP `200 OK` with the existing attempt record; conflicting payloads with the same `client_attempt_id` are rejected with HTTP `409 Conflict`.
   - **Question Bank Synchronization:** Updates authoritative `readiness_status` on each PracticeQuestion record in the same database transaction.
   - **Immutable History:** Creates an immutable record in `mock_exam_attempts` storing score, question counts, marks, duration, and completion timestamp.
5. **Offline-First Resilience:**
   - If connectivity fails during exam finalization, the attempt payload is queued into IndexedDB outbox with type `SUBMIT_MOCK_EXAM`.
   - The user receives immediate local confirmation with computed score and local readiness preview.
   - Once online, `useOfflineSync` automatically replays `SUBMIT_MOCK_EXAM` transactions to the backend.

### 📐 Academic & Structural Invariants

- **Five-Tier Canonical Hierarchy:** Preserves Year $\to$ Semester $\to$ Subject $\to$ Module $\to$ Subtopic without alteration.
- **Leaf-Only Completion Isolation:** Preserves `UNIQUE(syllabus_id, leaf_id)` and leaf weighting ($w = 1$). Mock exam sessions, grades, and submissions **never** modify syllabus leaf completions, progress percentages, or completion event logs.
- **Elective Exclusion:** Questions belonging to unenrolled electives never enter exam candidate pools, submission evaluations, or readiness summaries.
- **Additive Database Migrations:** Tables `mock_exam_sessions` and `mock_exam_attempts` are created via idempotent DDL in `init_db` with SQLite partial unique index `uq_mock_exam_attempts_syllabus_client_attempt_id` where `client_attempt_id IS NOT NULL`.

### 🔌 API Endpoints

| Method | Endpoint | Description | Status Code |
|---|---|---|---|
| `POST` | `/api/syllabus/{syllabus_id}/exams/start` | Creates a new timed mock exam session | `201 Created` |
| `GET` | `/api/syllabus/{syllabus_id}/exams/history` | Retrieves recent mock exam attempt history | `200 OK` |
| `GET` | `/api/syllabus/{syllabus_id}/exams/{session_id}` | Retrieves session status, timer, and questions | `200 OK` |
| `PUT` | `/api/syllabus/{syllabus_id}/exams/{session_id}/answers` | Persists student draft answer for a question | `200 OK` |
| `POST` | `/api/syllabus/{syllabus_id}/exams/{session_id}/finish` | Concludes exam and unlocks solution notes | `200 OK` |
| `GET` | `/api/syllabus/{syllabus_id}/exams/{session_id}/solutions` | Fetches unlocked solutions for grading | `200 OK` |
| `POST` | `/api/syllabus/{syllabus_id}/exams/submit` | Finalizes grading, logs attempt & updates readiness | `201 Created` / `200 OK` / `409 Conflict` |

### 🧪 Verification & Audit Results

- **Backend Pytest Suite:** `271/271 passed` (Full suite: 350.83s; `backend/tests/test_mock_exams.py` 8/8 passed in 1.34s).
- **Frontend Vitest Suite:** `227/227 passed` across 28 test files (`src/__tests__/MockExamModal.test.tsx` 4/4 passed).
- **TypeScript Typecheck:** `tsc -b` and `tsc --noEmit` exited with code 0 (zero errors).
- **Frontend Production Build:** Code-split into `MockExamModal-Du2ppb5b.js` (30.33 kB, 6.76 kB gzip). Zero JavaScript chunks $> 500\text{ kB}$ (main bundle is 274.66 kB).

```powershell
# Run backend exam test suite
backend\venv\Scripts\python.exe -m pytest backend/tests/test_mock_exams.py -v

# Run frontend exam test suite
npm --prefix frontend test -- src/__tests__/MockExamModal.test.tsx src/__tests__/AnalyticsDashboard.test.tsx --run

# Run frontend production build
npm --prefix frontend run build
```

---

## 🗓️ Phase 17 — Cycle B: Multi-Syllabus Master Daily Agenda & Cross-Course Study Planner

Phase 17 Cycle B unifies daily academic priorities across all active, enrolled syllabi into one deterministic, actionable, and enrollment-aware study agenda. Students managing concurrent degree courses, multi-subject curricula, or cross-disciplinary academic tracks can plan their daily study budget without switching between disconnected syllabi.

### 🧭 Cross-Course Unified Architecture

```
[ Active Syllabi Pool ]
       │
       ▼
[ Enrollment Filter ] ──► (Excludes Unenrolled Electives & Descendant Nodes)
       │
       ▼
[ Candidate Discovery Across 4 Strict Priority Tiers ]
  ├── P1: Urgent & Overdue Target Deadlines (days_remaining <= 7)
  ├── P2: Due SM-2 Spaced-Repetition Reviews (next_review_date <= today)
  ├── P3: Recent Low Mock Exam Scores (latest attempt < 70.0%)
  └── P4: Practice Weak Spots & Unattempted Questions (needs_practice / unattempted)
       │
       ▼
[ Composite Key Deduplication (syllabus_id, node_id) ]
  • Elevates candidate to highest qualifying priority tier
  • Preserves all reasons in canonical task_reasons list
       │
       ▼
[ Deterministic Sorting & Budget Allocation (25m Pomodoro Blocks) ]
  • Allocates complete 25m blocks up to daily_target_minutes (30-360m)
  • Preserves all unscheduled candidate tasks with allocated_minutes = 0
       │
       ▼
[ Execution & Deep Navigation ]
  ├── 1-Click Pomodoro Focus Session (passes target syllabusId to timer)
  └── 1-Click Topic Jump (switches active syllabus, expands tree, highlights node)
```

### 🎯 Key Engineering Capabilities

1. **Deterministic 4-Tier Multi-Syllabus Prioritization:**
   - **P1 (`urgent_deadline`):** Target deadlines that are overdue or due within 7 days ($\le 7\text{d}$). Mapped to incomplete enrolled leaves under target subjects or semesters.
   - **P2 (`sm2_due`):** Enrolled leaf nodes with SM-2 spaced repetition cards due on or before today (`next_review_date <= today`).
   - **P3 (`low_mock_exam`):** Enrolled Tier-4 Modules or Tier-5 Subtopics where the **latest** relevant mock exam attempt scored strictly $< 70.0\%$. Scores of exactly $70.0\%$ do not qualify. Later attempts $\ge 70.0\%$ override and clear earlier low scores.
   - **P4 (`weak_question`):** Question-bank topics with unattempted questions or questions flagged as `needs_practice`.
2. **Deduplication by Composite Key `(syllabus_id, node_id)`:**
   - Multiple independent triggers for the same topic across queues (e.g. urgent deadline AND low mock exam score) are consolidated into a single actionable task.
   - Elevated to the highest qualifying priority rank ($1 \to 2 \to 3 \to 4$) while all reasons are preserved in `task_reasons` (`["urgent_deadline", "low_mock_exam"]`).
3. **Daily Study Budget Allocation (25m Focus Blocks):**
   - Configurable budget between 30 and 360 minutes (default 90m).
   - Only complete 25-minute Pomodoro blocks are scheduled ($\lfloor \text{budget} / 25 \rfloor$). For example, a 90m target allocates exactly 3 blocks = 75m, leaving 15m unallocated remainder.
   - Unscheduled candidate tasks remain visible in the agenda with `is_scheduled = false` and `allocated_minutes = 0`.
4. **Cross-Syllabus Navigation & Pomodoro Focus Launch:**
   - **Jump to Topic:** Automatically switches the active syllabus if needed, navigates to the Curriculum Tree tab, expands all ancestor branches, and scrolls to the highlighted node.
   - **Focus Session:** Direct launch of a 25m Pomodoro focus session referencing the topic and its parent syllabus ID.
5. **Per-Syllabus Distribution Summary:**
   - Real-time breakdown of candidate tasks, scheduled blocks, allocated minutes, and tier counts per active course.

### 📐 Academic & Structural Invariants

- **Five-Tier Canonical Hierarchy:** Preserves Year $\to$ Semester $\to$ Subject $\to$ Module $\to$ Subtopic without alteration.
- **Leaf-Only Completion Isolation:** Preserves `UNIQUE(syllabus_id, leaf_id)` and uniform leaf weighting ($w = 1$). Aggregation is strictly read-only and causes zero completion mutation.
- **Strict Elective Exclusion:** Unenrolled elective subjects and their descendant modules/topics are completely excluded from all candidate pools, counts, and summaries.

### 🔌 API Endpoints

| Method | Endpoint | Description | Query Parameters |
|---|---|---|---|
| `GET` | `/api/agenda/master` | Returns cross-syllabus master study agenda | `daily_minutes` (30–360, default 90), `syllabus_ids` (optional comma-separated IDs) |
| `GET` | `/api/syllabus/{syllabus_id}/agenda` | Returns single-syllabus study agenda | `daily_minutes` (30–360, default 90) |

### 🧪 Verification & Audit Results

- **Backend Pytest Suite:** `277/277 passed` (Full standard suite: 25.96s; `backend/tests/test_master_agenda.py` 7/7 passed in 0.90s).
- **Frontend Vitest Suite:** `228/228 passed` across 28 test files (`src/__tests__/DailyAgendaPanel.test.tsx` 4/4 passed).
- **TypeScript Typecheck:** `tsc -b` and `tsc --noEmit` exited with code 0 (zero errors).
- **Frontend Production Build:** Successful build in 1.84s. Main bundle 275.07 kB; all code-split chunks $< 70\text{ kB}$. Zero chunks $> 500\text{ kB}$.

```powershell
# Run backend master agenda test suite
backend\venv\Scripts\python.exe -m pytest backend/tests/test_master_agenda.py -v

# Run frontend agenda test suite
npm --prefix frontend test -- src/__tests__/DailyAgendaPanel.test.tsx --run

# Run full frontend production build
npm --prefix frontend run build
```

---

## 🚀 Phase 17 — Cycle C: Automated GitHub Actions CI/CD & Cross-Platform Build Verification Pipeline

Phase 17 Cycle C introduces an automated, deterministic GitHub Actions verification pipeline (`.github/workflows/ci.yml`) protecting the project's backend, frontend, and native Android development lifecycle. The pipeline executes automatically on every push to `main`, pull request targeting `main`, and manual dispatch (`workflow_dispatch`).

### 🛡️ Three-Gate Pipeline Architecture

```
                                 [ Push / Pull Request to main ]
                                                │
                       ┌────────────────────────┴────────────────────────┐
                       ▼                                                 ▼
             [ Gate A: backend-verify ]                       [ Gate B: frontend-verify ]
             • Ubuntu Latest · Python 3.12                    • Ubuntu Latest · Node.js 20
             • pip cache with requirements.txt                • npm cache with package-lock.json
             • python -m compileall                           • npm run typecheck (strict tsc)
             • pytest deterministic regression (277 tests)    • vitest run (228 tests across 28 files)
             • Zero external LLM/API dependencies             • vite build (production bundle)
                                                              • scripts/check_bundle_budget.py (<= 500 kB)
                                                              • upload-artifact: frontend-dist
                                                                                 │
                                                                                 ▼
                                                              [ Gate C: android-capacitor-verify ]
                                                              • Ubuntu Latest · JDK 21 (Temurin)
                                                              • download-artifact: frontend-dist
                                                              • npx cap sync android
                                                              • ./gradlew assembleDebug
                                                              • verify app-debug.apk output
                                                              • upload-artifact: android-debug-apk
```

### 📋 Verification Gates & Enforced Standards

1. **Gate A — Backend Verification (`backend-verify`):**
   - **Environment:** Ubuntu Latest runner with Python 3.12 and automated pip dependency caching mapped to `backend/requirements.txt`.
   - **Bytecode Compilation:** Runs `python -m compileall backend/app backend/tests` to catch syntax errors and invalid imports prior to execution.
   - **Deterministic Pytest Suite:** Executes 277 deterministic tests across API endpoints, data models, encryption/cryptography, calendar export, mock exams, study agenda, and pacing metrics using in-memory SQLite fixtures.
   - **Integration Isolation:** The slow integration test `backend/tests/test_large_document_integration.py` (which requires an external Ollama daemon running llama3.1:8b) is safely excluded; all remaining deterministic unit, API, and mock suites execute without external network dependencies.

2. **Gate B — Frontend Verification & Bundle Size Budget (`frontend-verify`):**
   - **Environment:** Ubuntu Latest runner with Node.js 20 and npm cache mapped to `frontend/package-lock.json`.
   - **Deterministic Installation:** Uses `npm --prefix frontend ci` for reproducible dependency resolution.
   - **Strict TypeScript Validation:** Runs `npm --prefix frontend run typecheck` (`tsc --noEmit`).
   - **Vitest Regression Suite:** Executes all 228 frontend tests across 28 test suites in non-watch mode (`npm --prefix frontend test -- --run`).
   - **Production Vite Compilation:** Generates production web assets via `npm --prefix frontend run build`.
   - **Bundle Size Budget Enforcement:** A custom deterministic validator (`scripts/check_bundle_budget.py`) verifies that **every** generated `.js`, `.mjs`, and `.cjs` chunk is strictly below **500 kB decimal (512,000 bytes)**.
   - **Artifact Handoff:** Uploads `frontend/dist/` as artifact `frontend-dist` with a 5-day retention window for downstream native builds.

3. **Gate C — Android Capacitor Build Verification (`android-capacitor-verify`):**
   - **Execution Dependency:** Strictly gated on `needs: [frontend-verify]` so failed web builds never trigger native compilation.
   - **Environment:** Ubuntu Latest runner, Node.js 20, Temurin JDK 21 with Gradle caching, and Android SDK (matching `compileSdkVersion 35`, `targetSdkVersion 35`, `minSdkVersion 23`).
   - **Asset Restoration:** Restores the verified `frontend-dist` artifact directly into `frontend/dist/`.
   - **Capacitor Sync:** Executes `npx --prefix frontend cap sync android` to reflect web assets into native platform code.
   - **Native Compilation:** Compiles the debug APK via `./gradlew assembleDebug` in `frontend/android/`.
   - **Output Verification:** Verifies presence of `frontend/android/app/build/outputs/apk/debug/app-debug.apk` and uploads it as artifact `android-debug-apk`.

### 🔒 Security & Reliability Guarantees

- **Least-Privilege Permissions:** Top-level permissions are strictly locked to `contents: read`.
- **Zero Secret Exposure:** The pipeline requires no production tokens, database credentials, or AI provider keys; pull request code runs unprivileged.
- **Concurrency Control:** Automated cancellation of in-flight superseded runs on the same branch/ref (`cancel-in-progress: true`).

### 🧪 Local Pipeline Verification Commands

```powershell
# 1. Backend Verification
backend\venv\Scripts\python.exe -m compileall backend/app backend/tests
backend\venv\Scripts\python.exe -m pytest backend/tests --ignore=backend/tests/test_large_document_integration.py -v

# 2. Frontend Verification & Bundle Budget
npm --prefix frontend run typecheck
npm --prefix frontend test -- --run
npm --prefix frontend run build
backend\venv\Scripts\python.exe scripts/check_bundle_budget.py frontend/dist --max-bytes 512000

# 3. GitHub Actions Workflow YAML Validation
backend\venv\Scripts\python.exe -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))"
```

---

## 🚀 Phase 18 — Cycle A: Automated GitHub Release & Cryptographically Signed Android APK/AAB Pipeline

Phase 18 Cycle A introduces an automated, tag-triggered release pipeline (`.github/workflows/release-android.yml`) that builds, signs, verifies, and publishes universal Android APK and Android App Bundle (AAB) release artifacts with SHA-256 integrity checksums.

### 🛡️ Release Pipeline Architecture

```
                       [ Push Tag vX.Y.Z / Workflow Dispatch ]
                                          │
                                          ▼
                      [ Step 1: Strict SemVer 2.0.0 Validation ]
                      • Reject branches or non-SemVer tag formats
                      • Verify tag exists and resolves to commit
                                          │
                                          ▼
                      [ Step 2: Secret Preflight Check ]
                      • python scripts/verify_release_secrets.py
                      • Checks presence & Base64 validity of signing keys
                      • Fails immediately before any expensive builds
                                          │
                                          ▼
                      [ Step 3: Frontend Quality & Build Gates ]
                      • Strict TypeScript type check (tsc --noEmit)
                      • Vitest regression suite (228 tests across 28 files)
                      • Production Vite build with baked VITE_API_BASE_URL
                      • Bundle budget gate (<= 500 kB per JS chunk)
                                          │
                                          ▼
                      [ Step 4: Capacitor Platform Synchronization ]
                      • JDK 21 (Temurin) & Android SDK (compileSdk 35)
                      • npx cap sync android
                                          │
                                          ▼
                      [ Step 5: Android Release Compilation ]
                      • ./gradlew assembleRelease bundleRelease
                                          │
                                          ▼
                      [ Step 6: Keystore Decoding & Discovery ]
                      • Dynamic Build Tools discovery (zipalign & apksigner)
                      • Decode ephemeral keystore to $RUNNER_TEMP (chmod 600)
                                          │
                                          ▼
                      [ Step 7: APK Alignment & Cryptographic Signing ]
                      • zipalign 4-byte page alignment
                      • apksigner with v1, v2, and v3 signature schemes
                      • apksigner verify --verbose
                                          │
                                          ▼
                      [ Step 8: AAB Cryptographic Signing ]
                      • jarsigner with SHA-256 & SHA256withRSA
                      • jarsigner -verify --verbose
                                          │
                                          ▼
                      [ Step 9: SHA-256 Checksums & Publication ]
                      • sha256sum SyllabusTracker-${TAG}-release.* > SHA256SUMS.txt
                      • Ephemeral keystore cleanup (if: always())
                      • softprops/action-gh-release@v2
```

### 🔑 Required GitHub Secrets

To sign Android release artifacts, configure these four secrets in your repository:
**Repository → Settings → Secrets and variables → Actions → Repository secrets**

| Secret Name | Description | Example / Format |
| :--- | :--- | :--- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded Android `.jks` release keystore file | Single-line Base64 ASCII string generated via helper |
| `ANDROID_KEYSTORE_PASSWORD` | Password protecting the keystore file | Secret passphrase |
| `ANDROID_KEY_ALIAS` | Private key alias inside the keystore | e.g. `syllabus-release-key` |
| `ANDROID_KEY_PASSWORD` | Password protecting the specific key alias | Secret passphrase |

> [!CAUTION]
> Never commit `.jks` keystores, Base64 output, or passwords to Git. The release pipeline decodes the keystore into an ephemeral file in `$RUNNER_TEMP`, sets restrictive permissions (`chmod 600`), and securely wipes it upon job completion (`if: always()`).

### 🌐 Production API Base URL Configuration

The release workflow bakes the production backend URL into the web bundle:
- **GitHub Repository Variable:** `VITE_API_BASE_URL` (under `Repository → Settings → Secrets and variables → Actions → Variables`).
- **Deterministic Fallback:** If unset, defaults to:
  `https://syllabustrackerchecklist-production.up.railway.app/api`
- **Safety Guard:** Release compilation will fail fast if `VITE_API_BASE_URL` contains `localhost`, `127.0.0.1`, or `0.0.0.0`.

### 🛠️ Keystore Base64 Preparation Helper

Generate the Base64 value for `ANDROID_KEYSTORE_BASE64` using the provided helper:

```bash
# Print Base64 string directly to terminal (ready to copy into GitHub Secret)
python scripts/generate_keystore_base64.py --file /path/to/release-keystore.jks

# Or save to an uncommitted text file
python scripts/generate_keystore_base64.py --file /path/to/release-keystore.jks --output secret_base64.txt
```

### 🏷️ Creating and Publishing an Android Release

#### Automatic Tag Trigger (Recommended)
1. Ensure all local tests pass and your branch is clean.
2. Create and push a valid semantic version tag (SemVer 2.0.0):
   ```bash
   git tag v1.5.0
   git push origin v1.5.0
   ```
3. The release workflow automatically starts, runs all verification gates, signs the binaries, and publishes the release on GitHub.

#### Manual Workflow Dispatch
1. Navigate to **Actions → Release Android (APK & AAB) → Run workflow**.
2. Select target tag (e.g. `v1.5.0`) in the `release_tag` input field.
3. *Note: Manual dispatch rejects publishing directly from a branch; an existing valid SemVer tag is strictly required.*

### 📦 Published Release Assets

Each published release includes:
- `SyllabusTracker-vX.Y.Z-release.apk`: Universal sideloadable Android APK (v1/v2/v3 signed, zipalign 4-byte aligned).
- `SyllabusTracker-vX.Y.Z-release.aab`: Signed Android App Bundle for Google Play distribution.
- `SHA256SUMS.txt`: Cryptographic checksums file for release integrity verification.

### 🔍 Artifact Verification

Verify the integrity of downloaded binaries against `SHA256SUMS.txt`:

```bash
# Linux / macOS
sha256sum -c SHA256SUMS.txt

# Windows PowerShell
Get-FileHash -Algorithm SHA256 .\SyllabusTracker-v1.5.0-release.apk
```

---

## 🔐 Phase 18 — Cycle B: Google OAuth 2.0 ID-Token Authentication, Secure Multi-User Syllabus Persistence & Zero-File-Bucket Architecture

Phase 18 Cycle B introduces production-grade user authentication and strict multi-tenant data isolation, allowing students to persist, synchronize, and securely access their curriculum and study history across multiple devices while strictly adhering to the **Zero-File-Bucket Architecture**.

### 🌟 Key Guarantees & Features

1. **Zero-File-Bucket Architecture:**
   - Ingested syllabus documents (PDF, DOCX, TXT) are parsed in-memory into canonical structured JSON graphs.
   - Original document files are **never** stored in cloud storage buckets (e.g. S3, GCS) or persistent filesystem directories, minimizing storage cost, attack surface, and data leakage risks.

2. **Google OAuth 2.0 ID-Token Authentication:**
   - Client applications authenticate with Google Identity Services (`gsi/client`) and submit a signed ID token to `POST /api/auth/google`.
   - The backend validates signature, issuer (`accounts.google.com`), audience, expiry, subject (`sub`), and verified email status (`email_verified == true`) using official `google-auth` libraries.

3. **Multi-User Data Isolation:**
   - Users are uniquely identified by immutable `google_sub` stored in the `users` table (`usr_<hash>`).
   - Every syllabus document (`syllabi`) contains a foreign key `user_id` referencing `users(id)` with `ON DELETE SET NULL`.
   - Comprehensive multi-tenant isolation ensures User A can never query, modify, delete, or aggregate User B's syllabi, leaf completions, study notes, learning resources, spaced repetition reviews, question banks, or mock exam records.

4. **Session Token Issuance & Verification:**
   - Successful Google authentication issues a cryptographically signed backend session JWT (HS256, 30 days expiry) signed with `APP_SECRET_KEY`.
   - Requests provide this token via `Authorization: Bearer <token>`.

5. **Backward Compatibility & Legacy Claiming:**
   - Pre-existing unowned records (`user_id IS NULL`) remain fully functional in guest/development mode.
   - Idempotent schema migrations run automatically via `init_db()`.
   - Authenticated students can claim unowned local records into their Google account via `POST /api/auth/claim-legacy` with one click.

6. **Offline Sync & Outbox Isolation:**
   - When a user logs out or switches accounts, uncommitted outbox queue items are cleared via `clearAllPendingMutations(userId)` so un-synced offline writes are never replayed against a different account.

---

### ⚙️ Environment Configuration

| Variable | Scope | Description | Default / Example |
| :--- | :--- | :--- | :--- |
| `GOOGLE_CLIENT_ID` | Backend | Primary Google OAuth 2.0 Web Client ID | `123456789-xyz.apps.googleusercontent.com` |
| `GOOGLE_ALLOWED_CLIENT_IDS` | Backend | Comma-separated list of additional client IDs (e.g. Android client ID) | `app.client.id,web.client.id` |
| `APP_SECRET_KEY` | Backend | High-entropy HMAC secret for backend session JWTs (required in production) | Secure 256-bit passphrase |
| `AUTH_REQUIRED` | Backend | Whether authentication is strictly enforced on private endpoints | `false` (dev) / `true` (prod) |
| `ENVIRONMENT` | Backend | Application environment (`development`, `staging`, `production`) | `development` |
| `VITE_GOOGLE_CLIENT_ID` | Frontend | Google OAuth 2.0 Client ID for web sign-in button | `123456789-xyz.apps.googleusercontent.com` |

---

### 📡 API Endpoints

#### 1. Authenticate with Google
```http
POST /api/auth/google
Content-Type: application/json

{
  "id_token": "<google_id_token_jwt>"
}
```
**Response (200 OK):**
```json
{
  "access_token": "<session_jwt>",
  "token_type": "bearer",
  "user": {
    "id": "usr_78a1bc92e340",
    "email": "student@university.edu",
    "name": "Jane Scholar",
    "picture_url": "https://lh3.googleusercontent.com/...",
    "unclaimed_syllabi_count": 1
  },
  "unclaimed_syllabi_count": 1
}
```

#### 2. Get Current Authenticated Profile
```http
GET /api/auth/me
Authorization: Bearer <session_jwt>
```
**Response (200 OK):**
```json
{
  "id": "usr_78a1bc92e340",
  "email": "student@university.edu",
  "name": "Jane Scholar",
  "picture_url": "https://lh3.googleusercontent.com/...",
  "unclaimed_syllabi_count": 0
}
```

#### 3. Claim Legacy Unowned Syllabi
```http
POST /api/auth/claim-legacy
Authorization: Bearer <session_jwt>
```
**Response (200 OK):**
```json
{
  "claimed_count": 1,
  "message": "Successfully claimed 1 legacy syllabus records into your account."
}
```

---

## 🔔 Phase 18 — Cycle B (ii): Spaced-Repetition Smart Notifications & Exam Countdown Reminders

Phase 18 Cycle B (ii) introduces platform-aware, privacy-first smart study notifications and exam countdown reminders for Android/iOS (via Capacitor Local Notifications) and PWA/browsers (via Web Notification API and Service Worker).

### 🌟 Key Capabilities & Guarantees

1. **Deterministic 32-Bit Positive Integer IDs:**
   - Generates collision-resistant, deterministic 31-bit positive integers (`hashStringTo32BitId`) safe for Android Java `int` and Capacitor Local Notifications requirements (`1 <= id <= 2,147,483,647`).
   - Derived deterministically from logical keys: `sm2-daily-{syllabusId}-{YYYY-MM-DD}` and `exam-{syllabusId}-{nodeId}-{offsetDays}-{YYYY-MM-DD}`.

2. **Daily Spaced-Repetition Digest:**
   - Triggers once daily at user-configured local time (default `09:00 AM`).
   - Dynamically checks if `dueRevisionsCount > 0` across enrolled courses, prompting students to maintain their review streak.

3. **Multi-Tier Exam Countdown Alerts:**
   - Automatically schedules reminders at **7 days, 3 days, and 1 day** prior to target exam dates set on modules, subjects, or subtopics.
   - **Local Calendar Date Parsing:** Dates are parsed using local components (`YYYY-MM-DD`), preventing timezone shifts associated with UTC midnight.
   - **Completed Branch Suppression:** If all enrolled leaves under a node are complete (`remaining_leaves === 0`), countdown alerts are suppressed.
   - **Elective Exclusion:** Strict adherence to curriculum enrollment (`is_enrolled === false` or `enrollment_status === 'excluded'` nodes are ignored).

4. **Reconciliation & Ownership Tracking:**
   - Schedules new reminders while canceling obsolete or completed reminders via a dedicated local storage registry (`syllabus_tracker_reminders_registry_v1_{userId}`).
   - Avoids touching external or system notifications not owned by the tracker.

5. **Multi-Tenant User Isolation:**
   - Preferences and scheduled alerts are strictly isolated per user account.
   - On logout or user change, scheduled timers and notifications are automatically cleaned up.

6. **Cross-Platform Delivery:**
   - **Capacitor Native (Android/iOS):** Background alarms fire even when the device is locked or the app is closed.
   - **Web / PWA:** Uses Service Worker `showNotification` or Web `Notification` API with in-session timers, accompanied by a clear banner explaining platform background capabilities.

7. **Accessible Settings Modal & UI Integration:**
   - Header toolbar Bell button with live scheduled count badge (`data-testid="header-reminders-btn"`).
   - Direct shortcut in `AnalyticsDashboard` adjacent to Spaced Repetition Due Queue.
   - `RemindersSettingsModal`: accessible dialog with master switch, daily time picker, category toggles, upcoming reminder preview, and "Send Test Alert" button.
   - Lazy loaded for code splitting, ensuring frontend bundle budget compliance ($\le 512,000$ bytes per chunk).

---

The application can ingest supported web-hosted university syllabi.

Relevant endpoints:

```http
POST /api/scrape/preview
POST /api/scrape/ingest
```

**Capabilities:**

- University portal HTML extraction.
- Syllabus document discovery.
- PDF discovery.
- DOCX discovery.
- Downloadable document processing.
- Preview before ingestion.
- Secure URL validation.

**SSRF defense includes:**

- Private IP address blocking.
- Private subnet restrictions.
- Cloud metadata endpoint blocking.
- URL validation.
- Safe outbound request handling.
- Redirect and destination validation.

Remote URL ingestion is subject to the configured security policy and supported document formats.

---

## ⚖️ Phase 18 — Cycle C: Syllabus Comparison, Transfer Credit Estimation & Prerequisite Gap Analyzer

Phase 18 Cycle C introduces an analytical, directional curriculum comparison engine that evaluates prior academic coursework (`source_syllabus_id`) against a target degree or program curriculum (`target_syllabus_id`).

The analyzer computes deterministic topic overlap, estimates advisory transfer-credit carryover, maps course alignments, identifies curriculum and prerequisite gaps, and provides deep navigation to target modules requiring enrollment or study.

### 🌟 Key Guarantees & Features

1. **Strictly Read-Only Analytical Behavior:**
   - Evaluates curriculum similarities and carryover credits without mutating the database tree, completion records, elective exclusions, or enrolled statuses.
   - Preserves canonical 5-tier academic hierarchy (`Year → Semester → Subject → Module → Subtopic Leaf`).

2. **Deterministic Offline Similarity Engine:**
   - Zero external LLM or network dependency.
   - Combines normalized exact title matching, sanitized course-code matching, token Jaccard similarity ($\ge 0.60$), and character 3-gram Dice coefficients ($\ge 0.50$).
   - Greedy, stable 1-to-1 subject and leaf matching with deterministic ID tie-breaking.

3. **Multi-Tenant User Isolation & Security:**
   - Both `source_syllabus_id` and `target_syllabus_id` must belong to the authenticated user.
   - Cross-user syllabus access attempts return `404 Not Found` without disclosing syllabus existence.
   - Identical IDs are rejected with `422 Unprocessable Content`.

4. **Elective Exclusion & Target-Side Overlap Metrics:**
   - Unenrolled electives (`is_enrolled == False` or `enrollment_status in ['excluded', 'pending']`) are excluded from matching, overlap ratios, and transfer credit sums.
   - Target curriculum serves as the true denominator:
     $$\text{Overall Overlap \%} = \frac{\text{Matched Target Leaves}}{\text{Eligible Target Leaves}} \times 100$$
   - Distinguishes **Equivalence Credits** (matching enrolled courses) from **Completed Transfer Credits** (source subject 100% completed).
   - Clear institutional advisory disclaimer:
     > *"These values are academic planning estimates based on syllabus similarity and recorded completion. Official transfer-credit decisions are made by the receiving institution."*

5. **Prerequisite & Catch-Up Gap Hierarchy:**
   - Categorizes gaps into deterministic types: `missing_subject`, `missing_module`, `missing_leaf`, and `incomplete_leaf`.
   - Severity calculation: `high` (missing whole course or prerequisite), `medium` (partially missing modules), `low` (isolated missing topics).
   - Natural academic curriculum-order catch-up ranking (`recommended_order`).

6. **Interactive Dual-Mode Frontend Modal:**
   - Upgraded lazy-loaded `CompareSyllabiModal.tsx` (< 30 kB chunk size, within the 512 kB budget gate).
   - Tab 1: **Transfer Credit & Gap Analyzer** with Source $\to$ Target selectors, quick-swap button, KPI summary cards, expandable Alignment Matrix, filtered gap pills, and one-click *"Switch to Target & Jump to Module"* navigation.
   - Tab 2: **Multi-Syllabus Overview** preserving 2–4 syllabus side-by-side comparative matrices.

### 🔌 API Endpoint

`POST /api/syllabi/compare-analysis`

**Request Payload:**
```json
{
  "source_syllabus_id": "syl_source_id",
  "target_syllabus_id": "syl_target_id"
}
```

**Response Format:**
```json
{
  "source_syllabus_id": "syl_source_id",
  "source_syllabus_title": "State University - BS CS",
  "target_syllabus_id": "syl_target_id",
  "target_syllabus_title": "City Tech - BS Software Engineering",
  "overall_overlap_percent": 78.5,
  "syllabus_equivalence_credits": 32.0,
  "completed_transfer_credits": 28.0,
  "estimated_transfer_credits": 28.0,
  "total_target_credits": 120.0,
  "eligible_target_subject_count": 30,
  "eligible_source_subject_count": 28,
  "matched_subject_count": 8,
  "matched_module_count": 24,
  "matched_target_leaf_count": 86,
  "total_target_leaf_count": 110,
  "subject_alignments": [],
  "module_alignments": [],
  "curriculum_gaps": [],
  "algorithm_version": "1.0.0-deterministic",
  "similarity_thresholds": {
    "subject_threshold": 0.60,
    "module_threshold": 0.50,
    "leaf_threshold": 0.50,
    "full_match_threshold": 0.85
  },
  "transfer_estimation_disclaimer": "These values are academic planning estimates based on syllabus similarity and recorded completion. Official transfer-credit decisions are made by the receiving institution."
}
```

---

## 🤖 Phase 19 — Cycle A: AI Study Coach & 7-Day Personalized Remediation Plan Generator

Phase 19 Cycle A introduces an academic recovery planning engine that analyzes a student's actual learning history and generates an actionable, day-by-day remediation plan spanning exactly seven days.

The planner synthesizes diagnostic evidence across five distinct academic recovery vectors:
1. **Mock Examination Weaknesses:** Topics with exam scores below 70% or flagged review questions.
2. **Practice Questions In Need of Practice:** Questions marked `needs_practice` or unattempted in enrolled subjects.
3. **Overdue Spaced-Repetition Reviews:** SM-2 cards with `next_review_utc <= now`.
4. **Target Deadlines:** Approaching subject or module completion deadlines within the next 14 days.
5. **Canonical Curriculum Topics:** Active syllabus nodes requiring reinforcement based on syllabus hierarchy.

---

### 🛡️ Strict Academic & Architectural Invariants

| Invariant | Guarantee |
|---|---|
| **Five-Tier Academic Hierarchy** | Every remediation task maps to a real syllabus node within the canonical `Year → Semester → Subject → Module → Subtopic Leaf` hierarchy. No phantom or synthetic nodes are created. |
| **Leaf-Only Completion Isolation** | Remediation task check-offs remain completely isolated from syllabus leaf completion (`UNIQUE(syllabus_id, leaf_id)`, `w = 1`). Completing a study task never alters curriculum completion percentages or leaf mastery states. |
| **Strict Elective Exclusion** | Unenrolled or excluded electives (`is_enrolled == False`, `status in ('excluded', 'pending')`) are strictly pruned from mock exam analysis, question harvesting, review queues, and AI prompts. |
| **Multi-Tenant User Isolation** | All operations require syllabus ownership verification. Accessing unauthorized plans returns a clean `404 Not Found` without disclosing resource existence. |
| **Grounded AI Output & Offline Fallback** | Syllabus text passed to LLMs is enclosed in `<untrusted_syllabus_content>` tags with strict anti-injection system instructions. If the AI provider is unavailable or fails schema validation, the deterministic offline planner guarantees immediate recovery plan delivery. |

---

### 🔌 REST API Endpoints

| Method | Endpoint | Description | Status Codes |
|---|---|---|---|
| `POST` | `/api/syllabus/{syllabus_id}/remediation/generate` | Generates a new 7-day remediation plan using AI or deterministic fallback | `201 Created`, `400 Bad Request`, `404 Not Found`, `422 Unprocessable` |
| `GET` | `/api/syllabus/{syllabus_id}/remediation/latest` | Retrieves the most recent 7-day remediation plan for the syllabus | `200 OK`, `404 Not Found` |
| `PATCH` | `/api/syllabus/{syllabus_id}/remediation/{plan_id}/tasks/{task_id}` | Toggles completion status of a specific remediation task item | `200 OK`, `404 Not Found`, `422 Unprocessable` |

#### Sample Request (`POST /api/syllabus/{syllabus_id}/remediation/generate`)
```json
{
  "daily_minutes_budget": 90,
  "focus_subject_ids": ["sub_cs101_id"],
  "force_deterministic": false
}
```

#### Sample Response (`201 Created`)
```json
{
  "id": "rem_3a1b4c9e8f20",
  "syllabus_id": "syl_academic_2026",
  "user_id": "usr_student_123",
  "daily_minutes_budget": 90,
  "generation_mode": "llm",
  "coach_summary": "Diagnostic Analysis: Prioritized 2 weak mock exam areas in Data Structures and 3 overdue SM-2 spaced repetition cards. Structured 7-day schedule with targeted concept review, active recall drills, and mock re-testing.",
  "days": [
    {
      "day_number": 1,
      "theme": "Diagnostic Foundations & Weak Areas",
      "estimated_minutes": 90,
      "completed_count": 0,
      "total_count": 3,
      "tasks": [
        {
          "id": "rem_d1_t1_a7b8c9d0e1f2",
          "node_id": "leaf_trees_traversal",
          "node_title": "Binary Search Tree In-Order Traversal",
          "subject_title": "Data Structures & Algorithms",
          "module_title": "Trees & Hierarchical Structures",
          "action_type": "concept_review",
          "estimated_minutes": 30,
          "is_completed": false,
          "reason": "Recent mock exam score 45% (below 70% threshold). Focus on recursive visit ordering."
        }
      ]
    }
  ],
  "created_at": "2026-11-30T12:00:00Z",
  "updated_at": "2026-11-30T12:00:00Z"
}
```

---

### 🎨 Frontend Experience & Integration

The user interface is delivered via a lazy-loaded, accessible React component (`frontend/src/components/RemediationPlanModal.tsx`):
- **Dynamic 7-Day Timeline:** Tabbed interface with completion badges, daily minutes allocation, and theme indicators.
- **Budget Selector:** Configurable daily study limits (30–360 minutes, with quick-select 60m, 90m, and 120m presets).
- **One-Click Pomodoro Focus:** Direct execution hook (`Start 25m Focus`) that opens the built-in Pomodoro timer for the selected topic.
- **Deep Topic Navigation:** Interactive `Jump to Topic` action navigating to the specific syllabus tree node.
- **Optimistic Task Check-Offs:** Instant visual feedback with automatic rollback on network failure.
- **Entry Points:** Accessible directly from the **Analytics Dashboard** (Exam Readiness section) and the **Daily Agenda Panel**.

---

### 🧪 Verification & Quality Assurance

- **Backend Pytest Suite:** **337 passing tests** (including 14 dedicated tests in `backend/tests/test_remediation_coach.py` validating API generation, user isolation, cascade deletion, SM-2 integration, elective exclusion, leaf completion isolation, offline fallback, and prompt injection defense).
- **Frontend Vitest Suite:** **272 passing tests** across 31 test files (including 12 dedicated tests in `frontend/src/__tests__/RemediationPlanModal.test.tsx`).
- **Production Chunk Budget:** `RemediationPlanModal` code-split chunk size is **17.33 kB** (strict `< 512 kB` ceiling).

---

## 💬 Phase 19 — Cycle B: Natural-Language Syllabus Q&A with Inline Citation Deep-Links

Phase 19 Cycle B upgrades the AI Study Assistant (`StudyAssistantDrawer`), backend retrieval service, and SQLite FTS5 pipeline to deliver grounded natural-language Q&A across all enrolled academic sources with deterministic inline citation deep-links.

### 📚 Grounded Multi-Source FTS5 Retrieval

The upgraded FTS5 virtual table (`syllabus_retrieval_fts`) indexes and synchronizes three verified academic sources:
1. **Official Syllabus Text (`syllabus_text`):** Enrolled **Tier-4 Modules** and **Tier-5 Subtopic Leaves** with canonical breadcrumbs (`Subject > Module` / `Subject > Module > Subtopic`).
2. **Personal Study Notes (`topic_note`):** Private `TopicNote` entries synced automatically on create, update, and delete.
3. **Practice Questions & Rubrics (`practice_question`):** `PracticeQuestion` prompts, solution rubrics (`answer_notes`), and source excerpts synced on CRUD transitions.

### 🛡️ Security, Tenant Isolation & Grounding Guarantees

| Guarantee | Enforcement |
|---|---|
| **Multi-Tenant Isolation** | `POST /api/syllabus/{syllabus_id}/assistant/ask` enforces ownership via `get_verified_syllabus`, blocking cross-user and unauthorized guest access to user-owned syllabi with `404 Not Found`. |
| **Strict Elective Exclusion** | Unenrolled electives (`is_enrolled == False` or `enrollment_status` in `'excluded'`, `'pending'`) are filtered out during FTS indexing, retrieval, focus-node validation, and citation verification. |
| **Deterministic Inline Citations** | Every `[n]` marker in `answer_markdown` (outside code blocks/inline code) resolves strictly to `citations[n - 1]`. Invalid or forged citations and unsupported claims are pruned, with remaining markers sequentially renumbered. |
| **Prompt-Injection Fencing** | All retrieved excerpts are fenced inside `<untrusted_syllabus_content>` tags with anti-injection system instructions, combined with safe Markdown rendering in React (no raw HTML execution or unsafe `javascript:`/`data:` URLs). |
| **Offline Deterministic Fallback** | When no LLM provider is configured, offline, times out, or emits invalid citations, the assistant seamlessly runs a reproducible extractive planner with multi-source `[n]` citations and grounded follow-ups. |
| **Read-Only Leaf Isolation** | Q&A queries and citation deep-link navigation never modify leaf completion checkboxes (`UNIQUE(syllabus_id, leaf_id)`, `w = 1`) or progress metrics. |

### 🔌 API Request & Response Contract

`POST /api/syllabus/{syllabus_id}/assistant/ask`

- **Request (`StudyAssistantRequest` / `AssistantAskRequest`):**
  - `question` (1–2000 chars)
  - `focus_node_id` (optional verified Tier-4 Module or Tier-5 Subtopic ID to contextually boost retrieval without blocking related enrolled syllabus context; invalid or excluded focus nodes return `422`)
  - `leaf_id` / `subject_id` (optional legacy scoping parameters)
- **Response (`GroundedStudyAnswer` / `AssistantAskResponse`):**
  - `answer_state`: `"supported" | "partial" | "insufficient_evidence"`
  - `answer_markdown`: GitHub-flavored Markdown containing `[1]`, `[2]`, ... inline citation markers
  - `citations`: Ordered list of `SyllabusCitationItem` (`tier`, `node_id`, `node_title`, `breadcrumb`, `source_type`, `excerpt`, `relevance_score`)
  - `generation_mode`: `"llm" | "deterministic_fallback"`
  - `suggested_followups`: Up to 3 grounded follow-up questions

### 🎨 Frontend UX & Deep-Link Navigation

- **Interactive Inline Citation Chips:** `[1] Topic Title` pills inside assistant Markdown highlight matching source cards on hover/focus and jump directly to the cited Tier-4 Module or Tier-5 Subtopic.
- **Expandable Source Cards:** Show source badges (`Syllabus`, `My Note`, `PYQ Rubric`), canonical breadcrumbs, truncated/expandable verbatim excerpts, and `"Jump to Topic"` deep-links.
- **Ancestor Auto-Expansion & Excerpt Highlight:** Clicking any citation automatically expands collapsed ancestor containers (including lab courses), scrolls the target node into view, and temporarily highlights both the node and cited excerpt without mutating checkboxes.
- **Scope to Active Topic & Follow-Up Chips:** Optional topic-scope toggle sends `focus_node_id` cleanly, clears stale context on syllabus switches, and preserves active scope when clicking suggested follow-ups.
- **Preserved Lazy Loading:** `StudyAssistantDrawer` remains code-split via `React.lazy()` (`21.61 kB` production chunk).

### 🧪 Verification & Quality Assurance

- **Backend Pytest Suite:** **344 passing tests** (including 16 tests in `backend/tests/test_study_assistant.py` covering multi-source FTS5 indexing & question CRUD sync, focus-node boosting/validation, pending/excluded elective blocking, deterministic fallback repeatability, citation pruning/renumbering, code-block preservation, prompt-injection fencing, multi-tenant isolation, and read-only leaf guarantees).
- **Frontend Vitest Suite:** **278 passing tests** across 31 test files (including 11 tests in `frontend/src/__tests__/StudyAssistantDrawer.test.tsx`).
- **Production Bundle Budget:** `StudyAssistantDrawer` chunk size is **21.61 kB** (strictly within the `512 kB` limit).

---

## 📄 Phase 19 — Cycle C: Exportable PDF & Markdown Semester Progress and Mastery Report Cards

**Phase 19 — Cycle C** delivers stateless, in-memory **Academic Progress & Mastery Report Cards** enabling authenticated students (and guest workspaces when auth is optional) to preview, print/save as PDF, and export deterministic Markdown across all enrolled semesters or a single semester scope.

### 🏛️ Canonical Read-Only Architecture

- **Zero File Buckets & Zero Migrations:** Reports are computed strictly on demand in memory (`backend/app/services/report_card.py`) without persisting report files to external buckets or modifying database schemas.
- **Read-Only Projection:** Generating, previewing, printing, or downloading a report never mutates `LeafCompletion`, revision schedules, focus logs, mock exams, or academic plans.
- **Canonical 5-Tier & Elective Invariants:** Preserves `Year -> Semester -> Subject -> Module -> Subtopic Leaf` with leaf weight `1`, deduplicated leaf IDs, and strict exclusion of excluded/pending electives (`is_enrolled=False` or `enrollment_status in ('excluded', 'pending')`), even when historical completion or focus data exists.
- **Multi-Tenant Ownership Enforcement:** Both `GET /api/syllabus/{syllabus_id}/report-card` and `GET /api/syllabus/{syllabus_id}/report-card/markdown` enforce `get_verified_syllabus` ownership checks (`404 Not Found` on unauthorized/cross-user requests).
- **Honest Unavailable Semantics:** Zero-denominator percentages (`0` leaves, `0` practice questions, `0` PYQs, `0` mock attempts) and uncomputed SM-2 retention percentages return `null` / `Unavailable` / `Not attempted` / `Not tracked` rather than synthetic defaults.

### 🔒 Notes Privacy & Safe Deterministic Export

- **Excluded by Default:** `include_notes` defaults to `false` across backend endpoints and the modal toggle. Enabling it shows an explicit privacy warning banner and scopes personal `TopicNote` entries strictly to authorized enrolled nodes in the selected semester.
- **Safe Markdown & Filename Sanitization:** `render_report_card_markdown()` escapes Markdown pipes (`|`), normalizes line breaks inside table cells, and neutralizes raw HTML brackets, while `_sanitize_report_filename()` and `sanitizeExportFilename()` guard against path traversal and control characters.
- **Cross-Platform Delivery:** Supports web Blob download and Capacitor native share sheets via `exportAndShareFile`, alongside a dedicated `@media print` portal layout (`window.print()`) supporting multi-page Save as PDF without modal chrome.

### 🧪 Verification & Quality Assurance

- **Backend Pytest Suite:** **348 passing tests** (including 4 end-to-end tests in `backend/tests/test_report_card.py` covering tenant isolation, elective exclusion, semester scoping, 0-leaf null handling, notes privacy defaults, Markdown escaping, and read-only guarantees).
- **Frontend Vitest Suite:** **286 passing tests** across 32 test files (including 7 tests in `frontend/src/__tests__/ProgressReportModal.test.tsx` and menu entry verification in `frontend/src/__tests__/ExportMenu.test.tsx`).
- **Production Bundle Budget:** `ProgressReportModal` is lazy-loaded at **25.56 kB** (`24.96 KiB`), with largest bundle chunk at **304.62 kB** (`297.49 KiB`), within the `512 kB` limit.

---

## 🔐 Phase 21 — Cycle A: Native Android Google Sign-In

**Phase 21 — Cycle A** introduces native Android Google authentication via `@capgo/capacitor-social-login` (`7.20.0`, backed by Android `androidx.credentials` Credential Manager and Google Identity Services) while preserving the existing Web/PWA Google Identity Services (`google.accounts.id`) flow and unified backend trust boundary (`POST /api/auth/google`).

### Architecture & Platform Routing

| Platform | Auth Provider | Token Exchange | Trust Boundary |
|---|---|---|---|
| **Android Capacitor** (`com.syllabustracker.app`) | Native Google Account Picker (`SocialLogin` Credential Manager) | `POST /api/auth/google` (`id_token`) | Backend `verify_google_id_token()` + HS256 Session JWT |
| **Desktop / Mobile Web / PWA** | Google Identity Services (`google.accounts.id`) | `POST /api/auth/google` (`id_token`) | Backend `verify_google_id_token()` + HS256 Session JWT |
| **iOS Capacitor** | Preserved existing Web/GIS fallback | `POST /api/auth/google` (`id_token`) | Backend `verify_google_id_token()` + HS256 Session JWT |

Key implementation guarantees:
- **Dynamic Plugin Isolation:** `@capgo/capacitor-social-login` is loaded lazily via dynamic `import()` inside `frontend/src/lib/nativeBridge.ts` strictly on native Android (`isNativeAndroid()`), keeping Web/PWA and Vitest/Playwright runtimes completely isolated.
- **Provider Dependency Scoping:** `frontend/capacitor.config.ts` enables only `google: true` and disables `facebook`, `apple`, and `twitter` so unused social SDKs are not bundled into the Android APK.
- **Offline Outbox Ownership on Logout:** `AuthContext.logout()` signs out of the native Google Credential Manager session (`signOutNativeGoogle()`) and clears active session state without deleting user-scoped `offline_outbox` or `sync_conflicts` records, ensuring unsynchronized academic progress is never discarded.

### A. Google Cloud Console Setup

1. Open **Google Cloud Console → APIs & Services → Credentials**.
2. Configure **OAuth consent screen**:
   - Application type: External (or Internal for Workspace).
   - Scopes: minimum required `openid`, `email`, `profile` (no Drive, Gmail, or Calendar scopes).
   - Authorized domains: include `z-syllabus.vercel.app` and your production backend domain.
   - Add test users if the consent screen is in **Testing** mode.
3. Create (or reuse) a **Web Application OAuth 2.0 Client**:
   - **Authorized JavaScript origins:** `https://z-syllabus.vercel.app`, `http://localhost:5173`, `http://127.0.0.1:5173`.
   - Copy its Client ID (`<WEB_CLIENT_ID>.apps.googleusercontent.com`) — this is the **server client ID** used by `VITE_GOOGLE_CLIENT_ID` on Web/PWA and Android, and validated by the backend (`GOOGLE_CLIENT_ID` / `GOOGLE_ALLOWED_CLIENT_IDS`).
4. Create an **Android OAuth 2.0 Client** (used by Google Play Services / Credential Manager to verify the signed Android APK):
   - **Package name:** `com.syllabustracker.app`
   - **SHA-1 certificate fingerprint:** Register separate Android OAuth clients (or fingerprints) for **Debug SHA-1**, **Local Release / Upload SHA-1**, and **Google Play App Signing SHA-1**.
   - **Do NOT** put the Android OAuth Client ID into `VITE_GOOGLE_CLIENT_ID` or backend `GOOGLE_CLIENT_ID`; Android native sign-in must use the **Web Application OAuth Client ID** as its `webClientId` (`serverClientId`) so the issued OIDC ID token carries the backend's Web OAuth audience.

### B. Environment Configuration

Configure the public Web Application OAuth Client ID in `frontend/.env` (or root `.env` / CI build environment):

```env
VITE_GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
```

- **Never** place OAuth client secrets (`Client_secret`) in frontend `.env` files or Android resources — `VITE_GOOGLE_CLIENT_ID` is a public client identifier.
- During `npm --prefix frontend run build`, Vite embeds `VITE_GOOGLE_CLIENT_ID` into the compiled bundle inside `frontend/dist/`, which `npx cap sync android` copies into the Android assets and passes at runtime to `SocialLogin.initialize({ google: { webClientId } })`.
- For automated release builds (`.github/workflows/release-android.yml`), configure the GitHub repository variable `vars.VITE_GOOGLE_CLIENT_ID` and `vars.VITE_API_BASE_URL`.
- On the backend (Railway / `.env`), configure `GOOGLE_CLIENT_ID` (and optionally comma-separated `GOOGLE_ALLOWED_CLIENT_IDS`) to match the Web Application OAuth Client ID.

### C. Android SHA Fingerprint Commands

Obtain your signing certificate fingerprints with `keytool`:

**Local Debug Keystore SHA-1 / SHA-256 (Windows):**

```bash
keytool -list -v -keystore "%USERPROFILE%\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android
```

**Local Release / Upload Keystore SHA-1 / SHA-256:**

```bash
keytool -list -v -keystore "PATH_TO_RELEASE_KEYSTORE" -alias YOUR_RELEASE_ALIAS
```

**Distinguishing Signing Fingerprints:**
1. **Local Debug SHA-1:** Signs `app-debug.apk` for local emulator and USB debug testing.
2. **Local Release / Upload SHA-1:** Signs sideloaded `SyllabusTracker-v*-release.apk` builds and `.aab` uploads to Google Play.
3. **Google Play App Signing SHA-1:** When distributing through Google Play Store, Google re-signs APKs with the Play App Signing key. Copy the **App signing key certificate** SHA-1 (and SHA-256 if configuring App Links / Credential Manager verification) from **Google Play Console → Setup → App signing** and register it on an Android OAuth Client in Google Cloud Console.

### D. Native Build & Verification Instructions

```powershell
# 1. Install frontend dependencies
npm --prefix frontend install

# 2. Typecheck, unit tests, production build, and bundle budget
npm --prefix frontend run typecheck
npm --prefix frontend test -- --run
npm --prefix frontend run build
npm --prefix frontend run check:budget

# 3. Synchronize web assets & native Android plugin dependencies
cd frontend
npx cap sync android

# 4. Build Android Debug APK (requires JDK 21 & Android SDK)
cd android
.\gradlew.bat assembleDebug

# 5. Build Android Release APK / AAB (unsigned; sign with release keystore)
.\gradlew.bat assembleRelease bundleRelease

# 6. Run backend Google auth regression tests
cd ..\..
backend\venv\Scripts\python.exe -m pytest backend/tests/test_google_auth.py -v

# 7. Run Playwright E2E suite
npm --prefix frontend run test:e2e
```

### E. Troubleshooting Native Android Google Sign-In

| Symptom / Error | Likely Cause | Resolution |
|---|---|---|
| `DEVELOPER_ERROR` / `ApiException: 10` / configuration mismatch | Package name or SHA-1 fingerprint not registered in Google Cloud Console, or wrong client ID type used | Verify Android OAuth Client uses `com.syllabustracker.app` and the exact SHA-1 of the active keystore (debug vs release vs Play App Signing), and verify `VITE_GOOGLE_CLIENT_ID` is the **Web Application** Client ID. |
| `Invalid audience` (`401` from `POST /api/auth/google`) | `webClientId` does not match backend `GOOGLE_CLIENT_ID` / `GOOGLE_ALLOWED_CLIENT_IDS` | Ensure `VITE_GOOGLE_CLIENT_ID` and backend `GOOGLE_CLIENT_ID` reference the same Web Application OAuth Client ID. |
| Missing ID token (`MISSING_ID_TOKEN`) | Token request returned no OIDC `idToken` or used wrong client ID | Confirm `mode: 'online'` and a valid Web Application `webClientId` are passed to `SocialLogin.initialize`. |
| `NoCredentialException` / no account found | Device/emulator has no Google account signed in | Add a Google account in Android **Settings → Passwords & accounts**. |
| Google Play Services unavailable | Emulator image lacks Play Services or Play Services is outdated | Use a Google Play-enabled emulator image or update Google Play Services on the device. |
| Plugin initialization failure / missing `VITE_GOOGLE_CLIENT_ID` | `VITE_GOOGLE_CLIENT_ID` was empty during `vite build` | Set `VITE_GOOGLE_CLIENT_ID`, rebuild (`npm --prefix frontend run build`), and re-run `npx cap sync android`. |
| Account picker cancelled | User dismissed the native Android Credential Manager sheet | Handled gracefully without an error banner; user can tap **Continue with Google** again. |
| WebView Google GIS restrictions (`disallowed_useragent`) | Attempting to run Web GIS popups inside an Android WebView | Native Android automatically uses `@capgo/capacitor-social-login` Credential Manager instead of `google.accounts.id`. |
| Backend token verification failure (`401`) | Expired Google ID token, invalid signature, unverified email, or wrong issuer | Check device clock accuracy, ensure Google account email is verified, and confirm backend network access to Google's public JWKS certificates. |

---

## 🗂️ Phase 21 — Cycle B: Anki & CSV Flashcard Export

**Phase 21 — Cycle B** adds production-grade flashcard deck export for the grounded SM-2 flashcard system in two portable formats: genuine **Anki 2.1 `.apkg`** packages and **UTF-8 CSV (`.csv`)**, across three hierarchical scopes.

### Supported Formats

- **Anki `.apkg`** — Standard Anki 2.1-compatible ZIP archive (`collection.anki2` SQLite `ver=11` + `media` JSON manifest) generated strictly in memory using Python's standard `sqlite3`, `io.BytesIO`, and `zipfile`. Uses a dedicated `Syllabus Tracker Basic` note type (`Front`, `Back`), HTML-escaped card content, hierarchical deck names (`<Syllabus>`, `<Syllabus>::<Subject>`, `<Syllabus>::<Subject>::<Module>`), Anki-normalized tags (`Syllabus::...`, `Subject::...`, `Module::...`), and informational SM-2 metadata without fabricating Anki `revlog` history.
- **CSV `.csv`** — UTF-8 with BOM (`utf-8-sig`) spreadsheet-compatible export with `Front`, `Back`, `Tags`, `Subject`, `Module`, `Difficulty`, `SM2_Interval_Days`, `SM2_Ease_Factor`, `SM2_Repetitions`, and `SM2_Next_Review` columns, standard RFC-style CSV quoting, and spreadsheet formula-injection sanitization (`=`, `+`, `-`, `@`, and leading whitespace/control characters prefixed safely with `'`).

### Export Scopes

| Scope | Query Parameter | Deck Name / Scope Behavior |
|---|---|---|
| **Entire Syllabus** | *(omitted)* | All enrolled flashcards across the authorized syllabus (`<Syllabus Name>`) |
| **Tier-3 Subject** | `node_id=<subject_id>` | Enrolled flashcards under the selected Subject and its descendant Modules (`<Syllabus Name>::<Subject Name>`) |
| **Tier-4 Module** | `node_id=<module_id>` | Enrolled flashcards under the selected Module and its descendant Subtopics (`<Syllabus Name>::<Subject Name>::<Module Name>`) |

Unsupported hierarchy tiers (Tier-1 Year, Tier-2 Semester, Tier-5 Subtopic), nonexistent nodes, cross-syllabus nodes, and unenrolled/excluded/pending electives are rejected cleanly (`422`).

### Endpoints

- `GET /api/syllabus/{syllabus_id}/flashcards/export/csv`
  - **Optional query parameter:** `node_id` (Tier-3 Subject ID or Tier-4 Module ID)
  - **Authentication:** Uses existing `get_verified_syllabus` ownership enforcement (`404` on nonexistent or cross-user syllabi; `401` when `AUTH_REQUIRED=True` and unauthenticated).
  - **Response Media Type:** `text/csv; charset=utf-8` with `Content-Disposition: attachment; filename="<safe-name>-flashcards.csv"`.
- `GET /api/syllabus/{syllabus_id}/flashcards/export/apkg`
  - **Optional query parameter:** `node_id` (Tier-3 Subject ID or Tier-4 Module ID)
  - **Authentication:** Identical `get_verified_syllabus` ownership enforcement.
  - **Response Media Type:** `application/octet-stream` with `Content-Disposition: attachment; filename="<safe-name>-flashcards.apkg"`.
- **Error Responses:** `404` (missing/unauthorized syllabus), `422` (invalid/unsupported/unenrolled `node_id` or empty eligible deck), `413` (exceeds `MAX_EXPORT_FLASHCARDS=5000`, `MAX_EXPORT_FIELD_CHARS=32768`, or `MAX_EXPORT_RESPONSE_BYTES=10 MiB`), sanitized `500` on unexpected internal failure.

### Anki Import Instructions (`.apkg`)

1. Click **Export Anki (.apkg)** in **FlashcardDeckModal** (Module/Subject scoped) or **Export & Backup → Export Anki (.apkg)** (entire syllabus).
2. Open **Anki Desktop** (or AnkiDroid / AnkiMobile).
3. Choose **File → Import** and select the downloaded `*-flashcards.apkg` file.
4. Verify the imported deck hierarchy, `Syllabus Tracker Basic` cards, and academic tags.
5. **Scheduling Note:** Imported Anki cards start in Anki's **New** card queue without fabricated Anki `revlog` entries; Syllabus Tracker's SM-2 metadata (`Interval`, `Ease`, `Repetitions`, `Next Review`) is preserved inside each card's informational footer and in the CSV metadata columns, not synchronized as live cross-app scheduling state.

### CSV Import Instructions (Anki & Quizlet)

- **Anki Desktop CSV Import:**
  1. Choose **File → Import** and select the `.csv` file.
  2. Confirm comma delimiter and header handling, then map **Front → Front**, **Back → Back**, and **Tags → Tags** (optional metadata columns `Subject`, `Module`, `SM2_*` can be ignored or mapped to custom fields).
- **Quizlet Import:**
  1. Create a new study set → **Import from Word, Excel, Google Docs, etc.** (or upload CSV).
  2. Map **Front → Term** and **Back → Definition**.
  3. **Limitation:** Quizlet does not natively preserve Anki hierarchical tags or Syllabus Tracker SM-2 scheduling metadata (`SM2_Interval_Days`, `SM2_Ease_Factor`, `SM2_Repetitions`, `SM2_Next_Review`).

### Security, Read-Only & Zero-File-Bucket Guarantees

- **Multi-Tenant Ownership:** Enforced via `get_verified_syllabus` and `user_id` checks; cross-user requests always return `404` without revealing resource existence.
- **Canonical Elective Exclusion:** Reuses `is_subject_enrolled` so `excluded`, `pending`, and `is_enrolled=False` elective flashcards never appear in exports while remaining untouched in the database.
- **Strictly Read-Only:** Exporting never mutates `StudyFlashcard`, `RevisionSchedule`, `LeafCompletionRecord`, SM-2 intervals, ease factors, repetition counts, or academic hierarchy records.
- **Zero-File-Bucket In-Memory Generation:** Generated strictly in backend memory (`sqlite3.connect(":memory:")` + `conn.serialize()`, `io.BytesIO`, `io.StringIO`, `zipfile.ZipFile`) with zero backend disk files or cloud storage buckets; frontend delivery reuses `downloadOrShareFile` (`exportAndShareFile`) for Web downloads and Capacitor native share sheets.

---

## 👥 Phase 21 — Cycle C: Peer Study Groups & Opt-In Accountability Leaderboards

**Privacy-Preserving Social Accountability Cohorts**

Authenticated students can create private peer study groups, invite classmates via cryptographically random invitation codes, switch between joined cohorts, and explicitly opt in or out of privacy-preserving accountability leaderboards without modifying or exposing underlying academic data.

### Overview & Group Lifecycle

1. **Create Group:** Authenticated users create private cohorts (`1–80` character name, optional `0–240` character description, `2–50` capacity with default `25`) and automatically become `owner`.
2. **Join via Invitation Code:** Peers join exclusively with a valid `8`-character invitation code generated via `secrets.choice` over the 32-character unambiguous alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (`40` bits of entropy). Membership is capped at `10` active groups per user and duplicate joins are idempotent.
3. **Owner Controls & Code Rotation:** Group owners can atomically rotate the invitation code (`POST /api/study-groups/{group_id}/rotate-code`), immediately invalidating the previous code.
4. **Leave & Ownership Transfer:** Leaving removes only the membership record (`DELETE /api/study-groups/{group_id}/leave`) without altering any user's academic data. If an owner leaves while other members remain, ownership transfers atomically to the earliest-joined remaining member (`joined_at ASC, id ASC`); when the final member leaves, the group is deleted.

### Opt-In Consent & Strict Privacy Guarantees

- **Consent-First Default:** Joining or creating a group sets `leaderboard_opt_in = FALSE`. Membership never implies public metric disclosure.
- **Independent Opt-In / Opt-Out:** Members opt in explicitly after reviewing the consent disclosure in the UI and can withdraw at any time (`PATCH /api/study-groups/{group_id}/consent`). Opting out immediately removes the member from subsequent leaderboard responses without ending group membership. Owners cannot force or toggle consent for other members.
- **Strict Aggregation Boundary:** Leaderboard entries expose only `rank` (deterministic ordinal ranking), public `display_name` (or HMAC-SHA256 `Student #XXXX` pseudonym if missing/email-like), safe HTTPS `avatar_url` (rejecting query-signed/credentialed URLs), `role`, `joined_at`, `is_current_user`, and the four aggregated metrics below. Raw emails, internal user IDs, syllabus IDs/titles, subject/module/subtopic names, topic notes, flashcards, practice questions, and mock exam contents are never disclosed.

### Aggregated Metrics & Deterministic Ordinal Ranking

| Metric | Definition |
|---|---|
| `weekly_focus_minutes` | Rolling 7-day (`now_utc - 7d`) sum of valid completed `StudySessionEvent.duration_minutes` on enrolled nodes (excludes future dates and excluded electives) |
| `mastery_percent` | Weighted `(completed enrolled Tier-5 leaves / total enrolled Tier-5 leaves) * 100` rounded to 2 decimal places across the member's enrolled syllabi (`0.0` when 0 enrolled leaves) |
| `streak_days` | Consecutive UTC calendar days ending today or yesterday with completed enrolled `CompletionEvent` or `StudySessionEvent` activity, preserving canonical `analytics.py` semantics |
| `mock_exams_completed` | Count of completed `MockExamAttempt` records on enrolled nodes (excludes incomplete/cancelled `MockExamSession` rows) |

Participants are ranked deterministically using sequential ordinal ranking (`1, 2, 3, ...`) ordered by `weekly_focus_minutes` descending, `mastery_percent` descending, `streak_days` descending, and `joined_at` ascending.

### Authentication, Endpoints & Error Behavior

All seven endpoints require `Depends(get_current_user)` (`401 Unauthorized` when unauthenticated):

| Method | Endpoint | Purpose | Key Responses |
|---|---|---|---|
| `POST` | `/api/study-groups` | Create private study group | `201 Created`, `409` user limit (`10`), `422` validation, `429` rate limit |
| `POST` | `/api/study-groups/join` | Join via 8-char invite code | `200 OK` (idempotent), `404` invalid/unavailable code, `409` user limit, `422` full/malformed, `429` rate limit |
| `GET` | `/api/study-groups` | List active user's groups | `200 OK` (includes `invite_code` only for active members) |
| `GET` | `/api/study-groups/{group_id}/leaderboard` | Opted-in group leaderboard | `200 OK`, `404` non-member or nonexistent group (anti-enumeration) |
| `POST` | `/api/study-groups/{group_id}/rotate-code` | Owner-only code rotation | `200 OK`, `403` non-owner member, `404` non-member/missing, `429` rate limit |
| `DELETE` | `/api/study-groups/{group_id}/leave` | Leave group / transfer owner | `200 OK`, `404` non-member/missing |
| `PATCH` | `/api/study-groups/{group_id}/consent` | Update own leaderboard opt-in | `200 OK`, `404` non-member/missing |

### Database Models, Migration & Frontend Entry Point

- **Database (`backend/app/models.py` & `backend/app/database.py`):** Adds `StudyGroupRecord` (`study_groups`) and `StudyGroupMemberRecord` (`study_group_members`, `leaderboard_opt_in BOOLEAN NOT NULL DEFAULT FALSE`, `UNIQUE(group_id, user_id)`, partial unique owner index `uq_study_group_members_single_owner`, `ON DELETE CASCADE` FKs) with idempotent transactional migration in `migrate_study_groups_schema` invoked by `init_db()`.
- **Frontend:** Lazy-loaded `StudyGroupsModal` (`React.lazy` + `<Suspense>`) accessible from the main app header (**Study Groups**) and inside `AnalyticsDashboard` (**Study Groups**), with guest sign-in prompt (`Sign in with Google`), Create/Join tabs, Group Switcher, consent disclosure & toggle, invite copy/rotation, leave confirmation, and responsive leaderboard cards/table.

### Testing Commands & Verified Coverage

```bash
backend\venv\Scripts\python.exe -m pytest backend/tests/test_study_groups.py -v
npm --prefix frontend test -- src/__tests__/StudyGroupsModal.test.tsx
npm --prefix frontend run check:budget
npm --prefix frontend run test:e2e
```

Verified locally across `16` backend Study Groups tests (`379` backend tests total passing when ignoring `test_large_document_integration.py`), `7` `StudyGroupsModal` frontend tests (`320` frontend tests across `34` files passing), `20` Playwright E2E tests, and bundle budget checks (`319,389` bytes max JS chunk <= `512,000` bytes).

### Known Limitations

- **Single-Process Rate Limiting:** Creation, join, and rotation rate limiting uses a bounded in-process sliding window (`SlidingWindowRateLimiter`, max `4096` keys), appropriate for single-worker SQLite deployments; horizontally scaled multi-instance deployments require shared external storage (e.g., Redis).
- **Leaderboard Caching:** Leaderboard metrics are computed directly from batched queries per request without cross-user shared caching so opt-out changes take effect immediately.

---

## 🧮 Multi-Syllabus Comparison and GPA / Credit Planner

**Phase 13 — Cycle A**

Compare two to four academic syllabi and evaluate curriculum differences, workload, credits, and completion progress.

### Curriculum Comparison

The comparison matrix supports:

- Academic years.
- Semesters.
- Subjects.
- Modules.
- Topics.
- Completion percentages.
- Laboratory workload.
- Course credits.
- Weekly lecture hours.
- Weekly tutorial hours.
- Weekly practical hours.

### Intelligent Course Matching

Shared subjects can be identified through:

1. Exact course-code matching.
2. Exact title matching.
3. Fuzzy token-overlap matching.

### Credit Planning

Students can configure:

- Subject credit overrides.
- Target grade points.
- Academic credit projections.
- Completion-based earned credits.

### Strict Credit Invariant

A course awards completed credits only when all enrolled Tier 5 leaves are completed.

In-progress work can contribute to proportional earned-credit estimates.

### Grade Scale Isolation

The planner maintains independent calculations for:

- 10.0 GPA scale.
- 4.0 GPA scale.

These grading systems are never mixed in a single projection.

Excluded electives are omitted from active credit and GPA calculations without deleting historical academic data.

### Offline Support

Academic plan changes are queued using the IndexedDB outbox operation:

```text
SAVE_ACADEMIC_PLAN
```

Queued changes are replayed after network recovery.

---

## 🤖 AI Study Assistant and Local RAG

**Phase 13 — Cycle B**

The application provides a grounded AI study assistant using SQLite FTS5 retrieval.

### Retrieval Architecture

The full-text search index:

```text
syllabus_retrieval_fts
```

Uses:

```text
unicode61
```

Indexed content includes:

- Official enrolled syllabus subtopics.
- Student-authored personal notes.

Content categories:

```text
official_syllabus
personal_note
```

### Grounded Study Assistant

The study assistant provides:

- Context-aware syllabus question answering.
- Source-grounded responses.
- Verbatim quote verification.
- Topic citation references.
- Deep navigation to relevant syllabus nodes.
- Automatic abstention when evidence is insufficient.

The assistant uses explicit untrusted-content fencing:

```text
<untrusted_syllabus_content>
...
</untrusted_syllabus_content>
```

When the retrieved evidence cannot support an answer, the system can return:

```text
insufficient_evidence
```

### Flashcard Generation

The flashcard generator supports:

- Three to five flashcards per Tier 5 topic.
- Configured LLM generation.
- Deterministic offline fallback.
- SHA-256 duplicate detection.
- Active-recall learning.
- Direct SM-2 revision integration.

Evaluation shortcuts:

```text
1 = Again
2 = Hard
3 = Good
4 = Easy
```

Relevant frontend components:

```text
StudyAssistantDrawer.tsx
FlashcardDeckModal.tsx
```

---

## 📱 Mobile Application

**Step 1 / Phase 13 — Cycle C: Capacitor Native Packaging and Cross-Platform Integration**

The project uses a shared-codebase architecture.

The React application contains the primary:

- UI.
- State management.
- Academic business logic.
- Offline persistence.
- Curriculum navigation.
- Study analytics.
- AI assistant integration.

Capacitor wraps the existing web application inside native Android and iOS WebViews.

```text
                SHARED APPLICATION
                        │
             React 19 + TypeScript
                        │
                 Vite Production
                        │
              ┌─────────┼─────────┐
              │         │         │
              ▼         ▼         ▼
             WEB       PWA      CAPACITOR
                                  │
                           ┌──────┴──────┐
                           │             │
                         Android        iOS
                         WebView      WKWebView
```

### Supported Delivery Targets

| Platform | Delivery |
|---|---|
| Desktop Browser | Responsive Web Application |
| Mobile Browser | Responsive Web Application |
| PWA | Installable Progressive Web App |
| Android | APK / AAB |
| iOS | Native iOS application / IPA |

### Native Bridge Capabilities

#### 1. Theme-Aware Status Bar

The native system status bar synchronizes with the active application theme.

Dark mode:

```text
Background: #09090B
Text: Light
```

Light mode:

```text
Background: #FAFAFA
Text: Dark
```

Android-specific status bar background behavior is guarded by platform capability checks.

#### 2. Android Hardware Back Button

The Android hardware back button follows an overlay priority stack.

```text
Command Palette
      ↓
Confirm Delete
      ↓
Study Assistant
      ↓
Flashcard Deck
      ↓
Academic Plan
      ↓
Compare Syllabi
      ↓
Topic Notes Drawer
      ↓
Resources Modal
      ↓
Upload Modal
      ↓
Elective Modal
      ↓
Mobile Sidebar
      ↓
Default Back / Exit
```

The highest-priority active overlay is dismissed first.

#### 3. Native Share-Sheet and Filesystem Export

Native export uses:

```text
@capacitor/filesystem
@capacitor/share
```

Supported exports:

- Markdown.
- Schema 2.1 JSON.
- Printable HTML.

Files are temporarily written to the native cache directory before being passed to the operating system share sheet.

On Web/PWA, browser Blob download fallback is used.

#### 4. Cross-Platform Document Ingestion

Documents can be shared into the application from external applications.

**Android:**

- `ACTION_SEND`
- `ACTION_VIEW`
- `IncomingSharePlugin.java`

**iOS:**

- `CFBundleDocumentTypes`
- `AppDelegate.swift`

**PWA:**

- Web Share Target.
- `POST /share-target`.

Incoming documents are routed through the standard upload validation pipeline rather than bypassing backend validation.

### Capacitor Dependencies

```text
@capacitor/core
@capacitor/cli
@capacitor/app
@capacitor/filesystem
@capacitor/network
@capacitor/share
@capacitor/status-bar
@capacitor/android
@capacitor/ios
```

---

## 🏛️ Application Architecture

The platform is divided into six primary architectural layers.

```mermaid
flowchart TD
    A["Document Input<br/>PDF / DOCX / DOC / TXT / URL / Native Share"]

    subgraph L1["Layer 1 — Ingestion Service"]
        B["Upload Validation"]
        C["PDF / DOCX / DOC Parsing"]
        D["URL Scraping and SSRF Protection"]
        E["Boilerplate Removal and Offset Tracking"]
    end

    subgraph L2["Layer 2 — Structured Reasoning"]
        F["Ollama Local Provider"]
        G["OpenAI-Compatible Cloud Provider"]
        H["Instructor Structured Output"]
        I["Deterministic Fallback Parser"]
    end

    subgraph L3["Layer 3 — Canonical Curriculum"]
        J["Five-Tier Hierarchy"]
        K["Lab and Elective Detection"]
        M["Contact Hours and Source Evidence"]
    end

    subgraph L4["Layer 4 — Enrollment"]
        N["Elective Review"]
        O["Enrollment Confirmation"]
        P["Historical Progress Preservation"]
    end

    subgraph L5["Layer 5 — Persistence and Intelligence"]
        Q["SQLite WAL"]
        R["Leaf-Only Completion Records"]
        S["Study Analytics and SM-2"]
        T["FTS5 Retrieval and Flashcards"]
        U["Academic Plans and GPA"]
    end

    subgraph L6["Layer 6 — Cross-Platform Delivery"]
        V["React Web Application"]
        W["PWA / IndexedDB / Service Worker"]
        X["Capacitor Android"]
        Y["Capacitor iOS"]
    end

    A --> B
    B --> C
    B --> D
    C --> E
    D --> E
    E --> F
    E --> G
    F --> H
    G --> H
    H --> J
    I --> J
    J --> K
    J --> M
    K --> N
    M --> N
    N --> O
    O --> P
    P --> Q
    Q --> R
    Q --> S
    Q --> T
    Q --> U
    R --> V
    S --> V
    T --> V
    U --> V
    V --> W
    V --> X
    V --> Y
```

### Architectural Responsibilities

| Layer | Responsibility |
|---|---|
| Layer 1 | Secure document ingestion and preprocessing |
| Layer 2 | Structured AI reasoning and deterministic fallback |
| Layer 3 | Canonical five-tier curriculum construction |
| Layer 4 | Elective enrollment and history preservation |
| Layer 5 | Persistence, analytics, retrieval, and academic planning |
| Layer 6 | Web, PWA, Android, and iOS delivery |

---

## 🛠️ Technology Stack

### Backend

| Technology | Purpose |
|---|---|
| Python 3.12 | Runtime |
| FastAPI | REST API framework |
| Starlette | ASGI infrastructure |
| SQLModel | Database models |
| SQLAlchemy 2.0 | ORM |
| SQLite | Persistent database |
| SQLite WAL | Transaction and concurrency support |
| SQLite FTS5 | Full-text retrieval |
| Pydantic v2 | Validation and structured data |
| pydantic-settings | Configuration management |

### Document Processing

| Technology | Purpose |
|---|---|
| pypdf | PDF parsing |
| python-docx | DOCX parsing |
| LibreOffice | Legacy DOC conversion |
| Docling | Optional scanned-document fallback |
| BeautifulSoup4 | HTML extraction |

### AI and Structured Extraction

| Technology | Purpose |
|---|---|
| Ollama | Local inference |
| Instructor | Structured LLM output |
| OpenAI-compatible APIs | Cloud inference |
| llama3.1:8b | Local model option |
| qwen2.5:7b | Local model option |
| gpt-4o-mini | Cloud model option |
| Groq | Cloud inference provider |
| OpenRouter | Compatible model routing |

Model availability depends on the selected provider, installed model, and configured API endpoint.

### Frontend

| Technology | Purpose |
|---|---|
| React 19 | UI framework |
| TypeScript | Static typing |
| Vite | Build tooling |
| Tailwind CSS v4 | Styling |
| Radix UI Checkbox | Accessible checkbox primitives |
| Lucide React | Icon system |

### Native Mobile

| Technology | Purpose |
|---|---|
| Capacitor 7 | Native runtime |
| Android WebView | Android application |
| iOS WKWebView | iOS application |
| Capacitor Filesystem | Native file operations |
| Capacitor Share | Native share-sheet integration |
| Capacitor App | Native lifecycle and navigation |
| Capacitor Network | Network state integration |
| Capacitor Status Bar | Native status bar management |

### Offline Storage

| Technology | Purpose |
|---|---|
| IndexedDB | Browser-side persistent storage |
| idb | IndexedDB wrapper |
| Service Worker | PWA asset caching |
| SQLite WAL | Backend persistence |
| FIFO Outbox | Deferred mutation delivery |

### Testing

| Technology | Purpose |
|---|---|
| Pytest | Backend testing |
| pytest-asyncio | Asynchronous backend testing |
| Vitest | Frontend testing |
| React Testing Library | UI component testing |

### Hosting

| Platform | Responsibility |
|---|---|
| Vercel | Frontend and PWA deployment |
| Railway | FastAPI backend hosting |
| Railway Persistent Volume | SQLite database persistence |

---

## 🚀 Getting Started

### Prerequisites

Install the following tools before starting local development.

| Dependency | Recommended Configuration |
|---|---|
| Python | 3.12 |
| Node.js | 18+ |
| npm | Compatible with installed Node.js |
| Git | Latest stable |
| Ollama | Optional, for local AI inference |
| LibreOffice | Optional, for legacy DOC files |
| Android Studio | Optional, for Android builds |
| Xcode | Optional, for iOS builds |

### 1. Clone the Repository

```bash
git clone https://github.com/farhanahmad2106-cpu/Syllabus_Tracker_checklist.git

cd Syllabus_Tracker_checklist
```

### 2. Backend Setup

Create a virtual environment:

**Windows PowerShell**

```powershell
python -m venv .venv

.\.venv\Scripts\Activate.ps1
```

**Linux / macOS**

```bash
python3.12 -m venv .venv

source .venv/bin/activate
```

Install backend dependencies:

```bash
pip install -r requirements.txt
```

Configure the backend environment using the repository's available environment template.

Start the FastAPI server:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

> The ASGI import path above assumes the application entry point is `app.main:app`. If the repository uses a different module path, use the actual entry point defined by the project.

Backend documentation:

```text
http://127.0.0.1:8000/docs
```

### 3. Frontend Setup

Open another terminal:

```bash
cd frontend

npm install
```

Configure the frontend environment:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000/api
```

Start the development server:

```bash
npm run dev
```

Open the Vite development URL displayed in the terminal.

### 4. Optional Local AI Setup

Install Ollama:

https://ollama.com/

Download a supported model:

```bash
ollama pull llama3.1:8b
```

Alternatively:

```bash
ollama pull qwen2.5:7b
```

Ensure the Ollama service is running and the configured provider endpoint is reachable.

### 5. Optional Legacy DOC Support

Install LibreOffice:

https://www.libreoffice.org/

Ensure the executable is available to the backend process through the system PATH or the application's configured executable path.

---

## ⚙️ Environment Configuration

### Backend Configuration

The following is a conceptual configuration reference. Use the actual variable names and defaults defined in the repository's settings implementation.

| Variable | Purpose |
|---|---|
| `EXTRACTION_PROVIDER` | Selects `ollama` or `openai` |
| `MAX_UPLOAD_SIZE_MB` | Upload size limit |
| `MAX_PDF_PAGES` | PDF page limit |
| `MAX_EXTRACTED_TEXT_CHARS` | Extracted text limit |
| `EXTRACTION_TIMEOUT_SECONDS` | Extraction timeout |
| `EXTRACTION_MAX_RETRIES` | Retry budget |
| `ENABLE_DOCLING_FALLBACK` | Optional scanned-document fallback |
| `OPENAI_API_KEY` | Cloud API credential, when applicable |
| `OPENAI_BASE_URL` | OpenAI-compatible endpoint, when applicable |
| `OPENAI_MODEL` | Configured cloud model |
| `OLLAMA_BASE_URL` | Local Ollama endpoint |
| `OLLAMA_MODEL` | Configured local model |
| `DATABASE_URL` | Database configuration, if supported |

Do not assume every conceptual variable above is enabled under exactly that name. Confirm the actual settings definitions before configuring deployment.

### Frontend Configuration

File:

```text
frontend/.env.example
```

The primary native and web configuration is:

```env
VITE_API_BASE_URL=
```

**Web / PWA with Vite proxy**

```env
VITE_API_BASE_URL=
```

**Android Emulator**

```env
VITE_API_BASE_URL=http://10.0.2.2:8000/api
```

**iOS Simulator**

```env
VITE_API_BASE_URL=http://127.0.0.1:8000/api
```

**Physical Android / iOS Device**

```env
VITE_API_BASE_URL=http://192.168.1.100:8000/api
```

Replace the example IP with the development machine's actual LAN address.

**Production**

```env
VITE_API_BASE_URL=https://syllabustrackerchecklist-production.up.railway.app/api
```

> Important: `VITE_API_BASE_URL` is embedded into the Vite production bundle at build time. Configure the correct API URL before running the build or Capacitor synchronization commands.

Never place private API keys or backend secrets in `VITE_*` variables. Frontend environment variables are exposed to the client bundle.

---

## 🤖 AI Provider Configuration

The extraction engine supports provider switching without changing the frontend architecture.

### Local Provider

```env
EXTRACTION_PROVIDER=ollama
```

Typical local configuration:

```text
Provider: Ollama
Endpoint: http://localhost:11434
Model: llama3.1:8b
```

Alternative:

```text
Model: qwen2.5:7b
```

### Cloud Provider

```env
EXTRACTION_PROVIDER=openai
```

Configure the required OpenAI-compatible API endpoint, model, and secret credentials using the backend's supported settings.

Potential providers:

- OpenAI.
- Groq.
- OpenRouter.
- Other compatible endpoints.

### Provider Selection Principles

- Local inference can operate without transmitting syllabus content to a cloud AI provider.
- Cloud inference requires network connectivity and valid credentials.
- Provider errors must be handled without silently accepting malformed structured output.
- Extraction retries must remain bounded.
- Deterministic fallback behavior must be preserved.
- Uploaded syllabus content must always be treated as untrusted input.

---

## ⚡ Global Windows CLI

The project includes a Windows global CLI launcher named:

```text
syllabus
```

It provides process supervision, service management, job tracking, and non-destructive port conflict handling.

### One-Time Installation

Run PowerShell inside the repository:

```powershell
.\scripts\setup-global-cli.ps1
```

The setup registers the launcher in the current user's PATH without requiring administrator privileges.

Restart the terminal if required.

### Usage From Any Directory

```powershell
syllabus
```

Starts the managed backend, frontend, and configured Ollama service, then opens the application in the browser.

### Available Commands

| Command | Description |
|---|---|
| `syllabus` | Start application services |
| `syllabus status` | Inspect process IDs, ports, and health |
| `syllabus logs backend -f` | Follow backend logs |
| `syllabus stop` | Stop managed services |
| `syllabus restart` | Restart managed services |
| `syllabus help` | Display available commands and configuration |

The launcher should only terminate processes it owns or has explicitly identified as managed services.

---

## 🔄 Offline-First Architecture

The application uses an offline-first synchronization strategy.

### PWA Components

```text
React Application
       │
       ▼
Service Worker
       │
       ├── Static Asset Cache
       │
       ▼
IndexedDB
       │
       ├── Local Persistence
       │
       └── Offline Outbox
                 │
                 ▼
          Network Recovery
                 │
                 ▼
           Backend API
```

### Main Components

| Component | Responsibility |
|---|---|
| `manifest.webmanifest` | Installable application metadata |
| `sw.js` | Service Worker asset caching |
| `syllabus_tracker_offline_v1` | IndexedDB database |
| `offline_outbox` | Pending offline mutations |
| `useOfflineSync` | Network recovery reconciliation |
| `OfflineStatusBanner.tsx` | Offline connectivity status |

### Synchronization Behavior

- Local mutations are queued while offline.
- Queued operations follow FIFO ordering.
- Network recovery triggers synchronization.
- Conflict detection identifies incompatible updates.
- Pending operations are reconciled with the backend.
- The application provides non-blocking offline status feedback.

Offline functionality depends on the specific feature, cached assets, locally available data, and whether an operation requires remote inference or backend processing.

---

## ⏱️ Phase 15 — Cycle A: Pomodoro Focus Timer & Study Session Analytics

A complete, offline-first study session telemetry engine integrated with the canonical five-tier curriculum hierarchy, SQLite persistence, IndexedDB outbox queue, and analytics dashboard.

### 1. Feature Highlights
- **Curriculum-Linked Focus Sessions:** Launch a focus session directly from the header timer bar or by clicking the **Focus** button on any Tier-5 subtopic row in the Syllabus Tree.
- **Built-in Presets:**
  - **Classic Pomodoro:** 25-minute focus / 5-minute break.
  - **Deep Work:** 50-minute focus / 10-minute break.
  - **Custom Timer:** 5–120 minute focus duration with 1–30 minute break duration (strictly validated and bounded).
- **Absolute Wall-Clock Countdown:** Drift-free countdown calculation based on absolute target deadlines (`Date.now() + durationSeconds * 1000`). Recalculates immediately upon visibility changes, window focus, tab backgrounding, and mobile WebView restoration.
- **Persistent Timer State:** Automatically serialized in `localStorage["syllabus_tracker_pomodoro_v1"]`. Preserves running or paused timer status across page reloads, tab navigation, and mobile suspension without restarting or losing session context.
- **Sound & Web Audio API:** Gentle audio chime upon focus or break completion without external audio assets or network downloads, with a user-configurable mute toggle.
- **Multi-Tab Coordination:** Cross-tab state synchronization via `BroadcastChannel` preventing independent multiple timer engines from firing duplicate completion records.

### 2. Telemetry & Invariants
- **Telemetry Isolation:** Study sessions record immutable time tracking events without modifying topic completion states or the curriculum hierarchy.
- **Elective Enrollment Isolation:** The backend strictly validates that target nodes belong to the specified syllabus and are actively enrolled. Unenrolled elective nodes are rejected and excluded from focus analytics.
- **Completion Prompt:** Upon natural completion of a focus session, a non-intrusive toast notification provides a 1-click **Mark Topic Complete** action, requiring student consent and calling the existing canonical completion API.
- **Study Streak Integration:** Naturally completed focus session days qualify toward active study streaks without inflating streak days or altering historical completion semantics.

### 3. Study Session Persistence & REST API

**Endpoint:** `POST /api/syllabus/{syllabus_id}/sessions`

#### Request Payload (`StudySessionCreate`)
```json
{
  "node_id": "top_dp_knapsack",
  "duration_minutes": 25,
  "mode": "pomodoro_25",
  "client_session_id": "sess_f81d4fae-7dec-11d0-a765-00a0c91e6bf6"
}
```

#### Response Payload (`StudySessionEventResponse`)
- **HTTP 201 Created** for a newly persisted session event.
- **HTTP 200 OK** for an idempotent retry of an identical session request.
- **HTTP 409 Conflict** for conflicting payload reuse of an existing `client_session_id`.
- **HTTP 422 Unprocessable Entity** for unenrolled electives, duration out of range (1–240), or invalid modes.

```json
{
  "id": 42,
  "syllabus_id": "syl_pomodoro_test",
  "node_id": "top_dp_knapsack",
  "node_title": "0/1 Knapsack Problem",
  "duration_minutes": 25,
  "mode": "pomodoro_25",
  "completed_at": "2026-11-23T12:00:00Z",
  "client_session_id": "sess_f81d4fae-7dec-11d0-a765-00a0c91e6bf6",
  "created_at": "2026-11-23T12:00:00Z",
  "is_idempotent_duplicate": false
}
```

### 4. Focus Analytics Extensions

`GET /api/syllabus/{syllabus_id}/analytics` returns extended focus metrics:
- `total_focus_minutes`: Cumulative focused study minutes across enrolled topics.
- `total_focus_sessions`: Total completed study sessions recorded.
- `daily_focus_minutes`: 14-day date series (`[{ date: "YYYY-MM-DD", minutes: int }]`) aligned with daily completion velocity.

### 5. Verification Commands
- **Backend Compilation:** `backend\venv\Scripts\python.exe -m compileall backend/app backend/tests`
- **Backend Tests:** `pytest backend/tests/test_study_sessions.py -v`
- **Frontend Typecheck:** `npm --prefix frontend run typecheck`
- **Frontend Unit Tests:** `npm --prefix frontend test -- PomodoroTimer.test.tsx --run`
- **Production Build:** `npm --prefix frontend run build`

---

## 🔌 API and Operational Endpoints

The FastAPI backend exposes REST endpoints for curriculum management, extraction, analytics, study planning, and document processing.

### Principal Endpoint Reference

| Endpoint | Method | Purpose |
|---|---|---|
| `/health` | GET | Liveness and operational diagnostics |
| `/ready` | GET | Readiness and database connectivity |
| `/api/syllabus/{id}/review` | GET | Review extracted curriculum and electives |
| `/api/syllabus/{id}/finalize-enrollment` | POST | Finalize elective enrollment |
| `/api/syllabus/{id}/analytics` | GET | Retrieve study analytics |
| `/api/syllabus/{id}/revisions/due` | GET | Retrieve due revision topics |
| `/api/scrape/preview` | POST | Preview a syllabus URL |
| `/api/scrape/ingest` | POST | Ingest a syllabus URL |
| `/api/syllabus/restore-backup` | POST | Restore a compatible backup |

Refer to the live Swagger documentation for the authoritative request schemas, response models, authentication requirements, and complete endpoint inventory.

[Open Production API Documentation](https://syllabustrackerchecklist-production.up.railway.app/docs)

### Health vs Readiness

**Liveness — `/health`**

Indicates whether the API process is alive and reports configured operational diagnostics.

**Readiness — `/ready`**

Checks whether the application is ready to serve requests, including database connectivity.

Operational endpoints must not disclose secrets, credentials, or sensitive database information.

---

## 🔐 Security and Privacy

Security is treated as an architectural requirement rather than a frontend-only feature.

### Document Upload Security

- Server-side upload size enforcement.
- File-format validation.
- PDF page-count limits.
- Document processing timeouts.
- Bounded extraction retries.
- Temporary file handling.
- Magic-byte validation for supported incoming files.

### Web Scraping Security

- SSRF protection.
- Private IP and subnet blocking.
- Cloud metadata endpoint blocking.
- Safe URL validation.
- Destination validation.
- Secure document download handling.

### AI Security

- Explicit untrusted-content delimiters.
- Prompt-injection defense.
- Structured output validation.
- Evidence-based answer verification.
- Automatic abstention when evidence is insufficient.

### Data Security

- SQLite foreign-key enforcement.
- Transactional persistence.
- Historical event records.
- Secret separation between frontend and backend.
- Database readiness checks.
- Validated backup restoration.

### Privacy Considerations

The local AI provider offers a route for processing syllabus content without sending it to an external AI provider.

Cloud AI providers and hosted backend services may process data outside the local device, depending on configuration.

Users deploying the application should review the privacy policies and data-handling requirements of their selected hosting and inference providers.

---

## 📂 Project Structure

The following is a logical architectural overview. Exact filenames and directories should be verified against the current repository.

```text
Syllabus_Tracker_checklist/
│
├── app/
│   ├── main.py
│   ├── api/
│   ├── models/
│   ├── schemas/
│   ├── services/
│   ├── database/
│   ├── extraction/
│   ├── analytics/
│   ├── retrieval/
│   └── security/
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── stores/
│   │   ├── utils/
│   │   └── types/
│   │
│   ├── public/
│   │   ├── manifest.webmanifest
│   │   └── sw.js
│   │
│   ├── android/
│   ├── ios/
│   ├── capacitor.config.ts
│   ├── package.json
│   └── .env.example
│
├── scripts/
│   ├── setup-global-cli.ps1
│   └── ...
│
├── tests/
│   ├── backend/
│   └── ...
│
├── requirements.txt
├── README.md
├── .gitignore
└── ...
```

---

## 🧪 Testing and Quality Assurance

The project uses a multi-layered testing strategy.

### Backend Testing

Frameworks:

```text
pytest
pytest-asyncio
```

Recommended coverage areas:

- Document ingestion.
- File validation.
- PDF page limits.
- Structured extraction.
- Deterministic fallback.
- Five-tier hierarchy validation.
- Elective enrollment.
- Historical progress preservation.
- Leaf-only completion persistence.
- Contact-hour extraction.
- Lab detection.
- SQLite transaction behavior.
- SM-2 revision scheduling.
- FTS5 retrieval.
- Backup and restoration.
- SSRF protection.
- Health and readiness endpoints.

### Frontend Testing

Frameworks:

```text
Vitest
React Testing Library
```

Recommended coverage areas:

- Curriculum tree rendering.
- Tri-state checkbox behavior.
- Progress calculations.
- Elective onboarding.
- Theme switching.
- Command palette navigation.
- Offline outbox behavior.
- Academic plan updates.
- Flashcard evaluation.
- Responsive UI behavior.

### Native Mobile Testing

Validate:

- Android application startup.
- iOS application startup.
- Native back-button behavior.
- Native status bar synchronization.
- Share-sheet export.
- Incoming shared documents.
- File validation.
- API connectivity.
- Offline and recovery behavior.

### Suggested Local Verification Commands

Backend:

```bash
pytest -q
```

Frontend:

```bash
cd frontend

npm run build
```

Frontend tests:

```bash
npm run test
```

> Use the actual scripts defined in `frontend/package.json`. A successful production build does not independently prove native runtime correctness or production integration.

---

## 🧪 End-to-End Testing & Mobile Viewport Audit

Phase 20 adds deterministic headless Chromium Playwright end-to-end testing across desktop (`1440×900`) and mobile (`360×800`) viewports, validating real frontend-to-FastAPI integration, authentication/tenant isolation, offline IndexedDB synchronization, and responsive mobile layout geometry.

### Architecture & Isolation Guarantees

- **Isolated Backend Harness (`scripts/run_e2e_backend.py`):** Boots FastAPI on `127.0.0.1:8000` backed by a disposable temporary SQLite database directory (`syllabus_tracker_e2e_*`) with safety guards preventing access to development or production database files.
- **Deterministic Extraction & Zero External Network Calls:** Runs with `EXTRACTION_PROVIDER=rule_based`, `ENVIRONMENT=test`, and `E2E_TESTING=1` so `.md`/`.txt` curriculum uploads complete deterministically without Ollama or OpenAI keys.
- **Real JWT Auth + Test Token Shim:** Patches only Google OAuth ID-token signature verification inside E2E test mode to accept deterministic HS256-signed JWTs (`frontend/e2e/helpers/auth.ts`) while keeping `/api/auth/google`, `/api/auth/me`, `/api/auth/claim-legacy`, and SQLite tenant ownership checks live.
- **Production Preview Frontend (`127.0.0.1:4173`):** Built with `VITE_API_BASE_URL=http://127.0.0.1:8000/api` and served via `vite preview`. Tests execute sequentially (`workers: 1`) to share the isolated SQLite instance without lock races.

### Covered Test Suites

| Spec File | Coverage |
| --- | --- |
| `frontend/e2e/syllabus-lifecycle.spec.ts` | `.md` upload, SSE completion, 5-tier tree expansion, leaf toggling & reload persistence, elective onboarding/updating (`update-enrollment`), sidebar rename/switching, delete cascade |
| `frontend/e2e/auth-and-offline-sync.spec.ts` | Guest-to-authenticated login & `/api/auth/claim-legacy`, reload restoration (`/api/auth/me`), logout workspace clearing, cross-user & unauthenticated `404` isolation, offline IndexedDB `offline_outbox` queueing & reconnect replay, `503` retry recovery and `404` conflict recording |
| `frontend/e2e/mobile-viewport-audit.spec.ts` | `360×800` touch-device audit across empty state, sidebar drawer, upload modal, curriculum tree, electives modal, Analytics, Daily Agenda, Study Coach, Report Card, and Mock Exam modal (`scrollWidth <= clientWidth`, touch target bounds, zero control clipping) |

### Running Playwright Locally

1. Install Chromium (first-time setup):

```bash
npx --prefix frontend playwright install chromium
```

2. Run the full suite (automatically starts the isolated FastAPI server and builds/serves `frontend/dist`):

```bash
npm --prefix frontend run test:e2e
```

3. Targeted runs, interactive debugger, and HTML report:

```bash
npm --prefix frontend run test:e2e:desktop
npm --prefix frontend run test:e2e:mobile
npm --prefix frontend run test:e2e:ui
npx --prefix frontend playwright show-report frontend/playwright-report
```

> **Windows Notes:** `frontend/playwright.config.ts` automatically resolves `backend/venv/Scripts/python.exe` (override with `E2E_PYTHON` if needed). In Windows PowerShell 5.1, run commands separately or via `;` rather than `&&`. Set `PW_SKIP_BUILD=1` only if `frontend/dist` is already built with `VITE_API_BASE_URL=http://127.0.0.1:8000/api`.

### Troubleshooting & CI Pipeline

- **Port Conflicts (`8000` or `4173`):** Stop local `uvicorn` or `vite preview` processes before running `test:e2e`; `reuseExistingServer` is disabled to guarantee clean isolated state.
- **Temporary SQLite Cleanup:** `scripts/run_e2e_backend.py` removes its temporary directory on graceful shutdown (`atexit`). If a run is force-killed on Windows, remove leftover `%TEMP%\syllabus_tracker_e2e_*` folders manually.
- **GitHub Actions CI:** `.github/workflows/ci.yml` defines the `e2e-playwright-verify` job (gated on `backend-verify` and `frontend-verify`), installing Playwright Chromium with system dependencies, executing `npm --prefix frontend run test:e2e`, and uploading `playwright-e2e-report` (`frontend/playwright-report/` and `frontend/test-results/`).

---

## 🚢 Deployment

### Production Architecture

```text
                 USER
                  │
                  ▼
          Vercel Edge CDN
                  │
                  ▼
          React 19 / PWA
                  │
                  │ HTTPS API Requests
                  ▼
             Railway
                  │
                  ▼
           FastAPI Backend
                  │
                  ▼
             SQLModel
                  │
                  ▼
          SQLite WAL Database
                  │
                  ▼
        Persistent Railway Volume
```

### Frontend Deployment

Platform:

```text
Vercel
```

Production URL:

https://z-syllabus.vercel.app

Configure the frontend build environment with the production API URL.

Ensure that Vercel build settings point to the correct frontend root directory and build command.

### Backend Deployment

Platform:

```text
Railway
```

Production API:

https://syllabustrackerchecklist-production.up.railway.app

Ensure:

- Python runtime compatibility.
- Correct ASGI startup command.
- Required environment variables.
- Persistent SQLite storage.
- Correct CORS configuration.
- Database directory permissions.
- Health and readiness probes.
- Database backup strategy.

### SQLite Persistence

The production backend uses persistent volume storage for SQLite data.

The database must not be stored exclusively in an ephemeral container filesystem.

The deployment should preserve:

- Database files.
- WAL-related consistency.
- Backup availability.
- Correct database paths.
- Safe shutdown and restart behavior.

---

## 📦 Capacitor Build and Synchronization

Native build scripts are maintained in:

```text
frontend/package.json
```

### Synchronize Native Projects

```bash
npm run cap:sync
```

Builds the Vite production bundle and synchronizes web assets and Capacitor plugins.

### Open Android Studio

```bash
npm run cap:android
```

Builds frontend assets, synchronizes the Android project, and opens Android Studio.

### Open Xcode

```bash
npm run cap:ios
```

Builds frontend assets, synchronizes the iOS project, and opens the Xcode workspace.

### Android Prerequisites

- Android Studio.
- Android SDK.
- Android API Level 35 target.
- Android Build Tools 35.0.0.
- JDK 17 or JDK 21, as compatible with the configured Gradle toolchain.

### iOS Prerequisites

- macOS.
- Xcode 15 or newer.
- CocoaPods.
- Valid Apple Developer provisioning configuration for physical-device signing.

**Platform limitation:** Native iOS binaries must be compiled and signed on macOS using Xcode. The iOS project can be maintained from Windows, but a Windows machine cannot perform the native Xcode build.

### Release Artifacts

Android:

```text
.apk
.aab
```

iOS:

```text
.ipa
```

Actual output paths depend on the configured Gradle and Xcode build settings.

---

## 🛠️ Troubleshooting

### 1. Frontend Cannot Connect to Backend

Verify:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000/api
```

Check that FastAPI is running and that the configured API base URL is reachable.

For Android Emulator, use:

```env
VITE_API_BASE_URL=http://10.0.2.2:8000/api
```

### 2. Ollama Provider Is Unavailable

Check:

```bash
ollama list
```

Verify that the selected model is installed and the Ollama service is running.

### 3. Legacy DOC Files Fail to Process

Verify LibreOffice installation and executable availability.

### 4. Scanned PDFs Cannot Be Extracted

Check whether Docling fallback is installed and enabled.

```env
ENABLE_DOCLING_FALLBACK=true
```

Docling can require significant memory and additional dependencies. Enable it only when the deployment environment can support it.

### 5. Offline Changes Are Not Synchronizing

Check:

- Browser connectivity.
- IndexedDB availability.
- Outbox persistence.
- Backend readiness.
- Authentication or authorization requirements, if enabled.
- Failed operation and conflict logs.

### 6. Native Mobile API Requests Fail

Verify that the production or local backend URL is configured before the Vite build and Capacitor synchronization.

Remember that native WebViews do not automatically resolve backend-relative `/api` paths to the development machine.

### 7. SQLite Database Appears to Reset After Deployment

Verify that:

- The Railway persistent volume is attached.
- The database path points inside the mounted volume.
- The backend process has write permissions.
- Database initialization does not recreate an existing database.
- Backup and restoration procedures are configured.

---

## 🗺️ Roadmap

The following table summarizes the major development milestones represented by the current project specification.

| Phase | Milestone | Capability |
|---|---|---|
| Core | Curriculum Engine | Five-tier hierarchy and progress tracking |
| Core | AI Extraction | Local/cloud structured extraction |
| Core | Enrollment | Elective onboarding and historical preservation |
| Phase 10 | Interface Modernization | Theme system and global command palette |
| Phase 11 | Offline and Mobile UX | Responsive UI and PWA synchronization |
| Phase 12 | Study Intelligence | Analytics and SM-2 scheduling |
| Phase 13A | Academic Planning | Multi-syllabus comparison and GPA/credit planner |
| Phase 13B | AI Study Assistant | FTS5 retrieval and grounded flashcards |
| Phase 13C | Native Integration | Share-sheet, filesystem, and document ingestion |
| Phase 14 | Calendar & Dependency Map | Subscribed iCal calendar feeds and curriculum mastery map |
| Phase 15B | Shareable Progress | Revocable, token-authenticated read-only progress links |
| Step 1 | Capacitor Packaging | Android and iOS native application packaging |

---

## 🤝 Contributing

Contributions, suggestions, bug reports, and improvements are welcome.

### Suggested Contribution Workflow

1. Fork the repository.
2. Create a feature branch.
3. Implement the change.
4. Add or update relevant tests.
5. Run backend and frontend verification.
6. Ensure existing hierarchy and persistence invariants remain intact.
7. Submit a pull request with a clear description.

### Engineering Guidelines

- Preserve the canonical five-tier hierarchy.
- Never persist derived parent completion states as independent truth.
- Preserve historical progress when electives change.
- Keep source evidence attached to extracted topics.
- Treat imported documents as untrusted content.
- Keep AI extraction retries bounded.
- Preserve offline synchronization semantics.
- Avoid introducing duplicated academic business logic in native applications.
- Maintain backward compatibility for existing backup schemas.

For bug reports, include:

- Expected behavior.
- Actual behavior.
- Reproduction steps.
- Relevant logs.
- Environment details.
- Screenshots where appropriate.

---

## 📄 License

A license has not been specified in this README.

Until a license file is added to the repository, do not assume that the project is open-source or that unrestricted reuse, modification, or redistribution is permitted.

---

## 👨‍💻 Project

**Hierarchical Syllabus Checklist & Progress Tracker**

Production Application:

https://z-syllabus.vercel.app

Backend API:

https://syllabustrackerchecklist-production.up.railway.app

API Documentation:

https://syllabustrackerchecklist-production.up.railway.app/docs

Repository:

https://github.com/farhanahmad2106-cpu/Syllabus_Tracker_checklist

---

<p align="center">

**Built to transform static academic syllabi into actionable learning journeys.**

📚 Structure Your Curriculum · 🎯 Track Your Progress · 🧠 Learn Smarter

</p>
