import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Flame,
  Globe,
  GraduationCap,
  Layers,
  Lock,
  RefreshCw,
  Shield,
  Sparkles,
} from 'lucide-react';
import type {
  SharedAcademicYear,
  SharedModule,
  SharedResourceItem,
  SharedSemester,
  SharedSubject,
  SharedSubtopic,
  SharedSyllabusSnapshot,
} from '../types/syllabus';
import { fetchSharedSyllabus } from '../lib/api';

interface SharedSyllabusViewProps {
  token: string;
  onOpenFullApp?: () => void;
}

export const SharedSyllabusView: React.FC<SharedSyllabusViewProps> = ({
  token,
  onOpenFullApp,
}) => {
  const [snapshot, setSnapshot] = useState<SharedSyllabusSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [is404, setIs404] = useState<boolean>(false);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set());

  const loadSnapshot = useCallback(async () => {
    setIsLoading(true);
    setIs404(false);
    setNetworkError(null);

    try {
      const data = await fetchSharedSyllabus(token);
      setSnapshot(data);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 404) {
        setIs404(true);
      } else {
        const msg = err instanceof Error ? err.message : 'Network error loading shared syllabus';
        setNetworkError(msg);
      }
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const handleOpenFullApp = () => {
    if (onOpenFullApp) {
      onOpenFullApp();
    } else {
      // Remove ?share query param and reload / navigate to root
      const url = new URL(window.location.href);
      url.searchParams.delete('share');
      window.location.href = url.pathname || '/';
    }
  };

  const toggleNode = (nodeId: string) => {
    setCollapsedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  const expandAll = () => {
    setCollapsedNodes(new Set());
  };

  const collapseAll = () => {
    if (!snapshot) return;
    const allParentIds: string[] = [];
    for (const yr of snapshot.years) {
      allParentIds.push(yr.id);
      for (const sem of yr.semesters) {
        allParentIds.push(sem.id);
        for (const subj of sem.subjects) {
          allParentIds.push(subj.id);
          for (const mod of subj.modules) {
            allParentIds.push(mod.id);
          }
        }
      }
    }
    setCollapsedNodes(new Set(allParentIds));
  };

  // Group resources by nodeId for fast lookup if resources are provided
  const resourcesByNode = useMemo(() => {
    const map = new Map<string, SharedResourceItem[]>();
    if (snapshot?.resources) {
      for (const res of snapshot.resources) {
        const list = map.get(res.node_id) || [];
        list.push(res);
        map.set(res.node_id, list);
      }
    }
    return map;
  }, [snapshot?.resources]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex flex-col items-center justify-center p-4">
        <div className="p-8 bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700 flex flex-col items-center gap-4 text-center max-w-sm w-full">
          <RefreshCw className="w-8 h-8 animate-spin text-indigo-600 dark:text-indigo-400" />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">
              Loading Shared Progress
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Verifying share token and assembling syllabus hierarchy...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (is404) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex flex-col items-center justify-center p-4">
        <div className="p-8 bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700 flex flex-col items-center gap-4 text-center max-w-md w-full">
          <div className="w-12 h-12 rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">
              This shared progress link is no longer available.
            </h2>
            <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
              The syllabus owner may have revoked public sharing or generated a replacement link.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenFullApp}
            className="w-full mt-2 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
          >
            <GraduationCap className="w-4 h-4" />
            <span>Open Full App</span>
          </button>
        </div>
      </div>
    );
  }

  if (networkError || !snapshot) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex flex-col items-center justify-center p-4">
        <div className="p-8 bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700 flex flex-col items-center gap-4 text-center max-w-md w-full">
          <div className="w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">
              Unable to load shared syllabus
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {networkError || 'A network error occurred. Please check your connection.'}
            </p>
          </div>
          <div className="flex items-center gap-3 w-full mt-2">
            <button
              type="button"
              onClick={loadSnapshot}
              className="flex-1 py-2 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={handleOpenFullApp}
              className="flex-1 py-2 px-4 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 font-semibold rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <span>Open Full App</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { title, analytics, years, resources } = snapshot;
  const overallPct = Math.round((analytics.overall_percentage || 0) * 10) / 10;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 flex flex-col transition-colors">
      {/* Top Read-Only Banner */}
      <header className="sticky top-0 z-40 bg-white/90 dark:bg-gray-800/90 backdrop-blur-md border-b border-gray-200 dark:border-gray-700 px-4 py-3 sm:px-6">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700">
                  <Shield className="w-3 h-3" /> Read-Only Shared Progress Snapshot
                </span>
              </div>
              <h1 className="text-sm sm:text-base font-bold truncate text-gray-900 dark:text-gray-100 mt-0.5">
                {title}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenFullApp}
            className="px-3.5 py-2 min-h-[44px] bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shrink-0 shadow-xs transition-colors cursor-pointer"
          >
            <GraduationCap className="w-4 h-4" />
            <span className="hidden sm:inline">Open Full App</span>
            <span className="sm:hidden">App</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-6xl mx-auto w-full p-4 sm:p-6 space-y-6 flex-1">
        {/* Progress Analytics Summary Cards */}
        <section
          aria-label="Progress analytics summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          {/* Overall Mastery Percentage Card */}
          <div className="col-span-2 sm:col-span-1 p-4 bg-white dark:bg-gray-800 rounded-2xl shadow-xs border border-gray-200 dark:border-gray-700 flex flex-col justify-between">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>Overall Mastery</span>
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-extrabold text-indigo-600 dark:text-indigo-400">
                {overallPct}%
              </div>
              <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2 mt-2 overflow-hidden">
                <div
                  className="bg-indigo-600 dark:bg-indigo-500 h-2 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, overallPct))}%` }}
                />
              </div>
            </div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400">
              Enrolled curriculum mastery
            </div>
          </div>

          {/* Subtopics Completed Card */}
          <div className="p-4 bg-white dark:bg-gray-800 rounded-2xl shadow-xs border border-gray-200 dark:border-gray-700 flex flex-col justify-between">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>Completed Leaves</span>
              <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-gray-100">
                {analytics.completed_leaves}{' '}
                <span className="text-sm font-normal text-gray-400">/ {analytics.total_leaves}</span>
              </div>
            </div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400">
              Tier-5 concepts completed
            </div>
          </div>

          {/* Study Focus Minutes Card */}
          <div className="p-4 bg-white dark:bg-gray-800 rounded-2xl shadow-xs border border-gray-200 dark:border-gray-700 flex flex-col justify-between">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>Focus Time</span>
              <Clock className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            </div>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-gray-100">
                {analytics.total_focus_minutes >= 60 ? (
                  <>
                    {Math.floor(analytics.total_focus_minutes / 60)}h{' '}
                    <span className="text-lg font-normal text-gray-400">
                      {analytics.total_focus_minutes % 60}m
                    </span>
                  </>
                ) : (
                  <>{analytics.total_focus_minutes}m</>
                )}
              </div>
            </div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400">
              Verified active focus sessions
            </div>
          </div>

          {/* Study Streak Card */}
          <div className="p-4 bg-white dark:bg-gray-800 rounded-2xl shadow-xs border border-gray-200 dark:border-gray-700 flex flex-col justify-between">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>Current Streak</span>
              <Flame className="w-4 h-4 text-amber-500" />
            </div>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-extrabold text-amber-500">
                {analytics.current_streak_days}{' '}
                <span className="text-sm font-normal text-gray-400">days</span>
              </div>
            </div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400">
              Consecutive study days
            </div>
          </div>
        </section>

        {/* Tree Control Bar */}
        <div className="flex items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-gray-500 dark:text-gray-400" />
            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
              Curriculum Hierarchy
            </h2>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={expandAll}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 transition-colors cursor-pointer"
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 transition-colors cursor-pointer"
            >
              Collapse All
            </button>
          </div>
        </div>

        {/* Expandable Canonical Curriculum Tree */}
        <section aria-label="Curriculum tree" className="space-y-4">
          {years.map((year: SharedAcademicYear) => {
            const isYearCollapsed = collapsedNodes.has(year.id);
            return (
              <div
                key={year.id}
                className="bg-white dark:bg-gray-800 rounded-2xl shadow-xs border border-gray-200 dark:border-gray-700 overflow-hidden"
              >
                {/* Tier 1: Academic Year Header */}
                <button
                  type="button"
                  onClick={() => toggleNode(year.id)}
                  className="w-full text-left px-4 py-3 bg-gray-50/80 dark:bg-gray-750 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between gap-2 hover:bg-gray-100/80 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                  aria-expanded={!isYearCollapsed}
                >
                  <div className="flex items-center gap-2 font-bold text-sm text-gray-900 dark:text-gray-100">
                    {isYearCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                    )}
                    <span>{year.title}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      {Math.round(year.progress_percent)}%
                    </span>
                    <span className="text-[11px] text-gray-500 dark:text-gray-400 hidden sm:inline">
                      ({year.completed_leaves}/{year.total_leaves})
                    </span>
                  </div>
                </button>

                {!isYearCollapsed && (
                  <div className="p-3 sm:p-4 space-y-4">
                    {year.semesters.map((sem: SharedSemester) => {
                      const isSemCollapsed = collapsedNodes.has(sem.id);
                      return (
                        <div
                          key={sem.id}
                          className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden"
                        >
                          {/* Tier 2: Semester Header */}
                          <button
                            type="button"
                            onClick={() => toggleNode(sem.id)}
                            className="w-full text-left px-3.5 py-2.5 bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between gap-2 hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors cursor-pointer"
                            aria-expanded={!isSemCollapsed}
                          >
                            <div className="flex items-center gap-2 font-semibold text-xs text-gray-800 dark:text-gray-200">
                              {isSemCollapsed ? (
                                <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                              )}
                              <span>{sem.title}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                                {Math.round(sem.progress_percent)}%
                              </span>
                              <span className="text-[10px] text-gray-500 dark:text-gray-400 hidden sm:inline">
                                ({sem.completed_leaves}/{sem.total_leaves})
                              </span>
                            </div>
                          </button>

                          {!isSemCollapsed && (
                            <div className="p-3 space-y-3 bg-white dark:bg-gray-800">
                              {sem.subjects.map((subj: SharedSubject) => {
                                const isSubjCollapsed = collapsedNodes.has(subj.id);
                                return (
                                  <div
                                    key={subj.id}
                                    className="rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden"
                                  >
                                    {/* Tier 3: Subject Header */}
                                    <button
                                      type="button"
                                      onClick={() => toggleNode(subj.id)}
                                      className="w-full text-left px-3 py-2 bg-gray-50/60 dark:bg-gray-750/50 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between gap-2 hover:bg-gray-100/60 dark:hover:bg-gray-700/50 transition-colors cursor-pointer"
                                      aria-expanded={!isSubjCollapsed}
                                    >
                                      <div className="flex items-center gap-2 text-xs font-medium text-gray-900 dark:text-gray-100">
                                        {isSubjCollapsed ? (
                                          <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                        ) : (
                                          <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                        )}
                                        <span className="truncate">
                                          {subj.code ? `${subj.code}: ` : ''}
                                          {subj.title}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                          {Math.round(subj.progress_percent)}%
                                        </span>
                                        <span className="text-[10px] text-gray-400">
                                          ({subj.completed_leaves}/{subj.total_leaves})
                                        </span>
                                      </div>
                                    </button>

                                    {!isSubjCollapsed && (
                                      <div className="p-2 sm:p-3 space-y-2.5">
                                        {subj.modules.map((mod: SharedModule) => {
                                          const isModCollapsed = collapsedNodes.has(mod.id);
                                          const modResources = resourcesByNode.get(mod.id) || [];
                                          return (
                                            <div
                                              key={mod.id}
                                              className="rounded-md border border-gray-150 dark:border-gray-700/80 bg-gray-50/30 dark:bg-gray-850/40 p-2 sm:p-2.5 space-y-2"
                                            >
                                              {/* Tier 4: Module Header */}
                                              <button
                                                type="button"
                                                onClick={() => toggleNode(mod.id)}
                                                className="w-full text-left flex items-center justify-between gap-2 cursor-pointer"
                                                aria-expanded={!isModCollapsed}
                                              >
                                                <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-800 dark:text-gray-200">
                                                  {isModCollapsed ? (
                                                    <ChevronRight className="w-3 h-3 text-gray-400 shrink-0" />
                                                  ) : (
                                                    <ChevronDown className="w-3 h-3 text-gray-400 shrink-0" />
                                                  )}
                                                  <span>
                                                    {mod.module_number ? `Unit ${mod.module_number}: ` : ''}
                                                    {mod.title}
                                                  </span>
                                                </div>
                                                <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 shrink-0">
                                                  {mod.completed_leaves}/{mod.total_leaves}
                                                </span>
                                              </button>

                                              {/* Module Resources if shared */}
                                              {modResources.length > 0 && !isModCollapsed && (
                                                <div className="pl-4 pt-1 flex flex-wrap gap-1.5">
                                                  {modResources.map((res: SharedResourceItem) => (
                                                    <a
                                                      key={res.id || res.url}
                                                      href={res.url}
                                                      target="_blank"
                                                      rel="noopener noreferrer"
                                                      className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:underline"
                                                    >
                                                      <Globe className="w-2.5 h-2.5" />
                                                      <span className="truncate max-w-[150px]">{res.title}</span>
                                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                                    </a>
                                                  ))}
                                                </div>
                                              )}

                                              {/* Tier 5: Subtopic Leaves (Strictly Read-Only) */}
                                              {!isModCollapsed && (
                                                <div className="pl-2 sm:pl-3 space-y-1.5 pt-1">
                                                  {mod.topics.map((leaf: SharedSubtopic) => {
                                                    const leafResources = resourcesByNode.get(leaf.id) || [];
                                                    return (
                                                      <div
                                                        key={leaf.id}
                                                        className={`flex flex-col gap-1 p-2 rounded-lg text-xs transition-colors ${
                                                          leaf.completed
                                                            ? 'bg-emerald-50/60 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
                                                            : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-100 dark:border-gray-700'
                                                        }`}
                                                      >
                                                        <div className="flex items-start gap-2">
                                                          {/* Strictly Read-Only Completion Indicator */}
                                                          {leaf.completed ? (
                                                            <CheckCircle
                                                              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                                                              aria-label="Completed"
                                                            />
                                                          ) : (
                                                            <div
                                                              className="w-4 h-4 rounded-full border-2 border-gray-300 dark:border-gray-600 shrink-0 mt-0.5"
                                                              aria-label="Pending"
                                                            />
                                                          )}
                                                          <span
                                                            className={`leading-snug ${
                                                              leaf.completed
                                                                ? 'line-through text-emerald-800/80 dark:text-emerald-300/80'
                                                                : ''
                                                            }`}
                                                          >
                                                            {leaf.title}
                                                          </span>
                                                        </div>

                                                        {/* Subtopic Resources if present */}
                                                        {leafResources.length > 0 && (
                                                          <div className="pl-6 flex flex-wrap gap-1.5 pt-0.5">
                                                            {leafResources.map((res: SharedResourceItem) => (
                                                              <a
                                                                key={res.id || res.url}
                                                                href={res.url}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:underline"
                                                              >
                                                                <Globe className="w-2.5 h-2.5" />
                                                                <span className="truncate max-w-[140px]">{res.title}</span>
                                                                <ExternalLink className="w-2 h-2 shrink-0" />
                                                              </a>
                                                            ))}
                                                          </div>
                                                        )}
                                                      </div>
                                                    );
                                                  })}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {/* Curated Resources Section (if available) */}
        {resources && resources.length > 0 && (
          <section aria-label="Curated learning resources" className="pt-4">
            <div className="p-4 bg-white dark:bg-gray-800 rounded-2xl shadow-xs border border-gray-200 dark:border-gray-700 space-y-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-xs font-bold text-gray-900 dark:text-gray-100">
                  Shared Curated Resources ({resources.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {resources.map((res: SharedResourceItem) => (
                  <a
                    key={res.id || res.url}
                    href={res.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-600 hover:bg-indigo-50/30 dark:hover:bg-indigo-950/20 flex items-center justify-between gap-2 group transition-colors text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-gray-900 dark:text-gray-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                        {res.title}
                      </div>
                      <div className="text-[10px] text-gray-400 truncate mt-0.5">{res.url}</div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-gray-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-850 py-4 px-4 text-center text-xs text-gray-500 dark:text-gray-400">
        <p>
          Hierarchical Syllabus Checklist &amp; Progress Tracker &bull; Read-Only Shared Progress View
        </p>
      </footer>
    </div>
  );
};
