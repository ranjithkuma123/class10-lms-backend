import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  DownloadCloud,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  XCircle,
  Clock,
  ShieldCheck,
  Film,
} from 'lucide-react';
import { AdminLayout } from '../components/AdminLayout.jsx';
import { adminApi } from '../services/adminApi.js';

const IMPORT_STAGES = [
  'Validating URL',
  'Extracting video metadata',
  'Downloading video',
  'Combining audio and video',
  'Validating MP4',
  'Saving to private storage',
  'Registering lesson asset',
  'Completed',
];

const ACTIVE_STATUSES = new Set([
  'pending',
  'queued',
  'extracting',
  'downloading',
  'validating',
  'importing',
]);

const ALLOWED_DOMAINS = ['facebook.com', 'fb.watch', 'fb.com'];

export function validateImportUrlInput(rawUrl, sourceType = 'facebook') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Please paste an authorized video URL.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid URL format. Include https:// prefix.' };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { valid: false, error: 'Only HTTP or HTTPS URLs are permitted.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (sourceType === 'facebook') {
    const ok = ALLOWED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
    if (!ok) {
      return {
        valid: false,
        error: `Please enter a valid Facebook video URL (${ALLOWED_DOMAINS.join(', ')}).`,
      };
    }
  }
  return { valid: true, error: '' };
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '—';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function StatusBadge({ status }) {
  const styles = {
    ready: 'bg-emerald-100 text-emerald-800',
    failed: 'bg-red-100 text-red-700',
    cancelled: 'bg-slate-200 text-slate-700',
  };
  const cls = styles[status] || 'bg-blue-100 text-[#155EEF]';
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${cls}`}>
      {status === 'ready' ? 'Ready' : status}
    </span>
  );
}

export function VideoImportPage() {
  const [subjects, setSubjects] = useState([]);
  const [chapters, setChapters] = useState([]);
  const [lessons, setLessons] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [capabilities, setCapabilities] = useState({ videoIngestionEnabled: true, offlineDownloadsEnabled: true });
  const [lessonAssets, setLessonAssets] = useState([]);

  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [sourceType, setSourceType] = useState('facebook');
  const [qualityLabel, setQualityLabel] = useState('best');
  const [sourceUrl, setSourceUrl] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);

  const [activeJob, setActiveJob] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const pollTimerRef = useRef(null);

  const loadSyllabus = async () => {
    const [sRes, cRes, lRes, jRes] = await Promise.all([
      adminApi.listSubjects(),
      adminApi.listChapters(),
      adminApi.listLessons(),
      adminApi.listVideoImports({ limit: 25 }),
    ]);
    const subjList = sRes.items || [];
    const chapList = cRes.items || [];
    const lessList = lRes.items || [];

    setSubjects(subjList);
    setChapters(chapList);
    setLessons(lessList);
    setJobs(jRes.items || []);
    if (jRes?.capabilities) {
      setCapabilities(jRes.capabilities);
    }

    if (!subjectId && subjList[0]?.id) {
      setSubjectId(subjList[0].id);
    }
  };

  useEffect(() => {
    loadSyllabus().catch((err) => setErrorMsg(err.message || 'Failed to load syllabus data.'));
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  const filteredChapters = useMemo(
    () => chapters.filter((c) => !subjectId || c.subject_id === subjectId),
    [chapters, subjectId]
  );

  useEffect(() => {
    if (filteredChapters.length === 0) {
      setChapterId('');
      return;
    }
    if (!filteredChapters.some((c) => c.id === chapterId)) {
      setChapterId(filteredChapters[0].id);
    }
  }, [filteredChapters, chapterId]);

  const filteredLessons = useMemo(
    () =>
      lessons.filter(
        (l) => (!subjectId || l.subject_id === subjectId) && (!chapterId || l.chapter_id === chapterId)
      ),
    [lessons, subjectId, chapterId]
  );

  useEffect(() => {
    if (filteredLessons.length === 0) {
      setLessonId('');
      return;
    }
    if (!filteredLessons.some((l) => l.id === lessonId)) {
      setLessonId(filteredLessons[0].id);
    }
  }, [filteredLessons, lessonId]);

  const refreshLessonAssets = async (targetLessonId) => {
    if (!targetLessonId) {
      setLessonAssets([]);
      return;
    }
    try {
      const res = await adminApi.listLessonOfflineAssets(targetLessonId);
      setLessonAssets(res.items || []);
    } catch {
      setLessonAssets([]);
    }
  };

  useEffect(() => {
    refreshLessonAssets(lessonId);
  }, [lessonId]);

  useEffect(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (!activeJob || !ACTIVE_STATUSES.has(activeJob.status)) return;

    pollTimerRef.current = setInterval(async () => {
      try {
        const res = await adminApi.getVideoImport(activeJob.id);
        const updated = res.job;
        if (!updated) return;
        setActiveJob(updated);
        setJobs((prev) => [updated, ...prev.filter((j) => j.id !== updated.id)].slice(0, 25));

        if (!ACTIVE_STATUSES.has(updated.status)) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
          if (updated.status === 'ready') {
            setNoticeMsg('Video imported, validated via FFprobe, stored privately, and registered for offline student download.');
            refreshLessonAssets(updated.lessonId);
          } else if (updated.status === 'failed') {
            setErrorMsg(updated.errorMessage || 'Video import failed.');
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 2000);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [activeJob?.id, activeJob?.status]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');

    if (!lessonId) {
      setErrorMsg('Please select a subject, chapter, and lesson first.');
      return;
    }

    const check = validateImportUrlInput(sourceUrl, sourceType);
    if (!check.valid) {
      setErrorMsg(check.error);
      return;
    }

    setSubmitting(true);
    try {
      const res = await adminApi.createVideoImport({
        lessonId,
        sourceType,
        sourceUrl: sourceUrl.trim(),
        qualityLabel,
        replaceExisting,
      });

      setActiveJob(res.job);
      setJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)].slice(0, 25));

      if (res.alreadyRegistered) {
        setNoticeMsg('This video URL is already imported and registered as an active lesson asset.');
        refreshLessonAssets(lessonId);
      } else if (res.duplicatePrevented) {
        setNoticeMsg('An import job for this lesson and URL is already in progress. Showing live status.');
      } else {
        setNoticeMsg('Video import job queued. Fetching via Frenzine Downly worker...');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to start video import.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetry = async (jobId) => {
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const res = await adminApi.retryVideoImport(jobId, { replaceExisting: true });
      setActiveJob(res.job);
      setJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)].slice(0, 25));
      setNoticeMsg('Retrying import job...');
    } catch (err) {
      setErrorMsg(err.message || 'Retry failed.');
    }
  };

  const handleCancel = async (jobId) => {
    setErrorMsg('');
    try {
      const res = await adminApi.cancelVideoImport(jobId);
      setActiveJob(res.job);
      setJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)].slice(0, 25));
      setNoticeMsg('Import job cancelled.');
    } catch (err) {
      setErrorMsg(err.message || 'Cancel failed.');
    }
  };

  const activeStageIndex = useMemo(() => {
    if (!activeJob) return -1;
    const stage = String(activeJob.processingStage || '');
    const exact = IMPORT_STAGES.findIndex((s) => s.toLowerCase() === stage.toLowerCase());
    if (exact >= 0) return exact;
    if (activeJob.status === 'failed' || activeJob.status === 'cancelled') return -1;
    if (activeJob.status === 'ready') return IMPORT_STAGES.length - 1;
    if (activeJob.status === 'importing') return 5;
    if (activeJob.status === 'validating') return 4;
    if (activeJob.status === 'downloading') return 2;
    if (activeJob.status === 'extracting') return 1;
    return 0;
  }, [activeJob]);

  return (
    <AdminLayout
      title="Import Video from URL"
      subtitle="Admin-only authorized Facebook / organization video ingestion via Frenzine Downly into private persistent storage for encrypted Android offline playback."
      actions={
        <button type="button" onClick={() => loadSyllabus()} className="btn-secondary">
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      }
    >
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {capabilities.videoIngestionEnabled === false && (
          <div className="xl:col-span-3 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
            <span>
              <strong>Frenzine Video Ingestion &amp; Local MP4 Storage Disabled (Zero-Cost Free Demo):</strong> Render Free has no private background worker or persistent storage disk. Existing ingestion endpoints fail cleanly until paid worker + disk hosting is enabled.
            </span>
          </div>
        )}
        {/* Left: Import Form */}
        <form onSubmit={handleSubmit} className="xl:col-span-2 card-panel p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-extrabold text-[#172554]">Import Lesson Video</h2>
              <p className="text-xs text-slate-500">
                Only import videos owned or licensed by your organization. Source URLs stay strictly in admin/backend storage and are never sent to students.
              </p>
            </div>
            <DownloadCloud className="w-6 h-6 text-[#155EEF] shrink-0" />
          </div>

          {errorMsg && (
            <div data-testid="import-error" className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              {activeJob && (activeJob.status === 'failed' || activeJob.status === 'cancelled') && (
                <button
                  type="button"
                  onClick={() => handleRetry(activeJob.id)}
                  className="px-3 py-1 rounded-lg bg-red-600 text-white font-bold shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {noticeMsg && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-xs font-semibold text-[#155EEF]">
              {noticeMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="field-label" htmlFor="import-subject">Subject</label>
              <select
                id="import-subject"
                className="field-input"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.title}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="import-chapter">Chapter</label>
              <select
                id="import-chapter"
                className="field-input"
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
              >
                {filteredChapters.map((c) => (
                  <option key={c.id} value={c.id}>Ch {c.chapter_number}: {c.title}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="import-lesson">Lesson</label>
              <select
                id="import-lesson"
                className="field-input"
                value={lessonId}
                onChange={(e) => setLessonId(e.target.value)}
              >
                {filteredLessons.map((l) => (
                  <option key={l.id} value={l.id}>{l.title}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="field-label" htmlFor="import-source-type">Source Type</label>
              <select
                id="import-source-type"
                className="field-input"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value)}
              >
                <option value="facebook">Facebook Public / Organization URL</option>
                <option value="authorized_url">Authorized Source URL</option>
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="import-quality">Target Quality Label</label>
              <select
                id="import-quality"
                className="field-input"
                value={qualityLabel}
                onChange={(e) => setQualityLabel(e.target.value)}
              >
                <option value="best">Best Available MP4</option>
                <option value="1080p">1080p HD</option>
                <option value="720p">720p Standard</option>
                <option value="480p">480p Data Saver</option>
              </select>
            </div>
          </div>

          <div>
            <label className="field-label" htmlFor="import-url">Facebook Video URL</label>
            <input
              id="import-url"
              type="url"
              className="field-input"
              placeholder="https://fb.watch/... or https://www.facebook.com/..."
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              required
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={replaceExisting}
              onChange={(e) => setReplaceExisting(e.target.checked)}
            />
            Replace existing offline video asset if this lesson already has one registered
          </label>

          <div className="flex items-center justify-end gap-3 pt-2">
            {activeJob && ACTIVE_STATUSES.has(activeJob.status) && (
              <button
                type="button"
                onClick={() => handleCancel(activeJob.id)}
                className="btn-secondary text-red-600"
              >
                <XCircle className="w-4 h-4" /> Cancel Import
              </button>
            )}
            <button
              type="submit"
              disabled={submitting || !lessonId || capabilities.videoIngestionEnabled === false}
              className="btn-primary"
            >
              <DownloadCloud className="w-4 h-4" />
              {submitting ? 'Starting Import...' : 'Import Video'}
            </button>
          </div>
        </form>

        {/* Right: Active Progress + Metadata */}
        <div className="card-panel p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-[#172554]">Import Pipeline Status</h3>
            {activeJob && <StatusBadge status={activeJob.status} />}
          </div>

          {!activeJob ? (
            <div className="text-xs text-slate-500 py-6 text-center border border-dashed border-slate-200 rounded-xl">
              Select a lesson, paste an authorized Facebook URL, and click <strong>Import Video</strong> to begin ingestion.
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-xs font-bold text-[#155EEF] mb-1">
                  <span>{activeJob.processingStage || activeJob.status}</span>
                  <span>{Math.round(activeJob.progressPercent || 0)}%</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-blue-100 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      activeJob.status === 'failed'
                        ? 'bg-red-500'
                        : activeJob.status === 'ready'
                        ? 'bg-emerald-600'
                        : 'bg-[#155EEF]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, activeJob.progressPercent || 0))}%` }}
                  />
                </div>
              </div>

              {activeJob.status === 'failed' && activeJob.errorMessage && (
                <div
                  role="alert"
                  data-testid="import-status-error"
                  className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold">Import failed</div>
                    <p>{activeJob.errorMessage}</p>
                    {activeJob.errorCode === 'AUTH_REQUIRED' && (
                      <p>Use a public video link that opens without signing in. The importer cannot bypass Facebook login.</p>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                {IMPORT_STAGES.map((stageLabel, idx) => {
                  const done = activeJob.status === 'ready' || idx < activeStageIndex;
                  const current = activeJob.status !== 'ready' && idx === activeStageIndex;
                  return (
                    <div
                      key={stageLabel}
                      className={`flex items-center gap-2 text-xs ${
                        done ? 'text-emerald-700 font-semibold' : current ? 'text-[#155EEF] font-bold' : 'text-slate-400'
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : current ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{idx + 1}. {stageLabel}</span>
                    </div>
                  );
                })}
              </div>

              {activeJob.status === 'ready' && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs space-y-1">
                  <div className="font-bold text-emerald-800 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" /> Registered Private Offline Asset
                  </div>
                  <div>Quality: <strong>{activeJob.qualityLabel}</strong> {activeJob.resolution ? `(${activeJob.resolution})` : ''}</div>
                  <div>Size: <strong>{formatBytes(activeJob.fileSizeBytes)}</strong></div>
                  <div>Duration: <strong>{activeJob.durationSeconds ?? 0}s</strong></div>
                  <div className="font-mono text-[10px] break-all text-emerald-900">
                    SHA-256: {activeJob.sha256}
                  </div>
                </div>
              )}

              {(activeJob.status === 'failed' || activeJob.status === 'cancelled') && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleRetry(activeJob.id)}
                    className="btn-primary text-xs w-full justify-center"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Retry Import
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Selected Lesson Registered Offline Assets */}
          <div className="border-t border-slate-100 pt-4 space-y-2">
            <div className="text-xs font-extrabold text-[#172554] flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-[#155EEF]" /> Registered Assets for Selected Lesson
            </div>
            {lessonAssets.length === 0 ? (
              <div className="text-[11px] text-slate-400">No offline MP4 asset registered yet.</div>
            ) : (
              lessonAssets.map((a) => (
                <div key={a.id} className="rounded-lg bg-[#F5F8FF] border border-blue-100 p-2 text-[11px] space-y-0.5">
                  <div className="font-bold text-[#172554]">
                    {a.qualityLabel} • {formatBytes(a.fileSizeBytes)} • Ready
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    SHA-256: {String(a.sha256Checksum || '').slice(0, 20)}…
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Import Jobs Table */}
      <div className="card-panel mt-6 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 font-extrabold text-sm text-[#172554]">
          Recent Video URL Import Jobs
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#F5F8FF] text-slate-500 uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3 text-left">Source URL</th>
                <th className="px-4 py-3 text-left">Quality</th>
                <th className="px-4 py-3 text-left">Stage</th>
                <th className="px-4 py-3 text-left">Metadata</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">No URL import jobs yet.</td>
                </tr>
              ) : (
                jobs.map((j) => (
                  <tr key={j.id} className="hover:bg-blue-50/30">
                    <td className="px-4 py-3 max-w-xs truncate font-mono text-[11px]" title={j.sourceUrl}>
                      {j.sourceUrl}
                    </td>
                    <td className="px-4 py-3 font-semibold">{j.qualityLabel}</td>
                    <td className="px-4 py-3 text-slate-600">{j.processingStage} ({Math.round(j.progressPercent || 0)}%)</td>
                    <td className="px-4 py-3 text-[11px] text-slate-600">
                      {j.fileSizeBytes ? `${formatBytes(j.fileSizeBytes)} • ${j.resolution || ''}` : '—'}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={j.status} /></td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setActiveJob(j)}
                        className="text-[#155EEF] font-semibold hover:underline"
                      >
                        Inspect
                      </button>
                      {(j.status === 'failed' || j.status === 'cancelled') && (
                        <button
                          type="button"
                          onClick={() => handleRetry(j.id)}
                          className="text-amber-700 font-semibold hover:underline"
                        >
                          Retry
                        </button>
                      )}
                      {ACTIVE_STATUSES.has(j.status) && (
                        <button
                          type="button"
                          onClick={() => handleCancel(j.id)}
                          className="text-red-600 font-semibold hover:underline"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AdminLayout>
  );
}
