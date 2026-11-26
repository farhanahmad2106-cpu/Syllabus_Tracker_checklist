import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  RotateCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { ShareLinkStatusResponse } from '../types/syllabus';
import {
  generateShareLink,
  getShareLinkStatus,
  revokeShareLink,
} from '../lib/api';

interface ShareProgressModalProps {
  syllabusId: string;
  syllabusTitle: string;
  isOpen: boolean;
  onClose: () => void;
}

export const ShareProgressModal: React.FC<ShareProgressModalProps> = ({
  syllabusId,
  syllabusTitle,
  isOpen,
  onClose,
}) => {
  const [status, setStatus] = useState<ShareLinkStatusResponse | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [includeResources, setIncludeResources] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [confirmRotate, setConfirmRotate] = useState<boolean>(false);
  const [confirmRevoke, setConfirmRevoke] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmRotate(false);
      setConfirmRevoke(false);
      setError(null);
      setCopied(false);
      return;
    }

    let isMounted = true;
    setIsLoading(true);
    setError(null);

    getShareLinkStatus(syllabusId)
      .then((res) => {
        if (!isMounted) return;
        setStatus(res);
        if (res.share_enabled) {
          setIncludeResources(res.include_resources);
        }
      })
      .catch((err: unknown) => {
        if (!isMounted) return;
        setError(err instanceof Error ? err.message : 'Failed to fetch share link status');
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, syllabusId]);

  if (!isOpen) return null;

  const handleGenerateOrRotate = async () => {
    setIsSubmitting(true);
    setError(null);
    setCopied(false);
    try {
      const res = await generateShareLink(syllabusId, includeResources);
      setActiveUrl(res.share_url);
      setStatus({
        share_enabled: true,
        include_resources: res.include_resources,
        created_at: res.created_at,
      });
      setConfirmRotate(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to generate share link');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    setIsSubmitting(true);
    setError(null);
    try {
      await revokeShareLink(syllabusId);
      setActiveUrl(null);
      setStatus({
        share_enabled: false,
        include_resources: false,
        created_at: null,
      });
      setConfirmRevoke(false);
      setCopied(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to revoke share link');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!activeUrl) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(activeUrl);
      } else {
        const input = document.getElementById('share-link-input') as HTMLInputElement | null;
        if (input) {
          input.select();
          document.execCommand('copy');
        }
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      const input = document.getElementById('share-link-input') as HTMLInputElement | null;
      if (input) {
        input.select();
      }
      setError('Unable to copy automatically. Please copy the URL manually.');
    }
  };

  const handleNativeShare = async () => {
    if (!activeUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Syllabus Progress: ${syllabusTitle || 'My Curriculum'}`,
          text: `View my read-only syllabus progress for ${syllabusTitle || 'this course'}.`,
          url: activeUrl,
        });
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          handleCopyUrl();
        }
      }
    } else {
      handleCopyUrl();
    }
  };

  const isLinkActive = Boolean(status?.share_enabled);

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-progress-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-gray-800 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 overflow-hidden flex flex-col text-gray-800 dark:text-gray-100 transition-colors">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between bg-gray-50 dark:bg-gray-800/80">
          <h3
            id="share-progress-title"
            className="text-base font-bold flex items-center gap-2 text-gray-900 dark:text-gray-100"
          >
            <Share2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" /> Share Read-Only Progress Link
          </h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 p-1 rounded-md transition-colors cursor-pointer"
            aria-label="Close share progress modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 text-xs">
          {/* Privacy Guarantee Explanation */}
          <div className="p-3.5 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 space-y-1.5 leading-relaxed">
            <div className="font-semibold flex items-center gap-1.5 text-xs text-indigo-950 dark:text-indigo-100">
              <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" /> Privacy &amp; Read-Only Isolation
            </div>
            <p className="text-[11px]">
              Anyone with this link can view your syllabus progress and mastery metrics.
              <strong> Private topic notes are never shared.</strong> Curated resource links are included only when you explicitly enable them.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
              {error}
            </div>
          )}

          {isLoading ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-gray-500 dark:text-gray-400">
              <RefreshCw className="w-5 h-5 animate-spin text-indigo-600 dark:text-indigo-400" />
              <span>Checking share link status...</span>
            </div>
          ) : (
            <>
              {/* Resource Sharing Toggle */}
              <div className="p-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-750 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeResources}
                    onChange={(e) => setIncludeResources(e.target.checked)}
                    className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 dark:bg-gray-700 dark:border-gray-600"
                    id="toggle-include-resources"
                  />
                  <div>
                    <div className="font-semibold text-gray-900 dark:text-gray-100 text-xs">
                      Include Curated Resource Links
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      Share verified learning bookmarks attached to enrolled subjects and modules. Private notes remain completely excluded.
                    </div>
                  </div>
                </label>
              </div>

              {/* Active URL or Status */}
              {activeUrl ? (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="share-link-input" className="block font-semibold text-gray-800 dark:text-gray-200 mb-1">
                      Shareable URL
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="share-link-input"
                        type="text"
                        readOnly
                        value={activeUrl}
                        className="w-full px-3 py-2 text-xs font-mono bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-lg text-gray-800 dark:text-gray-200 select-all focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleCopyUrl}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                          copied
                            ? 'bg-emerald-600 text-white'
                            : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                        }`}
                        title="Copy shareable URL"
                      >
                        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied ? 'Copied!' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleNativeShare}
                      className="px-3 py-1.5 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg text-xs font-medium text-gray-700 dark:text-gray-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" /> Share via Sheet...
                    </button>
                    <a
                      href={activeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
                    >
                      Open preview <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              ) : isLinkActive ? (
                /* Link is active in DB, but plaintext token cannot be retrieved */
                <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="font-semibold flex items-center gap-1.5 text-xs text-amber-950 dark:text-amber-100">
                    <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" /> Active Share Link Exists
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    A share link is currently active for this syllabus. Because share tokens are cryptographically hashed and never stored in plaintext, the original URL cannot be recovered.
                  </p>
                  <p className="text-[11px] leading-relaxed font-medium">
                    Click <strong>Rotate Link</strong> to generate a replacement URL, or <strong>Revoke Link</strong> to disable access.
                  </p>
                </div>
              ) : (
                /* No link exists yet */
                <div className="py-2 text-center text-gray-500 dark:text-gray-400 text-xs">
                  No public share link has been created for this syllabus yet.
                </div>
              )}

              {/* Warning Panels for Rotate / Revoke */}
              {confirmRotate ? (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2">
                  <div className="text-rose-900 dark:text-rose-200 font-semibold text-xs flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" /> Rotate Share Link?
                  </div>
                  <p className="text-rose-800 dark:text-rose-300 text-[11px]">
                    Generating a new link will <strong>immediately invalidate</strong> any previously shared links. Study partners using the old URL will no longer be able to view your progress.
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleGenerateOrRotate}
                      disabled={isSubmitting}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {isSubmitting ? 'Rotating...' : 'Yes, Rotate Token'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRotate(false)}
                      className="px-2.5 py-1.5 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : confirmRevoke ? (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2">
                  <div className="text-rose-900 dark:text-rose-200 font-semibold text-xs flex items-center gap-1.5">
                    <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" /> Revoke Share Link?
                  </div>
                  <p className="text-rose-800 dark:text-rose-300 text-[11px]">
                    This will immediately disable public access. Anyone opening the shared link will receive a 404 Not Found error. Your syllabus and completion data remain safe.
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleRevoke}
                      disabled={isSubmitting}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {isSubmitting ? 'Revoking...' : 'Yes, Revoke Public Access'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRevoke(false)}
                      className="px-2.5 py-1.5 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Action Buttons */}
              <div className="pt-2 border-t border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2">
                {!isLinkActive && !activeUrl ? (
                  <button
                    type="button"
                    onClick={handleGenerateOrRotate}
                    disabled={isSubmitting}
                    className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>{isSubmitting ? 'Generating Link...' : 'Generate Share Link'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmRevoke(false);
                        setConfirmRotate(true);
                      }}
                      disabled={isSubmitting}
                      className="px-3 py-1.5 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> Rotate Link
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setConfirmRotate(false);
                        setConfirmRevoke(true);
                      }}
                      disabled={isSubmitting}
                      className="px-3 py-1.5 border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-700 dark:text-rose-300 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" /> Revoke Link
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-gray-50 dark:bg-gray-800/80 border-t border-gray-100 dark:border-gray-700 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg text-xs font-medium transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
