import crypto from 'node:crypto';
import type { ReportFormat, ReportJobStatus } from '../../shared/types.ts';
import {
  buildReportFileName,
  generateReportArtifact,
  type ReportBuildInput,
} from './reportGenerator.ts';

interface StoredReportJob {
  jobId: string;
  userId: string;
  format: ReportFormat;
  status: ReportJobStatus['status'];
  tool: ReportBuildInput['tool'];
  target: string;
  fileName: string;
  mimeType: string;
  buffer?: Buffer;
  fileSizeBytes?: number;
  error?: string;
  createdAt: string;
  expiresAtMs: number;
}

const JOB_TTL_MS = 30 * 60 * 1000;
const MAX_STORED_JOBS = 200;
const jobs = new Map<string, StoredReportJob>();

function pruneExpiredJobs(): void {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (job.expiresAtMs <= now) {
      jobs.delete(id);
    }
  }
  if (jobs.size > MAX_STORED_JOBS) {
    const sorted = [...jobs.values()].sort((a, b) => a.expiresAtMs - b.expiresAtMs);
    for (const stale of sorted.slice(0, jobs.size - MAX_STORED_JOBS)) {
      jobs.delete(stale.jobId);
    }
  }
}

function toPublicJobStatus(job: StoredReportJob): ReportJobStatus {
  return {
    jobId: job.jobId,
    status: job.status,
    format: job.format,
    tool: job.tool,
    target: job.target,
    fileName: job.fileName,
    ...(job.fileSizeBytes !== undefined ? { fileSizeBytes: job.fileSizeBytes } : {}),
    ...(job.error ? { error: job.error } : {}),
    createdAt: job.createdAt,
  };
}

export function enqueueReportJob(
  userId: string,
  input: ReportBuildInput,
  format: ReportFormat
): ReportJobStatus {
  pruneExpiredJobs();
  const jobId = `job_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const fileName = buildReportFileName(input.tool, input.target, format);
  const job: StoredReportJob = {
    jobId,
    userId,
    format,
    status: 'queued',
    tool: input.tool,
    target: input.target,
    fileName,
    mimeType:
      format === 'pdf'
        ? 'application/pdf'
        : format === 'csv'
        ? 'text/csv; charset=utf-8'
        : 'application/json; charset=utf-8',
    createdAt: new Date().toISOString(),
    expiresAtMs: Date.now() + JOB_TTL_MS,
  };
  jobs.set(jobId, job);

  setImmediate(async () => {
    const existing = jobs.get(jobId);
    if (!existing) return;
    existing.status = 'processing';
    try {
      const artifact = await generateReportArtifact(input, format);
      existing.buffer = artifact.buffer;
      existing.mimeType = artifact.mimeType;
      existing.fileName = artifact.fileName;
      existing.fileSizeBytes = artifact.buffer.byteLength;
      existing.status = 'completed';
    } catch (err) {
      existing.status = 'failed';
      existing.error = err instanceof Error ? err.message : 'Report generation failed.';
    }
  });

  return toPublicJobStatus(job);
}

export function getOwnedReportJobStatus(userId: string, jobId: string): ReportJobStatus | null {
  pruneExpiredJobs();
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId) return null;
  return toPublicJobStatus(job);
}

export function getOwnedReportJobDownload(
  userId: string,
  jobId: string
): { fileName: string; mimeType: string; buffer: Buffer } | null {
  pruneExpiredJobs();
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId || job.status !== 'completed' || !job.buffer) {
    return null;
  }
  return {
    fileName: job.fileName,
    mimeType: job.mimeType,
    buffer: job.buffer,
  };
}

export function deleteOwnedReportJob(userId: string, jobId: string): boolean {
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId) return false;
  return jobs.delete(jobId);
}

export function getReportEngineMetrics(): { activeJobs: number; completedJobsInMemory: number } {
  pruneExpiredJobs();
  let activeJobs = 0;
  let completedJobsInMemory = 0;
  for (const job of jobs.values()) {
    if (job.status === 'queued' || job.status === 'processing') {
      activeJobs += 1;
    } else if (job.status === 'completed') {
      completedJobsInMemory += 1;
    }
  }
  return { activeJobs, completedJobsInMemory };
}

