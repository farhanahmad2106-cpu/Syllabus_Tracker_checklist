import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X,
  Plus,
  Trash2,
  Edit2,
  Check,
  ChevronDown,
  ChevronUp,
  FileQuestion,
  AlertCircle,
  HelpCircle,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Sparkles,
  Cpu,
} from 'lucide-react';
import type {
  PracticeQuestion,
  PracticeQuestionCreate,
  PracticeQuestionDifficulty,
  PracticeQuestionReadiness,
  PracticeQuestionUpdate,
} from '../types/syllabus';
import {
  createPracticeQuestion,
  deletePracticeQuestion,
  fetchPracticeQuestions,
  generatePracticeQuestions,
  updatePracticeQuestion,
} from '../lib/api';

interface PracticeQuestionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  syllabusId: string;
  nodeId: string | null;
  nodeTier: 'module' | 'subtopic';
  nodeTitle: string;
  onQuestionCountsChange?: (nodeId: string, count: number) => void;
  onStartMockExam?: (nodeId: string, nodeTier: 'module' | 'subtopic', nodeTitle: string) => void;
}

export const PracticeQuestionsModal: React.FC<PracticeQuestionsModalProps> = ({
  isOpen,
  onClose,
  syllabusId,
  nodeId,
  nodeTier,
  nodeTitle,
  onQuestionCountsChange,
  onStartMockExam,
}) => {
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Filter State
  const [readinessFilter, setReadinessFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');

  // Form State
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [questionText, setQuestionText] = useState<string>('');
  const [answerNotes, setAnswerNotes] = useState<string>('');
  const [examYear, setExamYear] = useState<string>('');
  const [paperLabel, setPaperLabel] = useState<string>('');
  const [difficulty, setDifficulty] = useState<PracticeQuestionDifficulty>('medium');
  const [marks, setMarks] = useState<string>('');

  // Editing State
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editText, setEditText] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editYear, setEditYear] = useState<string>('');
  const [editPaper, setEditPaper] = useState<string>('');
  const [editDifficulty, setEditDifficulty] = useState<PracticeQuestionDifficulty>('medium');
  const [editMarks, setEditMarks] = useState<string>('');

  // Expanded Solution Notes Map
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});

  // Deleting State
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Auto-Generator State (Phase 16 - Cycle A)
  const [isGenOpen, setIsGenOpen] = useState<boolean>(false);
  const [generating, setGenerating] = useState<boolean>(false);
  const [genCount, setGenCount] = useState<number>(3);
  const [genDifficulty, setGenDifficulty] = useState<string>('mixed');
  const [genPaperLabel, setGenPaperLabel] = useState<string>('AI Mock');
  const [genExamYear, setGenExamYear] = useState<string>('');
  const [genSuccessInfo, setGenSuccessInfo] = useState<{ count: number; mode: string } | null>(null);

  // Load questions when modal opens
  const loadQuestions = useCallback(async () => {
    if (!isOpen || !nodeId || !syllabusId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPracticeQuestions(syllabusId, nodeId);
      setQuestions(res.questions);
      if (onQuestionCountsChange) {
        onQuestionCountsChange(nodeId, res.questions.length);
      }
    } catch (err) {
      console.error('Failed to load practice questions:', err);
      setError('Failed to load practice questions. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [isOpen, nodeId, syllabusId, onQuestionCountsChange]);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  // Keyboard Escape listener
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Computed summary for current node
  const summary = useMemo(() => {
    const total = questions.length;
    const solved = questions.filter((q) => q.readiness_status === 'solved').length;
    const needsPractice = questions.filter((q) => q.readiness_status === 'needs_practice').length;
    const unattempted = questions.filter((q) => q.readiness_status === 'unattempted').length;
    const percent = total > 0 ? Math.round((solved / total) * 1000) / 10 : 0;
    return { total, solved, needsPractice, unattempted, percent };
  }, [questions]);

  // Filtered list
  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (readinessFilter !== 'all' && q.readiness_status !== readinessFilter) {
        return false;
      }
      if (difficultyFilter !== 'all' && q.difficulty !== difficultyFilter) {
        return false;
      }
      return true;
    });
  }, [questions, readinessFilter, difficultyFilter]);

  // Handle Create
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nodeId || !questionText.trim()) return;

    setSubmitting(true);
    setError(null);

    const parsedYear = examYear.trim() ? parseInt(examYear.trim(), 10) : undefined;
    const parsedMarks = marks.trim() ? parseFloat(marks.trim()) : undefined;

    const payload: PracticeQuestionCreate = {
      node_id: nodeId,
      question_text: questionText.trim(),
      answer_notes: answerNotes.trim() ? answerNotes.trim() : null,
      exam_year: parsedYear && !isNaN(parsedYear) ? parsedYear : null,
      paper_label: paperLabel.trim() ? paperLabel.trim() : null,
      difficulty,
      marks: parsedMarks && !isNaN(parsedMarks) && parsedMarks > 0 ? parsedMarks : null,
      readiness_status: 'unattempted',
    };

    try {
      const created = await createPracticeQuestion(syllabusId, payload);
      const updatedList = [created, ...questions];
      setQuestions(updatedList);
      if (onQuestionCountsChange) {
        onQuestionCountsChange(nodeId, updatedList.length);
      }
      // Reset form
      setQuestionText('');
      setAnswerNotes('');
      setExamYear('');
      setPaperLabel('');
      setDifficulty('medium');
      setMarks('');
      setIsFormOpen(false);
    } catch (err) {
      console.error('Failed to create practice question:', err);
      setError('Failed to create practice question. Verify question text and fields.');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle AI / Offline Question Generation (Phase 16 - Cycle A)
  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nodeId) return;

    setGenerating(true);
    setError(null);
    setGenSuccessInfo(null);

    const parsedYear = genExamYear.trim() ? parseInt(genExamYear.trim(), 10) : undefined;

    try {
      const res = await generatePracticeQuestions(syllabusId, {
        node_id: nodeId,
        count: genCount,
        difficulty: genDifficulty as any,
        paper_label: genPaperLabel.trim() || undefined,
        exam_year: parsedYear && !isNaN(parsedYear) ? parsedYear : undefined,
      });

      const updatedList = [...res.questions, ...questions];
      setQuestions(updatedList);
      if (onQuestionCountsChange) {
        onQuestionCountsChange(nodeId, updatedList.length);
      }
      setGenSuccessInfo({
        count: res.generated_count,
        mode: res.generation_mode,
      });
      setIsGenOpen(false);
    } catch (err: any) {
      console.error('Failed to auto-generate questions:', err);
      setError(err?.message || 'Failed to auto-generate questions. Please try again.');
    } finally {
      setGenerating(false);
    }
  };

  // Handle Quick Readiness Status Transition
  const handleStatusChange = async (q: PracticeQuestion, newStatus: PracticeQuestionReadiness) => {
    if (q.readiness_status === newStatus) return;

    // Optimistic update
    const previous = [...questions];
    setQuestions((prev) =>
      prev.map((item) => (item.id === q.id ? { ...item, readiness_status: newStatus } : item))
    );

    try {
      const updated = await updatePracticeQuestion(syllabusId, q.id, {
        readiness_status: newStatus,
      });
      setQuestions((prev) => prev.map((item) => (item.id === q.id ? updated : item)));
    } catch (err) {
      console.error('Failed to update question status:', err);
      setQuestions(previous);
      setError('Failed to update question readiness status.');
    }
  };

  // Handle Start Edit
  const handleStartEdit = (q: PracticeQuestion) => {
    setEditingQuestionId(q.id);
    setEditText(q.question_text);
    setEditNotes(q.answer_notes || '');
    setEditYear(q.exam_year ? String(q.exam_year) : '');
    setEditPaper(q.paper_label || '');
    setEditDifficulty(q.difficulty);
    setEditMarks(q.marks ? String(q.marks) : '');
  };

  // Handle Save Edit
  const handleSaveEdit = async (questionId: string) => {
    if (!editText.trim()) return;

    const parsedYear = editYear.trim() ? parseInt(editYear.trim(), 10) : null;
    const parsedMarks = editMarks.trim() ? parseFloat(editMarks.trim()) : null;

    const payload: PracticeQuestionUpdate = {
      question_text: editText.trim(),
      answer_notes: editNotes.trim() ? editNotes.trim() : null,
      exam_year: parsedYear && !isNaN(parsedYear) ? parsedYear : null,
      paper_label: editPaper.trim() ? editPaper.trim() : null,
      difficulty: editDifficulty,
      marks: parsedMarks && !isNaN(parsedMarks) && parsedMarks > 0 ? parsedMarks : null,
    };

    try {
      const updated = await updatePracticeQuestion(syllabusId, questionId, payload);
      setQuestions((prev) => prev.map((item) => (item.id === questionId ? updated : item)));
      setEditingQuestionId(null);
    } catch (err) {
      console.error('Failed to update question:', err);
      setError('Failed to save question edits.');
    }
  };

  // Handle Delete
  const handleDelete = async (questionId: string) => {
    try {
      await deletePracticeQuestion(syllabusId, questionId);
      const updatedList = questions.filter((q) => q.id !== questionId);
      setQuestions(updatedList);
      if (onQuestionCountsChange && nodeId) {
        onQuestionCountsChange(nodeId, updatedList.length);
      }
      setDeletingId(null);
    } catch (err) {
      console.error('Failed to delete question:', err);
      setError('Failed to delete question.');
    }
  };

  const toggleNotes = (id: string) => {
    setExpandedNotes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 pb-safe"
      data-testid="practice-questions-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[92dvh] animate-in fade-in duration-150"
        role="dialog"
        aria-modal="true"
        aria-label="Practice Questions & Past Papers"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between bg-[var(--bg-surface-elevated)]">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="p-2.5 bg-violet-500/15 text-violet-600 dark:text-violet-400 rounded-xl shrink-0">
              <FileQuestion className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[var(--text-primary)] truncate">
                  Exam & Practice Question Bank
                </h2>
                <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/20 shrink-0">
                  {nodeTier === 'module' ? 'Module PYQs' : 'Subtopic PYQs'}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] truncate" title={nodeTitle}>
                {nodeTitle}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onStartMockExam && (
              <button
                type="button"
                data-testid="start-mock-exam-btn"
                disabled={questions.length === 0}
                onClick={() => {
                  if (nodeId && questions.length > 0) {
                    onClose();
                    onStartMockExam(nodeId, nodeTier, nodeTitle);
                  }
                }}
                className="px-3 py-1.5 text-xs font-bold rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-xs flex items-center gap-1.5 transition-all cursor-pointer min-h-[36px]"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Start Timed Mock Exam</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-surface-hover)] transition-colors shrink-0 cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Readiness Summary Bar */}
        <div className="px-5 py-3 bg-[var(--bg-surface-elevated)]/50 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
              <span>Total Questions:</span>
              <span className="font-bold text-[var(--text-primary)] tabular-nums">{summary.total}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums">
                {summary.solved} Solved
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span className="text-amber-600 dark:text-amber-400 font-semibold tabular-nums">
                {summary.needsPractice} Needs Practice
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-400" />
              <span className="text-[var(--text-muted)] font-semibold tabular-nums">
                {summary.unattempted} Unattempted
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 font-semibold">
            <span className="text-[var(--text-muted)]">Readiness:</span>
            <span
              className={`tabular-nums font-bold ${
                summary.percent >= 80
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : summary.percent >= 40
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {summary.percent}%
            </span>
          </div>
        </div>

        {/* Filter and Action Bar */}
        <div className="px-5 py-2.5 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2.5 bg-[var(--bg-surface)]">
          <div className="flex items-center gap-2 flex-wrap">
            {/* Readiness filter */}
            <select
              value={readinessFilter}
              onChange={(e) => setReadinessFilter(e.target.value)}
              className="px-2.5 py-1 text-xs bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-secondary)] focus:outline-hidden focus:ring-1 focus:ring-violet-500"
              aria-label="Filter by readiness status"
            >
              <option value="all">All Statuses</option>
              <option value="unattempted">Unattempted</option>
              <option value="needs_practice">Needs Practice</option>
              <option value="solved">Solved</option>
            </select>

            {/* Difficulty filter */}
            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value)}
              className="px-2.5 py-1 text-xs bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-secondary)] focus:outline-hidden focus:ring-1 focus:ring-violet-500"
              aria-label="Filter by difficulty"
            >
              <option value="all">All Difficulties</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="auto-generate-toggle-btn"
              onClick={() => {
                setIsGenOpen((prev) => !prev);
                if (isFormOpen) setIsFormOpen(false);
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isGenOpen ? 'Close Generator' : 'Auto-Generate'}</span>
            </button>

            <button
              type="button"
              data-testid="add-question-toggle-btn"
              onClick={() => {
                setIsFormOpen((prev) => !prev);
                if (isGenOpen) setIsGenOpen(false);
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isFormOpen ? 'Close Form' : 'Add Question'}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="p-4 sm:p-5 flex flex-col gap-4 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                onClick={() => setError(null)}
                className="text-xs font-semibold hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {genSuccessInfo && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Successfully generated {genSuccessInfo.count} practice questions (
                  {genSuccessInfo.mode === 'llm' ? 'AI Grounded' : 'Deterministic Grounded'}).
                </span>
              </div>
              <button
                onClick={() => setGenSuccessInfo(null)}
                className="text-xs font-semibold hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Auto-Generate Questions Accordion (Phase 16 - Cycle A) */}
          {isGenOpen && (
            <form
              onSubmit={handleGenerate}
              className="p-4 rounded-xl border border-indigo-500/30 bg-gradient-to-br from-indigo-500/5 to-purple-500/5 space-y-3 animate-in fade-in duration-200"
              data-testid="auto-generate-form"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Auto-Generate Grounded Questions
                </h3>
                <span className="text-[10px] text-[var(--text-muted)]">
                  Grounded in node syllabus & notes
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label
                    htmlFor="gen-count"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Count (1-10)
                  </label>
                  <select
                    id="gen-count"
                    value={genCount}
                    onChange={(e) => setGenCount(parseInt(e.target.value, 10))}
                    className="w-full px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-hidden focus:ring-2 focus:ring-indigo-500/50"
                  >
                    <option value={1}>1 Question</option>
                    <option value={3}>3 Questions</option>
                    <option value={5}>5 Questions</option>
                    <option value={10}>10 Questions</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="gen-difficulty"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Target Difficulty
                  </label>
                  <select
                    id="gen-difficulty"
                    value={genDifficulty}
                    onChange={(e) => setGenDifficulty(e.target.value)}
                    className="w-full px-2 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-hidden focus:ring-2 focus:ring-indigo-500/50"
                  >
                    <option value="mixed">Mixed</option>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="gen-paper-label"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Paper / Session
                  </label>
                  <input
                    id="gen-paper-label"
                    type="text"
                    maxLength={80}
                    value={genPaperLabel}
                    onChange={(e) => setGenPaperLabel(e.target.value)}
                    placeholder="e.g. AI Mock 2024"
                    className="w-full px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-indigo-500/50"
                  >
                  </input>
                </div>

                <div>
                  <label
                    htmlFor="gen-exam-year"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Exam Year (Opt)
                  </label>
                  <input
                    id="gen-exam-year"
                    type="number"
                    min={1990}
                    max={2100}
                    value={genExamYear}
                    onChange={(e) => setGenExamYear(e.target.value)}
                    placeholder="e.g. 2024"
                    className="w-full px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-indigo-500/50"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsGenOpen(false)}
                  className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={generating}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {generating ? (
                    <>
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      <span>Generating...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Generate Grounded Questions</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* Add Question Form Accordion */}
          {isFormOpen && (
            <form
              onSubmit={handleCreate}
              className="p-4 rounded-xl border border-violet-500/30 bg-[var(--bg-surface-elevated)] space-y-3 animate-in fade-in duration-200"
              data-testid="practice-question-form"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-violet-600 dark:text-violet-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> New Practice / Past Paper Question
                </h3>
              </div>

              <div>
                <label
                  htmlFor="pq-question-text"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  Question Text <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="pq-question-text"
                  required
                  rows={3}
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  placeholder="e.g. State and prove Master's Theorem for divide-and-conquer recurrences."
                  className="w-full px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-violet-500/50 resize-y"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label
                    htmlFor="pq-exam-year"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Exam Year
                  </label>
                  <input
                    id="pq-exam-year"
                    type="number"
                    min={1990}
                    max={2100}
                    value={examYear}
                    onChange={(e) => setExamYear(e.target.value)}
                    placeholder="e.g. 2023"
                    className="w-full px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-violet-500/50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pq-paper-label"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Session / Paper
                  </label>
                  <input
                    id="pq-paper-label"
                    type="text"
                    maxLength={80}
                    value={paperLabel}
                    onChange={(e) => setPaperLabel(e.target.value)}
                    placeholder="e.g. End-Term Slot A"
                    className="w-full px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-violet-500/50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pq-difficulty"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Difficulty
                  </label>
                  <select
                    id="pq-difficulty"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as PracticeQuestionDifficulty)}
                    className="w-full px-2 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-hidden focus:ring-2 focus:ring-violet-500/50"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pq-marks"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Marks
                  </label>
                  <input
                    id="pq-marks"
                    type="number"
                    step="0.5"
                    min={0.5}
                    max={500}
                    value={marks}
                    onChange={(e) => setMarks(e.target.value)}
                    placeholder="e.g. 5 or 10"
                    className="w-full px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-violet-500/50"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="pq-answer-notes"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  Solution Notes / Key Hints (Optional)
                </label>
                <textarea
                  id="pq-answer-notes"
                  rows={2}
                  value={answerNotes}
                  onChange={(e) => setAnswerNotes(e.target.value)}
                  placeholder="Add solution steps, derivation hints, or key formulae..."
                  className="w-full px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-violet-500/50 resize-y"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !questionText.trim()}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-violet-600 hover:bg-violet-700 text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Save Question'}
                </button>
              </div>
            </form>
          )}

          {/* Loading State */}
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
              <Clock className="w-6 h-6 animate-spin text-violet-500" />
              <span className="text-xs">Loading practice questions...</span>
            </div>
          ) : filteredQuestions.length === 0 ? (
            <div className="py-12 px-4 text-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/30 flex flex-col items-center justify-center gap-2">
              <HelpCircle className="w-8 h-8 text-[var(--text-muted)] opacity-60" />
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                No questions found
              </h4>
              <p className="text-xs text-[var(--text-muted)] max-w-sm">
                {questions.length === 0
                  ? 'No practice or past-paper questions mapped to this topic yet. Click "Add Question" above to start building your exam question bank.'
                  : 'No questions match the selected readiness or difficulty filters.'}
              </p>
            </div>
          ) : (
            /* Questions List */
            <div className="space-y-3" data-testid="practice-questions-list">
              {filteredQuestions.map((q) => {
                const isEditing = editingQuestionId === q.id;
                const isNotesOpen = expandedNotes[q.id];
                const isDeleting = deletingId === q.id;

                if (isEditing) {
                  return (
                    <div
                      key={q.id}
                      className="p-4 rounded-xl border border-violet-500/40 bg-[var(--bg-surface-elevated)] space-y-3"
                    >
                      <textarea
                        rows={3}
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        className="w-full px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)] focus:outline-hidden focus:ring-2 focus:ring-violet-500/50"
                      />
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <input
                          type="number"
                          placeholder="Year"
                          value={editYear}
                          onChange={(e) => setEditYear(e.target.value)}
                          className="px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)]"
                        />
                        <input
                          type="text"
                          placeholder="Session/Paper"
                          value={editPaper}
                          onChange={(e) => setEditPaper(e.target.value)}
                          className="px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)]"
                        />
                        <select
                          value={editDifficulty}
                          onChange={(e) =>
                            setEditDifficulty(e.target.value as PracticeQuestionDifficulty)
                          }
                          className="px-2 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)]"
                        >
                          <option value="easy">Easy</option>
                          <option value="medium">Medium</option>
                          <option value="hard">Hard</option>
                        </select>
                        <input
                          type="number"
                          step="0.5"
                          placeholder="Marks"
                          value={editMarks}
                          onChange={(e) => setEditMarks(e.target.value)}
                          className="px-2.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)]"
                        />
                      </div>
                      <textarea
                        rows={2}
                        placeholder="Solution notes..."
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        className="w-full px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-xs text-[var(--text-primary)]"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingQuestionId(null)}
                          className="px-3 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-lg"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(q.id)}
                          className="px-3 py-1 text-xs font-semibold bg-violet-600 text-white rounded-lg hover:bg-violet-700"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={q.id}
                    data-testid={`question-card-${q.id}`}
                    className="p-3.5 sm:p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:border-[var(--border-hover)] transition-all space-y-3"
                  >
                    {/* Header Row: Metadata Badges & Card Controls */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {/* Difficulty Badge */}
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                            q.difficulty === 'easy'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : q.difficulty === 'hard'
                              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                              : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                          }`}
                        >
                          {q.difficulty}
                        </span>

                        {/* Exam Year / Paper Badge */}
                        {(q.exam_year || q.paper_label) && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] flex items-center gap-1">
                            <Calendar className="w-2.5 h-2.5 opacity-60" />
                            {q.exam_year ? q.exam_year : ''}
                            {q.exam_year && q.paper_label ? ' • ' : ''}
                            {q.paper_label}
                          </span>
                        )}

                        {/* Marks Badge */}
                        {q.marks !== null && q.marks !== undefined && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 flex items-center gap-1">
                            <Award className="w-2.5 h-2.5" />
                            {q.marks} {q.marks === 1 ? 'Mark' : 'Marks'}
                          </span>
                        )}

                        {/* Generation Origin Badge */}
                        {q.created_by === 'llm' && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 flex items-center gap-1">
                            <Sparkles className="w-2.5 h-2.5" /> AI Generated
                          </span>
                        )}
                        {q.created_by === 'deterministic_fallback' && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 flex items-center gap-1">
                            <Cpu className="w-2.5 h-2.5" /> Offline Grounded
                          </span>
                        )}
                      </div>

                      {/* Edit / Delete actions */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(q)}
                          className="p-1.5 text-[var(--text-muted)] hover:text-violet-600 dark:hover:text-violet-400 rounded-md hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          title="Edit question"
                          aria-label="Edit question"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {isDeleting ? (
                          <div className="flex items-center gap-1 bg-red-500/10 px-2 py-0.5 rounded-lg border border-red-500/20">
                            <span className="text-[10px] text-red-600 font-medium">Delete?</span>
                            <button
                              type="button"
                              onClick={() => handleDelete(q.id)}
                              className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                            >
                              Yes
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingId(null)}
                              className="text-[10px] text-[var(--text-muted)] hover:underline cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeletingId(q.id)}
                            className="p-1.5 text-[var(--text-muted)] hover:text-red-500 rounded-md hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                            title="Delete question"
                            aria-label="Delete question"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Question Prompt */}
                    <div className="text-xs sm:text-sm font-medium text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                      {q.question_text}
                    </div>

                    {/* Source Excerpt / Grounding Quote */}
                    {q.source_quote && (
                      <div className="text-[11px] text-[var(--text-muted)] italic bg-[var(--bg-surface)] px-2.5 py-1.5 rounded-md border-l-2 border-indigo-500">
                        &ldquo;{q.source_quote}&rdquo;
                      </div>
                    )}

                    {/* One-Tap Readiness Transition Bar */}
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[var(--text-muted)] font-medium">
                          Status:
                        </span>
                        <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px]">
                          <button
                            type="button"
                            onClick={() => handleStatusChange(q, 'unattempted')}
                            className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                              q.readiness_status === 'unattempted'
                                ? 'bg-slate-500/20 text-slate-700 dark:text-slate-200 font-semibold shadow-xs'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            Unattempted
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(q, 'needs_practice')}
                            className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                              q.readiness_status === 'needs_practice'
                                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold shadow-xs'
                                : 'text-[var(--text-muted)] hover:text-amber-600'
                            }`}
                          >
                            Needs Practice
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(q, 'solved')}
                            className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                              q.readiness_status === 'solved'
                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold shadow-xs'
                                : 'text-[var(--text-muted)] hover:text-emerald-600'
                            }`}
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Solved</span>
                          </button>
                        </div>
                      </div>

                      {/* Solution Notes Expander */}
                      {q.answer_notes && (
                        <button
                          type="button"
                          onClick={() => toggleNotes(q.id)}
                          className="text-[11px] font-medium text-violet-600 dark:text-violet-400 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>{isNotesOpen ? 'Hide Solution' : 'View Solution Notes'}</span>
                          {isNotesOpen ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* Solution Notes Expandable Panel */}
                    {isNotesOpen && q.answer_notes && (
                      <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed animate-in fade-in duration-150">
                        <div className="text-[10px] uppercase font-bold text-violet-600 dark:text-violet-400 tracking-wider mb-1 flex items-center gap-1">
                          <Check className="w-3 h-3" /> Solution Key / Answer Notes
                        </div>
                        {q.answer_notes}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
