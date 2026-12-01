import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  FileQuestion,
  HelpCircle,
  Loader2,
  NotebookPen,
  Send,
  Sparkles,
  Target,
  WifiOff,
  X,
} from 'lucide-react';
import { askStudyAssistant } from '../lib/api';
import type {
  CitationSourceType,
  GroundedStudyAnswer,
  StudyAssistantRequest,
  SyllabusCitationItem,
} from '../types/syllabus';

export interface StudyAssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  syllabusId: string;
  initialLeafId?: string | null;
  initialLeafTitle?: string | null;
  activeNodeId?: string | null;
  activeNodeTitle?: string | null;
  activeNodeBreadcrumb?: string | null;
  validNodeIds?: Set<string>;
  onNavigateToLeaf?: (leafId: string) => void;
  onNavigateToNode?: (nodeId: string, excerpt?: string) => void;
}

interface ChatTurn {
  id: string;
  question: string;
  answer: GroundedStudyAnswer;
}

const SOURCE_BADGE_CONFIG: Record<
  CitationSourceType,
  { label: string; className: string; Icon: React.FC<{ className?: string }> }
> = {
  syllabus_text: {
    label: 'Syllabus',
    className:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    Icon: BookOpen,
  },
  topic_note: {
    label: 'My Note',
    className:
      'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
    Icon: NotebookPen,
  },
  practice_question: {
    label: 'PYQ Rubric',
    className:
      'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30',
    Icon: FileQuestion,
  },
};

function resolveCitationNodeId(cite: SyllabusCitationItem): string {
  return cite.node_id || cite.leaf_id || '';
}

function resolveCitationExcerpt(cite: SyllabusCitationItem): string {
  return cite.excerpt || cite.source_quote || '';
}

function resolveCitationSourceType(cite: SyllabusCitationItem): CitationSourceType {
  if (cite.source_type) return cite.source_type;
  if (cite.authority === 'personal_note') return 'topic_note';
  if (cite.authority === 'practice_question') return 'practice_question';
  return 'syllabus_text';
}

function resolveCitationTitle(cite: SyllabusCitationItem): string {
  return cite.node_title || cite.citation_label || resolveCitationNodeId(cite) || 'Topic';
}

function resolveCitationBreadcrumb(cite: SyllabusCitationItem): string {
  return cite.breadcrumb || cite.citation_label || resolveCitationTitle(cite);
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function truncateLabel(text: string, maxLen: number = 22): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export const StudyAssistantDrawer: React.FC<StudyAssistantDrawerProps> = ({
  isOpen,
  onClose,
  syllabusId,
  initialLeafId = null,
  initialLeafTitle = null,
  activeNodeId = null,
  activeNodeTitle = null,
  activeNodeBreadcrumb = null,
  validNodeIds,
  onNavigateToLeaf,
  onNavigateToNode,
}) => {
  const [question, setQuestion] = useState('');
  const [candidateNodeId, setCandidateNodeId] = useState<string | null>(null);
  const [candidateNodeTitle, setCandidateNodeTitle] = useState<string | null>(null);
  const [candidateNodeBreadcrumb, setCandidateNodeBreadcrumb] = useState<string | null>(null);
  const [isScopeEnabled, setIsScopeEnabled] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hoveredCitationKey, setHoveredCitationKey] = useState<string | null>(null);
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const prevSyllabusIdRef = useRef<string>(syllabusId);

  // Clear history & stale scope when switching syllabi
  useEffect(() => {
    if (prevSyllabusIdRef.current !== syllabusId) {
      prevSyllabusIdRef.current = syllabusId;
      setTurns([]);
      setError(null);
      setQuestion('');
      setHoveredCitationKey(null);
      setExpandedCitations({});
      setCandidateNodeId(null);
      setCandidateNodeTitle(null);
      setCandidateNodeBreadcrumb(null);
      setIsScopeEnabled(false);
    }
  }, [syllabusId]);

  // Synchronize active topic candidate & validation whenever drawer opens or props update
  useEffect(() => {
    const rawId = initialLeafId ?? activeNodeId ?? null;
    const rawTitle = initialLeafId ? initialLeafTitle : (activeNodeTitle ?? initialLeafTitle ?? null);
    const rawBreadcrumb = initialLeafId
      ? (activeNodeId === initialLeafId && activeNodeBreadcrumb ? activeNodeBreadcrumb : initialLeafTitle)
      : (activeNodeBreadcrumb ?? activeNodeTitle ?? null);

    const isStillValid = Boolean(rawId && (!validNodeIds || validNodeIds.has(rawId)));
    if (isStillValid && rawId) {
      setCandidateNodeId(rawId);
      setCandidateNodeTitle(rawTitle || rawId);
      setCandidateNodeBreadcrumb(rawBreadcrumb || rawTitle || rawId);
      // Enable by default only when launched explicitly for a topic (initialLeafId provided)
      if (initialLeafId) {
        setIsScopeEnabled(true);
      }
    } else {
      setCandidateNodeId(null);
      setCandidateNodeTitle(null);
      setCandidateNodeBreadcrumb(null);
      setIsScopeEnabled(false);
    }

    if (isOpen) {
      setError(null);
      const timer = setTimeout(() => inputRef.current?.focus(), 80);
      return () => clearTimeout(timer);
    }
  }, [
    isOpen,
    initialLeafId,
    initialLeafTitle,
    activeNodeId,
    activeNodeTitle,
    activeNodeBreadcrumb,
    validNodeIds,
  ]);

  // Handle ESC key to dismiss drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleSubmit = useCallback(
    async (overrideQuestion?: string) => {
      const q = (overrideQuestion ?? question).trim();
      if (!q || isLoading || !syllabusId) return;

      setIsLoading(true);
      setError(null);
      try {
        const activeFocusId =
          isScopeEnabled && candidateNodeId && (!validNodeIds || validNodeIds.has(candidateNodeId))
            ? candidateNodeId
            : undefined;

        const payload: StudyAssistantRequest = activeFocusId
          ? {
              question: q,
              focus_node_id: activeFocusId,
            }
          : {
              question: q,
              leaf_id: undefined,
            };

        const resp = await askStudyAssistant(syllabusId, payload);
        setTurns((prev) => [
          ...prev,
          {
            id: `turn_${Date.now()}_${prev.length}`,
            question: q,
            answer: resp,
          },
        ]);
        if (!overrideQuestion) {
          setQuestion('');
        }
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to retrieve answer from Study Assistant.';
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [question, isLoading, syllabusId, isScopeEnabled, candidateNodeId, validNodeIds]
  );

  const handleJumpToCitation = useCallback(
    (cite: SyllabusCitationItem) => {
      const targetId = resolveCitationNodeId(cite);
      if (!targetId) return;
      const excerpt = resolveCitationExcerpt(cite);
      if (onNavigateToNode) {
        onNavigateToNode(targetId, excerpt);
        onClose();
      } else if (onNavigateToLeaf) {
        onNavigateToLeaf(targetId);
        onClose();
      }
    },
    [onNavigateToNode, onNavigateToLeaf, onClose]
  );

  const renderInlineProse = (
    text: string,
    citations: SyllabusCitationItem[],
    turnId: string,
    keyPrefix: string
  ): React.ReactNode[] => {
    // Tokenize inline code (`...`), links ([label](url)), bold (**...**), italic (*...*), and citations ([n])
    const tokenRegex = /(`[^`\n]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[\d+\])/g;
    const nodes: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let tokIdx = 0;

    while ((match = tokenRegex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        nodes.push(text.slice(lastIndex, match.index));
      }
      const token = match[0];
      const key = `${keyPrefix}-${tokIdx++}`;

      if (token.startsWith('`') && token.endsWith('`')) {
        nodes.push(
          <code
            key={key}
            className="px-1.5 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-primary)]"
          >
            {token.slice(1, -1)}
          </code>
        );
      } else if (token.startsWith('**') && token.endsWith('**')) {
        nodes.push(
          <strong key={key} className="font-semibold text-[var(--text-primary)]">
            {renderInlineProse(token.slice(2, -2), citations, turnId, `${key}-b`)}
          </strong>
        );
      } else if (token.startsWith('*') && token.endsWith('*')) {
        nodes.push(
          <em key={key} className="italic">
            {renderInlineProse(token.slice(1, -1), citations, turnId, `${key}-i`)}
          </em>
        );
      } else if (token.startsWith('[') && token.includes('](') && token.endsWith(')')) {
        const splitPos = token.indexOf('](');
        const linkText = token.slice(1, splitPos);
        const rawUrl = token.slice(splitPos + 2, -1);
        if (isSafeHttpUrl(rawUrl)) {
          nodes.push(
            <a
              key={key}
              href={rawUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-600 dark:text-emerald-400 underline hover:opacity-80"
            >
              {linkText}
            </a>
          );
        } else {
          // Reject unsafe URL schemes (e.g. javascript:, data:) -> plain text
          nodes.push(linkText);
        }
      } else if (/^\[\d+\]$/.test(token)) {
        const num = Number(token.slice(1, -1));
        const cite = num >= 1 && num <= citations.length ? citations[num - 1] : undefined;
        if (cite) {
          const shortTitle = truncateLabel(resolveCitationTitle(cite), 20);
          const citeKey = `${turnId}-${num}`;
          const isHighlighted = hoveredCitationKey === citeKey;
          nodes.push(
            <button
              key={key}
              type="button"
              onClick={() => handleJumpToCitation(cite)}
              onMouseEnter={() => setHoveredCitationKey(citeKey)}
              onMouseLeave={() =>
                setHoveredCitationKey((prev) => (prev === citeKey ? null : prev))
              }
              onFocus={() => setHoveredCitationKey(citeKey)}
              onBlur={() =>
                setHoveredCitationKey((prev) => (prev === citeKey ? null : prev))
              }
              aria-label={`Citation ${num}: ${resolveCitationTitle(cite)}`}
              title={`Jump to ${resolveCitationBreadcrumb(cite)}`}
              data-testid={`citation-chip-${turnId}-${num}`}
              className={`inline-flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-2 py-0.5 mx-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer align-middle focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                isHighlighted
                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-200 border-emerald-500'
                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
              }`}
            >
              <span>[{num}]</span>
              <span className="max-w-[140px] truncate">{shortTitle}</span>
            </button>
          );
        } else {
          // Invalid/out-of-range numeric marker remains plain text
          nodes.push(token);
        }
      } else {
        nodes.push(token);
      }

      lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
      nodes.push(text.slice(lastIndex));
    }

    return nodes;
  };

  const renderSafeMarkdown = (
    markdown: string,
    citations: SyllabusCitationItem[],
    turnId: string
  ) => {
    // Split fenced code blocks first so `[n]` inside ```...``` is never parsed as a citation
    const parts = markdown.split(/(```[\s\S]*?```)/g);
    return (
      <div className="space-y-2 text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed break-words">
        {parts.map((part, pIdx) => {
          if (part.startsWith('```') && part.endsWith('```')) {
            const inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '');
            return (
              <pre
                key={`${turnId}-code-${pIdx}`}
                className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-x-auto font-mono text-[11px] text-[var(--text-primary)]"
              >
                <code>{inner}</code>
              </pre>
            );
          }

          const lines = part.split('\n');
          return (
            <React.Fragment key={`${turnId}-prose-${pIdx}`}>
              {lines.map((line, lIdx) => {
                const trimmed = line.trim();
                const lineKey = `${turnId}-${pIdx}-${lIdx}`;
                if (!trimmed) {
                  return <div key={lineKey} className="h-1" aria-hidden="true" />;
                }
                if (trimmed.startsWith('### ')) {
                  return (
                    <h4 key={lineKey} className="text-xs sm:text-sm font-bold text-[var(--text-primary)] pt-1">
                      {renderInlineProse(trimmed.slice(4), citations, turnId, lineKey)}
                    </h4>
                  );
                }
                if (trimmed.startsWith('## ')) {
                  return (
                    <h3 key={lineKey} className="text-sm font-bold text-[var(--text-primary)] pt-1">
                      {renderInlineProse(trimmed.slice(3), citations, turnId, lineKey)}
                    </h3>
                  );
                }
                if (trimmed.startsWith('# ')) {
                  return (
                    <h2 key={lineKey} className="text-base font-bold text-[var(--text-primary)] pt-1">
                      {renderInlineProse(trimmed.slice(2), citations, turnId, lineKey)}
                    </h2>
                  );
                }
                if (trimmed.startsWith('> ')) {
                  return (
                    <blockquote
                      key={lineKey}
                      className="border-l-2 border-emerald-500/50 pl-3 py-0.5 text-[var(--text-secondary)] italic"
                    >
                      {renderInlineProse(trimmed.slice(2), citations, turnId, lineKey)}
                    </blockquote>
                  );
                }
                if (/^[-*]\s+/.test(trimmed)) {
                  return (
                    <div key={lineKey} className="flex items-start gap-2 pl-1">
                      <span className="text-emerald-500 font-bold select-none mt-0.5" aria-hidden="true">
                        &bull;
                      </span>
                      <div className="min-w-0 flex-1">
                        {renderInlineProse(trimmed.replace(/^[-*]\s+/, ''), citations, turnId, lineKey)}
                      </div>
                    </div>
                  );
                }
                const orderedMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
                if (orderedMatch) {
                  return (
                    <div key={lineKey} className="flex items-start gap-2 pl-1">
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold select-none shrink-0">
                        {orderedMatch[1]}.
                      </span>
                      <div className="min-w-0 flex-1">
                        {renderInlineProse(orderedMatch[2], citations, turnId, lineKey)}
                      </div>
                    </div>
                  );
                }
                return (
                  <p key={lineKey}>
                    {renderInlineProse(line, citations, turnId, lineKey)}
                  </p>
                );
              })}
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  if (!isOpen) return null;

  const latestTurn = turns.length > 0 ? turns[turns.length - 1] : null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="AI Study Assistant"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 right-0 flex max-w-full pl-4 sm:pl-10">
        <aside
          ref={drawerRef}
          className="w-screen max-w-md bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col justify-between transition-transform duration-200 overflow-x-hidden"
        >
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shrink-0 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-1.5 flex-wrap">
                  <span>AI Study Assistant</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                    Grounded Q&amp;A
                  </span>
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  Syllabus text, notes &amp; PYQ rubrics
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Study Assistant"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer shrink-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scope to Active Topic Controls & Context Pill */}
          <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <Target className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                {isScopeEnabled && candidateNodeId ? (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-medium truncate max-w-full"
                    title={candidateNodeBreadcrumb || candidateNodeTitle || ''}
                  >
                    <span className="text-[11px] truncate">
                      Scoped to: <strong className="font-semibold">{candidateNodeBreadcrumb || candidateNodeTitle}</strong>
                    </span>
                  </span>
                ) : (
                  <span className="font-medium text-[var(--text-secondary)] truncate">
                    All Enrolled Courses
                  </span>
                )}
              </div>

              {candidateNodeId && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isScopeEnabled}
                    aria-label="Scope to Active Topic"
                    onClick={() => setIsScopeEnabled((prev) => !prev)}
                    className={`min-h-[44px] sm:min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      isScopeEnabled
                        ? 'bg-emerald-600 text-white dark:text-gray-950 border-emerald-600'
                        : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Scope to Active Topic
                  </button>

                  {isScopeEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsScopeEnabled(false);
                        setCandidateNodeId(null);
                        setCandidateNodeTitle(null);
                        setCandidateNodeBreadcrumb(null);
                      }}
                      className="min-h-[44px] sm:min-h-[30px] px-1.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline cursor-pointer shrink-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      Clear Scope
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Main Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 custom-scrollbar">
            {error && (
              <div
                role="alert"
                className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-600 dark:text-red-400 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-2">
                  <p>{error}</p>
                  {question.trim() && (
                    <button
                      type="button"
                      onClick={() => handleSubmit()}
                      className="min-h-[44px] sm:min-h-[28px] px-2.5 py-1 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 font-medium cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            )}

            {turns.length === 0 && !isLoading && (
              <div className="py-6 text-center space-y-4">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center border border-emerald-500/20">
                  <Bot className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                    Ask any study question
                  </h4>
                  <p className="text-xs text-[var(--text-muted)] max-w-xs mx-auto">
                    Retrieves grounded evidence across your enrolled syllabus, personal notes, and practice questions with inline deep-link citations.
                  </p>
                </div>

                <div className="pt-2 text-left space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Suggested Questions
                  </span>
                  <div className="space-y-1.5">
                    {[
                      'What are the core concepts and topics covered?',
                      'Explain the key requirements and prerequisites.',
                      'What practical skills or lab work are specified?',
                    ].map((sug, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setQuestion(sug);
                          handleSubmit(sug);
                        }}
                        className="w-full min-h-[44px] text-left text-xs p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] hover:border-emerald-500/40 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all cursor-pointer flex items-center justify-between gap-2 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        <span className="truncate">{sug}</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Conversation History */}
            {turns.map((turn, tIdx) => {
              const isLatest = tIdx === turns.length - 1;
              const { answer } = turn;
              const mode = answer.generation_mode ?? 'llm';
              const followups = answer.suggested_followups ?? [];

              return (
                <div key={turn.id} className="space-y-3" data-testid={`assistant-turn-${tIdx}`}>
                  {/* Student Question Bubble */}
                  <div className="flex justify-end">
                    <div className="max-w-[85%] px-3.5 py-2.5 rounded-2xl rounded-tr-xs bg-emerald-600/15 border border-emerald-500/30 text-xs sm:text-sm text-[var(--text-primary)] break-words">
                      {turn.question}
                    </div>
                  </div>

                  {/* Answer Status + Generation Mode Badges */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {answer.answer_state === 'supported' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Supported by Syllabus</span>
                      </span>
                    )}
                    {answer.answer_state === 'partial' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>Partial Evidence</span>
                      </span>
                    )}
                    {answer.answer_state === 'insufficient_evidence' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-gray-500/10 text-[var(--text-muted)] border border-gray-500/30">
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>Insufficient Evidence — Abstained</span>
                      </span>
                    )}

                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                        mode === 'deterministic_fallback'
                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20'
                          : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20'
                      }`}
                    >
                      {mode === 'deterministic_fallback' ? (
                        <>
                          <WifiOff className="w-2.5 h-2.5" />
                          <span>Offline Fallback</span>
                        </>
                      ) : (
                        <>
                          <Cpu className="w-2.5 h-2.5" />
                          <span>AI Grounded</span>
                        </>
                      )}
                    </span>
                  </div>

                  {/* Grounded Answer Markdown with Inline Citation Chips */}
                  <div className="p-4 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
                    {renderSafeMarkdown(answer.answer_markdown, answer.citations || [], turn.id)}
                  </div>

                  {/* Verified Expandable Source Cards */}
                  {answer.citations && answer.citations.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Verified Sources ({answer.citations.length})
                      </span>

                      <div className="space-y-2">
                        {answer.citations.map((cite, idx) => {
                          const num = idx + 1;
                          const citeKey = `${turn.id}-${num}`;
                          const isHovered = hoveredCitationKey === citeKey;
                          const srcType = resolveCitationSourceType(cite);
                          const badge = SOURCE_BADGE_CONFIG[srcType];
                          const BadgeIcon = badge.Icon;
                          const excerpt = resolveCitationExcerpt(cite);
                          const isLong = excerpt.length > 160;
                          const isExpanded = Boolean(expandedCitations[citeKey]);
                          const displayExcerpt =
                            isLong && !isExpanded ? `${excerpt.slice(0, 157).trimEnd()}…` : excerpt;
                          const targetNodeId = resolveCitationNodeId(cite);
                          const nodeTitle = resolveCitationTitle(cite);
                          const breadcrumb = resolveCitationBreadcrumb(cite);

                          return (
                            <div
                              key={citeKey}
                              data-testid={`citation-card-${turn.id}-${num}`}
                              className={`p-3 rounded-xl border space-y-2 text-xs transition-all ${
                                isHovered
                                  ? 'ring-2 ring-emerald-500/70 bg-emerald-500/5 border-emerald-500/50'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-bold">
                                      [{num}]
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badge.className}`}
                                    >
                                      <BadgeIcon className="w-2.5 h-2.5" />
                                      <span>{badge.label}</span>
                                    </span>
                                    {cite.tier && (
                                      <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                        Tier {cite.tier}
                                      </span>
                                    )}
                                  </div>
                                  <p
                                    className="text-[11px] text-[var(--text-muted)] truncate"
                                    title={breadcrumb}
                                  >
                                    {breadcrumb}
                                  </p>
                                  <h5 className="text-xs font-semibold text-[var(--text-primary)] break-words">
                                    {nodeTitle}
                                  </h5>
                                </div>

                                {(onNavigateToNode || onNavigateToLeaf) && targetNodeId && (
                                  <button
                                    type="button"
                                    onClick={() => handleJumpToCitation(cite)}
                                    aria-label={`Jump to Topic: ${nodeTitle}`}
                                    className="min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20 text-[11px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-500"
                                  >
                                    <span>Jump to Topic</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                )}
                              </div>

                              <blockquote className="border-l-2 border-emerald-500/40 pl-2.5 italic text-[var(--text-secondary)] text-[11px] leading-relaxed break-words">
                                "{displayExcerpt}"
                              </blockquote>

                              {isLong && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedCitations((prev) => ({
                                      ...prev,
                                      [citeKey]: !prev[citeKey],
                                    }))
                                  }
                                  className="min-h-[44px] sm:min-h-[26px] inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                                >
                                  {isExpanded ? (
                                    <>
                                      <span>Show less</span>
                                      <ChevronUp className="w-3 h-3" />
                                    </>
                                  ) : (
                                    <>
                                      <span>Show full excerpt</span>
                                      <ChevronDown className="w-3 h-3" />
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Suggested Follow-Ups below the latest assistant response */}
                  {isLatest && followups.length > 0 && !isLoading && (
                    <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Suggested Follow-Ups
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {followups.map((fup, fIdx) => (
                          <button
                            key={fIdx}
                            type="button"
                            onClick={() => handleSubmit(fup)}
                            className="min-h-[44px] text-left text-xs px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] hover:border-emerald-500/40 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer inline-flex items-center gap-1.5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                          >
                            <span>{fup}</span>
                            <ArrowRight className="w-3 h-3 shrink-0 text-emerald-500" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {isLoading && (
              <div className="py-8 flex flex-col items-center justify-center space-y-3 text-center">
                <Loader2 className="w-7 h-7 text-emerald-500 animate-spin" />
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Searching Grounded Evidence...
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Querying syllabus text, personal notes &amp; practice questions
                  </p>
                </div>
              </div>
            )}

            {latestTurn && !isLoading && (
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setTurns([]);
                    setError(null);
                  }}
                  className="min-h-[44px] sm:min-h-[28px] px-2 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline cursor-pointer"
                >
                  Clear conversation
                </button>
              </div>
            )}
          </div>

          {/* Footer Input Form */}
          <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shrink-0 space-y-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmit();
              }}
              className="relative flex items-center"
            >
              <textarea
                ref={inputRef}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder={
                  isScopeEnabled && candidateNodeTitle
                    ? `Ask about ${candidateNodeTitle}...`
                    : 'Ask about any course concept or topic...'
                }
                rows={2}
                disabled={isLoading}
                aria-label="Study question input"
                className="w-full text-xs sm:text-sm p-3 pr-14 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50 resize-none"
              />
              <button
                type="submit"
                disabled={isLoading || !question.trim()}
                aria-label="Send question"
                className="absolute right-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:hover:bg-emerald-600 text-white dark:text-gray-950 transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
            <p className="text-[10px] text-[var(--text-muted)] text-center">
              Press Enter to ask &bull; Grounded in enrolled syllabus, notes &amp; practice questions
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
