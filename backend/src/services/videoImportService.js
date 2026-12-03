import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assertSubjectScope } from './adminRbac.js';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../utils/errors.js';

const ACTIVE_IMPORT_STATUSES = new Set([
  'pending',
  'queued',
  'extracting',
  'downloading',
  'validating',
  'importing',
]);

const DEFAULT_ALLOWED_DOMAINS = ['facebook.com', 'fb.watch', 'fb.com'];

function isPrivateOrReservedIp(ip) {
  const clean = String(ip || '').split('%')[0].trim();
  const ver = net.isIP(clean);
  if (!ver) return true;

  if (ver === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  const lower = clean.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('ff')) {
    return true;
  }
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(lower.slice(7));
  }
  return false;
}

export async function validateAndNormalizeImportUrl(
  rawUrl,
  { allowedDomains = DEFAULT_ALLOWED_DOMAINS, dnsLookup = null } = {}
) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new ValidationError('Please enter a valid video URL.', 'INVALID_URL');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new ValidationError('Only HTTP and HTTPS video URLs are permitted.', 'INVALID_URL');
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError('Embedded credentials in video URLs are not permitted.', 'INVALID_URL');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.lan')
  ) {
    throw new ValidationError('Local or internal hostnames are blocked by SSRF protection.', 'SSRF_BLOCKED');
  }

  if (net.isIP(host)) {
    throw new ValidationError('Direct IP URLs are not permitted for video imports.', 'SSRF_BLOCKED');
  }

  const domains = (allowedDomains || DEFAULT_ALLOWED_DOMAINS)
    .map((d) => String(d || '').trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);

  if (domains.length > 0 && !domains.some((d) => host === d || host.endsWith(`.${d}`))) {
    throw new ValidationError(
      `Domain '${host}' is not an approved video import domain (${domains.join(', ')}).`,
      'DOMAIN_NOT_ALLOWED'
    );
  }

  const lookupFn = dnsLookup || ((hostname) => dns.lookup(hostname, { all: true }));
  let resolved;
  try {
    resolved = await lookupFn(host);
  } catch {
    throw new ValidationError(`Could not resolve hostname '${host}'.`, 'DNS_RESOLUTION_FAILED');
  }

  const addrs = Array.isArray(resolved) ? resolved : [resolved];
  if (addrs.length === 0) {
    throw new ValidationError(`Hostname '${host}' did not resolve to any address.`, 'DNS_RESOLUTION_FAILED');
  }

  for (const entry of addrs) {
    const ip = typeof entry === 'string' ? entry : entry?.address;
    if (isPrivateOrReservedIp(ip)) {
      throw new ValidationError(
        'Target hostname resolved to a private or reserved IP address and was blocked.',
        'SSRF_BLOCKED'
      );
    }
  }

  const portPart = parsed.port ? `:${parsed.port}` : '';
  const normalizedUrl = `${parsed.protocol}//${host}${portPart}${parsed.pathname || '/'}${parsed.search || ''}`;
  return { normalizedUrl, host };
}

export class HttpFrenzineWorkerClient {
  constructor({ baseUrl, secret, requestTimeoutMs = 30_000 } = {}) {
    this.baseUrl = String(baseUrl || '').replace(/\/+$/, '');
    this.secret = String(secret || '').trim();
    this.requestTimeoutMs = requestTimeoutMs;
  }

  _assertConfigured() {
    if (!this.baseUrl || !this.secret) {
      throw new AppError(
        'Frenzine Downly worker service is not configured (FRENZINE_WORKER_URL / FRENZINE_WORKER_SECRET).',
        503,
        'WORKER_NOT_CONFIGURED'
      );
    }
  }

  _headers(extra = {}) {
    return {
      'X-Worker-Token': this.secret,
      ...extra,
    };
  }

  async submitJob(payload) {
    this._assertConfigured();
    const res = await fetch(`${this.baseUrl}/api/internal/jobs`, {
      method: 'POST',
      headers: this._headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(this.requestTimeoutMs),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new AppError(
        json?.error?.message || `Worker rejected import job (${res.status}).`,
        res.status >= 400 && res.status < 500 ? res.status : 502,
        json?.error?.code || 'WORKER_ERROR'
      );
    }
    return json.job;
  }

  async getJobStatus(workerJobId) {
    this._assertConfigured();
    const res = await fetch(`${this.baseUrl}/api/internal/jobs/${encodeURIComponent(workerJobId)}`, {
      method: 'GET',
      headers: this._headers(),
      signal: AbortSignal.timeout(this.requestTimeoutMs),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new AppError(
        json?.error?.message || `Failed to poll worker job (${res.status}).`,
        res.status === 401 ? 502 : res.status,
        json?.error?.code || 'WORKER_POLL_FAILED'
      );
    }
    return json.job;
  }

  async cancelJob(workerJobId) {
    this._assertConfigured();
    const res = await fetch(`${this.baseUrl}/api/internal/jobs/${encodeURIComponent(workerJobId)}/cancel`, {
      method: 'POST',
      headers: this._headers({ 'Content-Type': 'application/json' }),
      signal: AbortSignal.timeout(this.requestTimeoutMs),
    });
    const json = await res.json().catch(() => ({}));
    return json.job || null;
  }

  async streamJobFileToPath(workerJobId, destinationPath, { maxBytes, timeoutMs = 120_000 } = {}) {
    this._assertConfigured();
    const targetUrl = new URL(`${this.baseUrl}/api/internal/jobs/${encodeURIComponent(workerJobId)}/file`);
    const client = targetUrl.protocol === 'https:' ? https : http;

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      };

      const req = client.request(
        targetUrl,
        {
          method: 'GET',
          headers: this._headers({ Connection: 'close' }),
          agent: false,
        },
        (res) => {
          const status = res.statusCode || 502;
          if (status < 200 || status >= 300) {
            const chunks = [];
            res.on('data', (c) => {
              if (chunks.length < 32) chunks.push(c);
            });
            res.on('end', () => {
              let errJson = {};
              try {
                errJson = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              } catch {
                errJson = {};
              }
              fail(
                new AppError(
                  errJson?.error?.message || `Failed to stream validated MP4 from worker (${status}).`,
                  status >= 400 ? status : 502,
                  errJson?.error?.code || 'WORKER_STREAM_FAILED'
                )
              );
            });
            res.on('error', (err) => fail(err));
            return;
          }

          const contentLen = Number(res.headers['content-length'] || 0);
          if (maxBytes && contentLen > maxBytes) {
            res.destroy();
            fail(new AppError('Worker video file exceeds maximum import size.', 413, 'PAYLOAD_TOO_LARGE'));
            return;
          }

          let received = 0;
          const outStream = fs.createWriteStream(destinationPath);

          res.on('data', (chunk) => {
            received += chunk.length;
            if (maxBytes && received > maxBytes) {
              const err = new AppError(
                'Imported video exceeds configured file size limit.',
                413,
                'PAYLOAD_TOO_LARGE'
              );
              res.destroy(err);
              outStream.destroy(err);
              fail(err);
            }
          });

          outStream.on('error', (err) => {
            res.destroy(err);
            fail(err);
          });

          res.on('error', (err) => {
            outStream.destroy(err);
            fail(err);
          });

          outStream.on('finish', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({
              bytesReceived: received,
              workerSha256: String(res.headers['x-content-sha256'] || '').trim().toLowerCase(),
            });
          });

          res.pipe(outStream);
        }
      );

      const timer = setTimeout(() => {
        const timeoutErr = new AppError(
          'Timed out while streaming video from Frenzine Downly worker.',
          504,
          'WORKER_TIMEOUT'
        );
        req.destroy(timeoutErr);
        fail(timeoutErr);
      }, timeoutMs);

      req.on('error', (err) => fail(err));
      req.end();
    });
  }

  async deleteJob(workerJobId) {
    if (!this.baseUrl || !this.secret || !workerJobId) return;
    try {
      const res = await fetch(`${this.baseUrl}/api/internal/jobs/${encodeURIComponent(workerJobId)}`, {
        method: 'DELETE',
        headers: this._headers({ Connection: 'close' }),
        signal: AbortSignal.timeout(10_000),
      });
      await res.body?.cancel().catch(() => { });
    } catch {
      // Best-effort cleanup of worker temp state
    }
  }
}

export class VideoImportService {
  constructor({
    store,
    storageService,
    ffmpegProcessor,
    adminAuthService = null,
    workerClient = null,
    config = {},
    dnsLookup = null,
    pollIntervalMs = 500,
    logger = console,
  }) {
    this.store = store;
    this.storageService = storageService;
    this.ffmpegProcessor = ffmpegProcessor;
    this.adminAuthService = adminAuthService;
    this.config = config;
    this.dnsLookup = dnsLookup;
    this.pollIntervalMs = pollIntervalMs;
    this.logger = logger;

    this.workerClient =
      workerClient ||
      new HttpFrenzineWorkerClient({
        baseUrl: config.FRENZINE_WORKER_URL || '',
        secret: config.FRENZINE_WORKER_SECRET || '',
      });

    this.maxConcurrent = Math.max(1, Number(config.FRENZINE_MAX_CONCURRENT_JOBS || 2));
    this.queue = [];
    this.runningJobs = new Set();
    this.cancelledJobIds = new Set();
    this.activeInternalUploads = new Set();
  }

  _assertIngestionEnabled() {
    if (this.config?.DISABLE_VIDEO_INGESTION) {
      throw new AppError(
        'Video URL import and Frenzine worker ingestion are disabled in the zero-cost client demo environment (no private worker or persistent disk).',
        503,
        'VIDEO_INGESTION_DISABLED'
      );
    }
  }

  verifyInternalWorkerToken(headers = {}) {
    const configured = String(
      this.config.FRENZINE_WORKER_SECRET || this.config.FRENZINE_INTERNAL_SECRET || ''
    ).trim();
    if (!configured) {
      throw new AppError(
        'Internal worker authentication secret is not configured on LMS backend.',
        503,
        'WORKER_SECRET_NOT_CONFIGURED'
      );
    }

    const headerMap = {};
    for (const [k, v] of Object.entries(headers || {})) {
      headerMap[String(k).toLowerCase()] = Array.isArray(v) ? v[0] : String(v ?? '');
    }

    let provided = String(
      headerMap['x-internal-secret'] || headerMap['x-worker-token'] || ''
    ).trim();
    if (!provided) {
      const auth = String(headerMap.authorization || '').trim();
      if (auth.toLowerCase().startsWith('bearer ')) {
        provided = auth.slice(7).trim();
      }
    }

    const providedBuf = Buffer.from(provided, 'utf8');
    const configuredBuf = Buffer.from(configured, 'utf8');
    if (
      !provided ||
      providedBuf.length !== configuredBuf.length ||
      !crypto.timingSafeEqual(providedBuf, configuredBuf)
    ) {
      throw new AppError('Unauthorized internal worker request.', 401, 'INTERNAL_UNAUTHORIZED');
    }
    return true;
  }

  async _commitValidatedMp4ToLesson({
    job,
    lesson,
    tempVideoPath,
    expectedSha256 = '',
    maxBytes,
    admin = null,
    replaceExisting = false,
    ipAddress = null,
    auditAction = 'video_import.completed',
  }) {
    const sourceValidated = await this.ffmpegProcessor.validateImportedMp4Strict({
      filePath: tempVideoPath,
      maxBytes,
    });

    const normalizedExpected = String(expectedSha256 || '').trim().toLowerCase();
    if (normalizedExpected && normalizedExpected !== sourceValidated.sha256Checksum) {
      throw new AppError(
        'Transferred MP4 failed SHA-256 integrity verification between worker and storage.',
        422,
        'CHECKSUM_MISMATCH'
      );
    }

    // Re-check backend persistent disk capacity before committing permanent file
    this.storageService.assertAvailableDiskSpace(sourceValidated.fileSizeBytes);

    if (this.cancelledJobIds.has(job.id)) {
      throw new AppError('Import cancelled by administrator.', 499, 'JOB_CANCELLED');
    }

    await this.store.updateVideoImportJob(job.id, {
      status: 'importing',
      progress_percent: 95,
      processing_stage: 'Preparing H.264/AAC offline playback',
    });

    const preparedVideoPath = path.join(path.dirname(tempVideoPath), `playback_${crypto.randomUUID()}.mp4`);
    await this.ffmpegProcessor.prepareOfflineMp4({
      inputPath: tempVideoPath,
      outputPath: preparedVideoPath,
      forceH264: true,
      normalizeAudio: true,
    });
    const validated = await this.ffmpegProcessor.validateImportedMp4Strict({
      filePath: preparedVideoPath,
      maxBytes,
    });
    if (validated.videoCodec !== 'h264' || validated.audioCodec !== 'aac') {
      throw new AppError(
        'Prepared offline video must contain H.264 video and AAC audio.',
        500,
        'INCOMPATIBLE_TRANSCODE_OUTPUT'
      );
    }
    this.storageService.assertAvailableDiskSpace(validated.fileSizeBytes);

    await this.store.updateVideoImportJob(job.id, {
      status: 'importing',
      progress_percent: 97,
      processing_stage: 'Saving to private storage',
    });

    const resolvedQuality =
      job.quality_label && job.quality_label !== 'best'
        ? job.quality_label
        : validated.qualityLabel || '720p';

    const existingAssets = await this.store.listLessonVideoAssets(lesson.id, { onlyReady: true });
    const sameChecksumAsset = existingAssets.find((a) => a.sha256_checksum === validated.sha256Checksum);

    let asset;
    if (sameChecksumAsset && !replaceExisting) {
      asset = sameChecksumAsset;
    } else {
      const stored = await this.storageService.commitPreparedFile({
        lessonId: lesson.id,
        qualityLabel: resolvedQuality,
        originalFileName: `${lesson.id}.mp4`,
        sourceFilePath: preparedVideoPath,
        useOpaqueAssetKey: true,
      });

      await this.store.updateVideoImportJob(job.id, {
        status: 'importing',
        progress_percent: 98,
        processing_stage: 'Registering lesson asset',
      });

      asset = await this.store.upsertLessonVideoAsset({
        lesson_id: lesson.id,
        storage_provider: stored.storageProvider,
        storage_key: stored.storageKey,
        original_file_name: `imported_${resolvedQuality}.mp4`,
        quality_label: resolvedQuality,
        mime_type: 'video/mp4',
        file_size_bytes: validated.fileSizeBytes,
        duration_seconds: validated.durationSeconds || Number(lesson.duration_seconds || 0),
        sha256_checksum: validated.sha256Checksum,
        is_downloadable: true,
        is_default: true,
        transcoding_status: 'ready',
        uploaded_by: admin?.id || job.requested_by || null,
      });
    }

    const updatedJob = await this.store.updateVideoImportJob(job.id, {
      status: 'ready',
      progress_percent: 100,
      processing_stage: 'Completed',
      video_asset_id: asset.id,
      quality_label: asset.quality_label,
      file_size_bytes: Number(asset.file_size_bytes),
      duration_seconds: validated.durationExact || Number(asset.duration_seconds || 0),
      resolution: validated.resolution || null,
      sha256: asset.sha256_checksum,
      error_code: null,
      error_message: null,
      completed_at: new Date().toISOString(),
    });

    if (this.adminAuthService?.recordAudit) {
      const auditActor = admin || {
        id: job.requested_by || 'internal-worker',
        email: 'internal-worker@class10lms.internal',
        roleCode: 'system',
      };
      await this.adminAuthService
        .recordAudit({
          admin: auditActor,
          action: auditAction,
          entityType: 'lesson_video_asset',
          entityId: asset.id,
          summary: `Imported MP4 (${asset.quality_label}, ${asset.file_size_bytes} bytes, ${validated.resolution || 'mp4'}, sha256=${asset.sha256_checksum.slice(0, 12)}) for lesson ${lesson.id}`,
          ipAddress,
        })
        .catch(() => { });
    }

    return { updatedJob, asset, validated };
  }

  async receiveInternalUpload({
    jobId,
    req,
    headers = {},
    replaceExisting = false,
    ipAddress = null,
  }) {
    this._assertIngestionEnabled();
    this.verifyInternalWorkerToken(headers);

    const h = {};
    for (const [k, v] of Object.entries(headers || {})) {
      h[String(k).toLowerCase()] = Array.isArray(v) ? v[0] : String(v ?? '');
    }

    // Never accept caller-supplied filesystem paths
    const forbiddenPathHeaders = [
      'x-destination-path',
      'x-storage-path',
      'x-file-path',
      'x-target-path',
      'x-output-path',
    ];
    for (const badHeader of forbiddenPathHeaders) {
      if (h[badHeader]) {
        throw new AppError(
          'Destination filesystem paths cannot be supplied by internal workers.',
          400,
          'PATH_OVERRIDE_FORBIDDEN'
        );
      }
    }

    const rawContentType = String(h['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!['video/mp4', 'application/octet-stream'].includes(rawContentType)) {
      throw new AppError(
        'Internal video upload requires Content-Type video/mp4 or application/octet-stream.',
        415,
        'UNSUPPORTED_MEDIA_TYPE'
      );
    }

    const headerLessonId = String(h['x-lesson-id'] || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(headerLessonId)) {
      throw new AppError('Valid X-Lesson-Id header UUID is required.', 400, 'INVALID_LESSON_HEADER');
    }

    const expectedSha256 = String(h['x-content-sha256'] || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
      throw new AppError(
        'Valid 64-character hex X-Content-SHA256 checksum header is required.',
        400,
        'INVALID_CHECKSUM_HEADER'
      );
    }

    const job = await this.store.getVideoImportJobById(jobId);
    if (!job) {
      throw new NotFoundError('Video import job not found.', 'IMPORT_JOB_NOT_FOUND');
    }
    if (job.lesson_id.toLowerCase() !== headerLessonId.toLowerCase()) {
      throw new AppError(
        'Lesson ID mismatch on internal video upload.',
        403,
        'LESSON_MISMATCH'
      );
    }

    const headerWorkerJobId = String(h['x-worker-job-id'] || '').trim();
    if (job.worker_job_id && headerWorkerJobId && job.worker_job_id !== headerWorkerJobId) {
      throw new ConflictError(
        'Worker job identifier does not match active import job.',
        'WORKER_JOB_MISMATCH'
      );
    }

    if (job.status === 'cancelled' || this.cancelledJobIds.has(jobId)) {
      throw new ConflictError('Import job was cancelled.', 'JOB_CANCELLED');
    }

    const lesson = await this.store.getLessonById(job.lesson_id);
    if (!lesson) {
      throw new NotFoundError('Target lesson no longer exists.', 'LESSON_NOT_FOUND');
    }

    // Idempotency protection: if already registered cleanly with matching SHA-256, confirm 200 safely
    if (job.status === 'ready' && job.video_asset_id) {
      const existingAsset = await this.store.getLessonVideoAssetById(job.video_asset_id);
      if (
        existingAsset &&
        existingAsset.transcoding_status === 'ready' &&
        (!job.sha256 || job.sha256.toLowerCase() === expectedSha256)
      ) {
        if (req && typeof req.resume === 'function') {
          req.resume();
        }
        return {
          idempotent: true,
          alreadyRegistered: true,
          job: {
            id: job.id,
            lessonId: job.lesson_id,
            status: job.status,
            videoAssetId: existingAsset.id,
            fileSizeBytes: Number(existingAsset.file_size_bytes),
            sha256: existingAsset.sha256_checksum,
          },
          assetId: existingAsset.id,
        };
      }
    }

    if (this.activeInternalUploads.has(jobId)) {
      throw new ConflictError('An internal upload for this job is already in progress.', 'UPLOAD_IN_PROGRESS');
    }

    const maxMb = Number(this.config.FRENZINE_MAX_IMPORT_MB || 512);
    const maxBytes = maxMb * 1024 * 1024;
    const rawContentLen = h['content-length'];
    let declaredLength = null;
    if (rawContentLen !== undefined && rawContentLen !== '') {
      declaredLength = Number(rawContentLen);
      if (!Number.isInteger(declaredLength) || declaredLength <= 0) {
        throw new AppError('Valid positive Content-Length header is required.', 400, 'INVALID_CONTENT_LENGTH');
      }
      if (declaredLength > maxBytes) {
        throw new AppError('Uploaded video exceeds maximum configured import size.', 413, 'PAYLOAD_TOO_LARGE');
      }
    }

    // Check backend disk capacity before creating temp file
    this.storageService.assertAvailableDiskSpace(declaredLength || maxBytes);

    this.activeInternalUploads.add(jobId);
    let tempDir = null;
    try {
      await this.store.updateVideoImportJob(jobId, {
        ...(headerWorkerJobId && !job.worker_job_id ? { worker_job_id: headerWorkerJobId } : {}),
        status: 'validating',
        progress_percent: 90,
        processing_stage: 'Receiving streamed MP4 from worker',
      });

      tempDir = this.ffmpegProcessor.createJobDir();
      const tempPartPath = path.join(tempDir, `upload_${crypto.randomUUID()}.mp4.part`);
      let receivedBytes = 0;
      const hash = crypto.createHash('sha256');
      let requestAborted = false;

      if (req && typeof req.on === 'function') {
        req.on('aborted', () => {
          requestAborted = true;
        });
      }

      const guardTransform = new Transform({
        highWaterMark: 64 * 1024,
        transform(chunk, _enc, cb) {
          receivedBytes += chunk.length;
          if (receivedBytes > maxBytes) {
            cb(new AppError('Uploaded video exceeds configured file size limit.', 413, 'PAYLOAD_TOO_LARGE'));
            return;
          }
          hash.update(chunk);
          cb(null, chunk);
        },
      });

      const writeStream = fs.createWriteStream(tempPartPath, { highWaterMark: 64 * 1024 });
      try {
        await pipeline(req, guardTransform, writeStream);
      } catch (streamErr) {
        if (requestAborted || streamErr?.code === 'ERR_STREAM_PREMATURE_CLOSE') {
          throw new AppError('Internal video upload stream was interrupted before completion.', 400, 'INCOMPLETE_UPLOAD');
        }
        throw streamErr;
      }

      if (requestAborted || req?.aborted || receivedBytes === 0) {
        throw new AppError('Internal video upload was aborted or empty.', 400, 'INCOMPLETE_UPLOAD');
      }
      if (declaredLength !== null && receivedBytes !== declaredLength) {
        throw new AppError(
          `Uploaded byte count (${receivedBytes}) did not match declared Content-Length (${declaredLength}).`,
          400,
          'INCOMPLETE_UPLOAD'
        );
      }

      const streamedSha256 = hash.digest('hex');
      if (streamedSha256 !== expectedSha256) {
        throw new AppError(
          'Uploaded MP4 stream SHA-256 checksum does not match X-Content-SHA256.',
          422,
          'CHECKSUM_MISMATCH'
        );
      }

      const headerReplace = String(h['x-replace-existing'] || '').toLowerCase() === 'true';
      const { updatedJob, asset } = await this._commitValidatedMp4ToLesson({
        job,
        lesson,
        tempVideoPath: tempPartPath,
        expectedSha256,
        maxBytes,
        replaceExisting: Boolean(replaceExisting || headerReplace),
        ipAddress,
        auditAction: 'video_import.internal_upload',
      });

      return {
        idempotent: false,
        alreadyRegistered: false,
        job: {
          id: updatedJob.id,
          lessonId: updatedJob.lesson_id,
          status: updatedJob.status,
          videoAssetId: asset.id,
          fileSizeBytes: Number(asset.file_size_bytes),
          sha256: asset.sha256_checksum,
        },
        assetId: asset.id,
      };
    } catch (err) {
      const refreshed = await this.store.getVideoImportJobById(jobId);
      if (refreshed && refreshed.status !== 'ready' && refreshed.status !== 'cancelled') {
        await this.store.updateVideoImportJob(jobId, {
          status: 'failed',
          processing_stage: 'Failed',
          error_code: err?.code || 'INTERNAL_UPLOAD_FAILED',
          error_message: err?.message || 'Internal video upload validation failed.',
        });
      }
      throw err;
    } finally {
      this.activeInternalUploads.delete(jobId);
      if (tempDir) {
        await this.ffmpegProcessor.cleanupJobDir(tempDir);
      }
    }
  }

  _allowedDomains() {
    const raw = this.config.FRENZINE_ALLOWED_DOMAINS || 'facebook.com,fb.watch,fb.com';
    return String(raw)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  formatJob(job, existingAsset = null) {
    if (!job) return null;
    return {
      id: job.id,
      lessonId: job.lesson_id,
      sourceType: job.source_type,
      sourceUrl: job.source_url,
      qualityLabel: job.quality_label || '720p',
      status: job.status,
      progressPercent: Number(job.progress_percent || 0),
      processingStage: job.processing_stage || '',
      workerJobId: job.worker_job_id || null,
      videoAssetId: job.video_asset_id || null,
      errorCode: job.error_code || null,
      errorMessage: job.error_message || null,
      fileSizeBytes: job.file_size_bytes !== null && job.file_size_bytes !== undefined ? Number(job.file_size_bytes) : null,
      durationSeconds: job.duration_seconds !== null && job.duration_seconds !== undefined ? Number(job.duration_seconds) : null,
      resolution: job.resolution || null,
      sha256: job.sha256 || null,
      retryCount: Number(job.retry_count || 0),
      createdAt: job.created_at,
      updatedAt: job.updated_at,
      completedAt: job.completed_at || null,
      ...(existingAsset ? { existingAsset } : {}),
    };
  }

  async listImportJobs({ admin, lessonId = null, status = null, limit = 50 } = {}) {
    if (lessonId) {
      const lesson = await this.store.getLessonById(lessonId);
      if (lesson && admin) assertSubjectScope(admin, lesson.subject_id);
    }
    const rows = await this.store.listVideoImportJobs({ lessonId, status, limit });
    return {
      items: rows.map((r) => this.formatJob(r)),
      capabilities: {
        videoIngestionEnabled: !this.config?.DISABLE_VIDEO_INGESTION,
        offlineDownloadsEnabled: !this.config?.DISABLE_OFFLINE_VIDEO_DOWNLOADS,
      },
    };
  }

  async getImportJob({ admin, jobId }) {
    const job = await this.store.getVideoImportJobById(jobId);
    if (!job) throw new NotFoundError('Video import job not found.', 'IMPORT_JOB_NOT_FOUND');
    const lesson = await this.store.getLessonById(job.lesson_id);
    if (lesson && admin) assertSubjectScope(admin, lesson.subject_id);
    return { job: this.formatJob(job) };
  }

  async createImportJob({
    admin,
    lessonId,
    sourceType = 'facebook',
    sourceUrl,
    qualityLabel = '720p',
    replaceExisting = false,
    ipAddress = null,
  }) {
    this._assertIngestionEnabled();
    const lesson = await this.store.getLessonById(lessonId);
    if (!lesson) {
      throw new NotFoundError('Selected lesson was not found.', 'LESSON_NOT_FOUND');
    }
    if (admin) assertSubjectScope(admin, lesson.subject_id);

    const { normalizedUrl } = await validateAndNormalizeImportUrl(sourceUrl, {
      allowedDomains: this._allowedDomains(),
      dnsLookup: this.dnsLookup,
    });

    const requestedQuality = String(qualityLabel || '720p').trim() || '720p';

    // 1. Prevent duplicate in-flight jobs for the same (lesson, URL)
    const activeJob = await this.store.findActiveVideoImportJob({
      lessonId: lesson.id,
      normalizedUrl,
    });
    if (activeJob) {
      return {
        duplicatePrevented: true,
        alreadyRegistered: false,
        job: this.formatJob(activeJob),
      };
    }

    // 2. Idempotency: if this exact source URL already produced a valid registered asset, report it
    const readyJob = await this.store.findReadyVideoImportJob({
      lessonId: lesson.id,
      normalizedUrl,
    });
    if (readyJob && !replaceExisting) {
      const linkedAsset = readyJob.video_asset_id
        ? await this.store.getLessonVideoAssetById(readyJob.video_asset_id)
        : null;
      if (linkedAsset && linkedAsset.transcoding_status === 'ready') {
        return {
          duplicatePrevented: true,
          alreadyRegistered: true,
          job: this.formatJob(readyJob, {
            id: linkedAsset.id,
            qualityLabel: linkedAsset.quality_label,
            fileSizeBytes: Number(linkedAsset.file_size_bytes),
            sha256Checksum: linkedAsset.sha256_checksum,
          }),
        };
      }
    }

    // 3. Report existing downloadable asset rather than silently replacing it
    if (!replaceExisting) {
      const existingAssets = await this.store.listLessonVideoAssets(lesson.id, { onlyReady: true });
      const matchingQuality = existingAssets.find((a) => a.quality_label === requestedQuality) || existingAssets[0];
      if (matchingQuality) {
        throw new ConflictError(
          `Lesson already has a ready offline video asset (${matchingQuality.quality_label}, ${matchingQuality.file_size_bytes} bytes). Enable replace confirmation to overwrite it.`,
          'ASSET_ALREADY_REGISTERED'
        );
      }
    }

    const job = await this.store.createVideoImportJob({
      lesson_id: lesson.id,
      source_type: sourceType === 'authorized_url' ? 'authorized_url' : 'facebook',
      source_url: String(sourceUrl).trim(),
      normalized_url: normalizedUrl,
      quality_label: requestedQuality,
      status: 'pending',
      progress_percent: 2,
      processing_stage: 'Validating URL',
      requested_by: admin?.id || null,
      idempotency_key: crypto
        .createHash('sha256')
        .update(`${lesson.id}|${normalizedUrl}|${requestedQuality}`)
        .digest('hex'),
    });

    if (this.adminAuthService?.recordAudit && admin) {
      await this.adminAuthService.recordAudit({
        admin,
        action: 'video_import.create',
        entityType: 'video_import_job',
        entityId: job.id,
        summary: `Queued ${job.source_type} URL import (${requestedQuality}) for lesson "${lesson.title}"`,
        ipAddress,
      });
    }

    this._enqueue(job.id, { admin, replaceExisting, ipAddress });

    const current = await this.store.getVideoImportJobById(job.id);
    return {
      duplicatePrevented: false,
      alreadyRegistered: false,
      job: this.formatJob(current),
    };
  }

  async retryImportJob({ admin, jobId, replaceExisting = true, ipAddress = null }) {
    this._assertIngestionEnabled();
    const existing = await this.store.getVideoImportJobById(jobId);
    if (!existing) throw new NotFoundError('Video import job not found.', 'IMPORT_JOB_NOT_FOUND');

    const lesson = await this.store.getLessonById(existing.lesson_id);
    if (lesson && admin) assertSubjectScope(admin, lesson.subject_id);

    if (ACTIVE_IMPORT_STATUSES.has(existing.status)) {
      return { duplicatePrevented: true, alreadyRegistered: false, job: this.formatJob(existing) };
    }

    if (existing.status === 'ready' && existing.video_asset_id) {
      const linked = await this.store.getLessonVideoAssetById(existing.video_asset_id);
      if (linked && linked.transcoding_status === 'ready') {
        return {
          duplicatePrevented: true,
          alreadyRegistered: true,
          job: this.formatJob(existing),
        };
      }
    }

    // Also guard against duplicate active job for same URL
    const otherActive = await this.store.findActiveVideoImportJob({
      lessonId: existing.lesson_id,
      normalizedUrl: existing.normalized_url,
    });
    if (otherActive && otherActive.id !== existing.id) {
      return { duplicatePrevented: true, alreadyRegistered: false, job: this.formatJob(otherActive) };
    }

    this.cancelledJobIds.delete(existing.id);
    const updated = await this.store.updateVideoImportJob(existing.id, {
      status: 'pending',
      progress_percent: 2,
      processing_stage: 'Validating URL',
      error_code: null,
      error_message: null,
      worker_job_id: null,
      retry_count: Number(existing.retry_count || 0) + 1,
    });

    if (this.adminAuthService?.recordAudit && admin) {
      await this.adminAuthService.recordAudit({
        admin,
        action: 'video_import.retry',
        entityType: 'video_import_job',
        entityId: existing.id,
        summary: `Retried video import job #${existing.id} (attempt ${updated.retry_count})`,
        ipAddress,
      });
    }

    this._enqueue(existing.id, { admin, replaceExisting, ipAddress });
    const latest = await this.store.getVideoImportJobById(existing.id);
    return { duplicatePrevented: false, alreadyRegistered: false, job: this.formatJob(latest) };
  }

  async cancelImportJob({ admin, jobId, ipAddress = null }) {
    const existing = await this.store.getVideoImportJobById(jobId);
    if (!existing) throw new NotFoundError('Video import job not found.', 'IMPORT_JOB_NOT_FOUND');

    const lesson = await this.store.getLessonById(existing.lesson_id);
    if (lesson && admin) assertSubjectScope(admin, lesson.subject_id);

    if (!ACTIVE_IMPORT_STATUSES.has(existing.status)) {
      return { job: this.formatJob(existing), cancelled: existing.status === 'cancelled' };
    }

    this.cancelledJobIds.add(existing.id);
    this.queue = this.queue.filter((item) => item.jobId !== existing.id);

    if (existing.worker_job_id) {
      await this.workerClient.cancelJob(existing.worker_job_id).catch(() => { });
    }

    const updated = await this.store.updateVideoImportJob(existing.id, {
      status: 'cancelled',
      processing_stage: 'Cancelled',
      error_code: 'JOB_CANCELLED',
      error_message: 'Import cancelled by administrator.',
    });

    if (this.adminAuthService?.recordAudit && admin) {
      await this.adminAuthService.recordAudit({
        admin,
        action: 'video_import.cancel',
        entityType: 'video_import_job',
        entityId: existing.id,
        summary: `Cancelled video import job ${existing.id}`,
        ipAddress,
      });
    }

    return { job: this.formatJob(updated), cancelled: true };
  }

  async reconcileStaleActiveJobs() {
    let reconciledCount = 0;
    const rows = await this.store.listVideoImportJobs({ limit: 200 });
    for (const row of rows) {
      if (!ACTIVE_IMPORT_STATUSES.has(row.status)) continue;
      if (this.runningJobs.has(row.id) || this.queue.some((q) => q.jobId === row.id)) continue;
      await this.store.updateVideoImportJob(row.id, {
        status: 'failed',
        processing_stage: 'Failed',
        error_code: 'INTERRUPTED_BY_RESTART',
        error_message: 'Backend service restarted before video import finished. Click Retry to restart.',
      });
      reconciledCount += 1;
    }
    return reconciledCount;
  }

  _enqueue(jobId, ctx) {
    this.queue.push({ jobId, ctx });
    this._drainQueue();
  }

  _drainQueue() {
    while (this.runningJobs.size < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift();
      if (!next || this.cancelledJobIds.has(next.jobId)) continue;
      this.runningJobs.add(next.jobId);
      setImmediate(() => {
        this._processJob(next.jobId, next.ctx)
          .catch((err) => {
            this.logger?.error?.('[video-import] Unhandled worker error:', err);
          })
          .finally(() => {
            this.runningJobs.delete(next.jobId);
            this._drainQueue();
          });
      });
    }
  }

  async _wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async _processJob(jobId, { admin = null, replaceExisting = false, ipAddress = null } = {}) {
    let job = await this.store.getVideoImportJobById(jobId);
    if (!job || this.cancelledJobIds.has(jobId) || job.status === 'cancelled') return;

    const lesson = await this.store.getLessonById(job.lesson_id);
    if (!lesson) {
      await this.store.updateVideoImportJob(jobId, {
        status: 'failed',
        processing_stage: 'Failed',
        error_code: 'LESSON_NOT_FOUND',
        error_message: 'Target lesson no longer exists.',
      });
      return;
    }

    const maxMb = Number(this.config.FRENZINE_MAX_IMPORT_MB || 512);
    const maxBytes = maxMb * 1024 * 1024;
    const maxDuration = Number(this.config.FRENZINE_MAX_DURATION_SECONDS || 7200);
    const timeoutMs = Number(this.config.FRENZINE_JOB_TIMEOUT_SECONDS || 600) * 1000;

    let tempDir = null;
    let workerJobId = null;

    const assertNotCancelled = () => {
      if (this.cancelledJobIds.has(jobId)) {
        throw new AppError('Import cancelled by administrator.', 499, 'JOB_CANCELLED');
      }
    };

    try {
      assertNotCancelled();
      job = await this.store.updateVideoImportJob(jobId, {
        status: 'queued',
        progress_percent: 5,
        processing_stage: 'Extracting video metadata',
      });

      const callbackUploadUrl = this.config.BACKEND_INTERNAL_URL
        ? `${String(this.config.BACKEND_INTERNAL_URL).replace(/\/+$/, '')}/api/v1/internal/video-imports/${jobId}/upload`
        : '';

      const submitted = await this.workerClient.submitJob({
        job_id: jobId.replace(/-/g, ''),
        backend_job_id: jobId,
        lesson_id: lesson.id,
        source_type: job.source_type,
        source_url: job.source_url,
        quality: job.quality_label === 'best' ? 'best' : job.quality_label.replace(/[^0-9]/g, '') || 'best',
        max_file_size_mb: maxMb,
        max_duration_seconds: maxDuration,
        timeout_seconds: Math.round(timeoutMs / 1000),
        ...(callbackUploadUrl ? { callback_upload_url: callbackUploadUrl, replace_existing: Boolean(replaceExisting) } : {}),
      });

      workerJobId = submitted.job_id;
      await this.store.updateVideoImportJob(jobId, {
        worker_job_id: workerJobId,
        status: 'extracting',
        progress_percent: 10,
        processing_stage: 'Extracting video metadata',
      });

      const deadline = Date.now() + timeoutMs;
      let workerStatus = submitted;

      while (!['ready', 'failed', 'cancelled', 'upload_failed'].includes(workerStatus.status)) {
        const latestDbJob = await this.store.getVideoImportJobById(jobId);
        if (latestDbJob?.status === 'ready' && latestDbJob?.video_asset_id) {
          workerJobId = null;
          return;
        }
        assertNotCancelled();
        if (Date.now() > deadline) {
          await this.workerClient.cancelJob(workerJobId).catch(() => {});
          throw new AppError('Frenzine Downly worker timed out while importing video.', 504, 'WORKER_TIMEOUT');
        }

        await this._wait(this.pollIntervalMs);
        assertNotCancelled();
        try {
          workerStatus = await this.workerClient.getJobStatus(workerJobId);
        } catch (pollErr) {
          const afterPollDbJob = await this.store.getVideoImportJobById(jobId);
          if (afterPollDbJob?.status === 'ready' && afterPollDbJob?.video_asset_id) {
            workerJobId = null;
            return;
          }
          const msg = String(pollErr?.message || '');
          const isRestartOrLost =
            pollErr?.code === 'JOB_NOT_FOUND' ||
            pollErr?.statusCode === 404 ||
            /fetch failed|econnrefused|job not found/i.test(msg);
          if (isRestartOrLost) {
            throw new AppError(
              'Frenzine Downly worker restarted or lost in-memory job state. Click Retry to restart this import.',
              503,
              'WORKER_RESTARTED_OR_LOST'
            );
          }
          throw pollErr;
        }

        const mappedStatus = ['queued', 'extracting', 'downloading', 'validating', 'uploading'].includes(workerStatus.status)
          ? workerStatus.status === 'uploading'
            ? 'importing'
            : workerStatus.status
          : 'downloading';
        await this.store.updateVideoImportJob(jobId, {
          status: mappedStatus,
          progress_percent: Math.min(92, Math.max(10, Number(workerStatus.progress_percent || 15))),
          processing_stage: workerStatus.processing_stage || 'Downloading video',
        });
      }

      if (workerStatus.status === 'cancelled') {
        throw new AppError('Import cancelled.', 499, 'JOB_CANCELLED');
      }
      if (workerStatus.status === 'failed' || workerStatus.status === 'upload_failed') {
        throw new AppError(
          workerStatus.error_message || 'Worker failed to download or transfer the video.',
          workerStatus.status === 'upload_failed' ? 503 : 422,
          workerStatus.error_code || 'WORKER_FAILED'
        );
      }

      // If Option 1 push upload already registered the asset & completed the job, skip pull cleanly
      const postWorkerDbJob = await this.store.getVideoImportJobById(jobId);
      if (workerStatus.uploaded_to_backend || (postWorkerDbJob?.status === 'ready' && postWorkerDbJob?.video_asset_id)) {
        workerJobId = null;
        return;
      }

      assertNotCancelled();
      await this.store.updateVideoImportJob(jobId, {
        status: 'validating',
        progress_percent: 90,
        processing_stage: 'Validating MP4',
      });

      tempDir = this.ffmpegProcessor.createJobDir();
      const tempVideoPath = path.join(tempDir, `import_${crypto.randomUUID()}.mp4`);

      const { workerSha256 } = await this.workerClient.streamJobFileToPath(workerJobId, tempVideoPath, {
        maxBytes,
        timeoutMs: Math.min(timeoutMs, 180_000),
      });

      assertNotCancelled();
      const latestBeforeCommit = await this.store.getVideoImportJobById(jobId);
      await this._commitValidatedMp4ToLesson({
        job: latestBeforeCommit || job,
        lesson,
        tempVideoPath,
        expectedSha256: workerSha256,
        maxBytes,
        admin,
        replaceExisting,
        ipAddress,
        auditAction: 'video_import.completed',
      });

      if (tempDir) {
        await this.ffmpegProcessor.cleanupJobDir(tempDir);
        tempDir = null;
      }
      if (workerJobId) {
        await this.workerClient.deleteJob(workerJobId).catch(() => {});
        workerJobId = null;
      }
    } catch (err) {
      if (tempDir) {
        await this.ffmpegProcessor.cleanupJobDir(tempDir);
        tempDir = null;
      }
      if (workerJobId) {
        await this.workerClient.deleteJob(workerJobId).catch(() => {});
        workerJobId = null;
      }

      const current = await this.store.getVideoImportJobById(jobId);
      if (this.cancelledJobIds.has(jobId) || err?.code === 'JOB_CANCELLED' || current?.status === 'cancelled') {
        await this.store.updateVideoImportJob(jobId, {
          status: 'cancelled',
          processing_stage: 'Cancelled',
          error_code: 'JOB_CANCELLED',
          error_message: 'Import cancelled by administrator.',
        });
      } else {
        await this.store.updateVideoImportJob(jobId, {
          status: 'failed',
          processing_stage: 'Failed',
          error_code: err?.code || 'IMPORT_FAILED',
          error_message: err?.message || 'Video import failed.',
        });
      }
    } finally {
      if (tempDir) {
        await this.ffmpegProcessor.cleanupJobDir(tempDir);
      }
      if (workerJobId) {
        await this.workerClient.deleteJob(workerJobId).catch(() => {});
      }
    }
  }
}
