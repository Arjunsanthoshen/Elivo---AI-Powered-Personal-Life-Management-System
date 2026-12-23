import { API_BASE_URL } from '@/lib/api-url';
import { supabase } from '@/lib/supabase';

export const processingStages = [
  'uploaded', 'extracting', 'extraction_failed', 'text_ready', 'analyzing',
  'analysis_failed', 'analysis_blocked', 'completed', 'health_workflow', 'health_processing',
] as const;
export type ProcessingStage = typeof processingStages[number];
export type ProcessingState = {
  stage: ProcessingStage;
  reason?: string;
  error?: string;
  documentType?: string;
  queued?: boolean;
  needsReview?: boolean;
  expiryDate?: string;
  checkedAt?: number;
};
export type SearchMatch = { document_id: string; matched_fields: string[] };

const activeStages: ProcessingStage[] = ['extracting', 'analyzing', 'health_processing'];
export const isProcessing = (stage?: ProcessingStage) => stage !== undefined && activeStages.includes(stage);

export function processingLabel(stage: ProcessingStage) {
  return ({
    uploaded: 'Uploaded · awaiting text extraction',
    extracting: 'Extracting text…',
    extraction_failed: 'Text extraction failed',
    text_ready: 'Text extracted · awaiting analysis',
    analyzing: 'Analyzing extracted text…',
    analysis_failed: 'Analysis failed',
    analysis_blocked: 'Text extracted · analysis unavailable',
    completed: 'Extracted information ready',
    health_workflow: 'Health extraction workflow',
    health_processing: 'Health report processing…',
  })[stage];
}

export type VaultRowStatus = {
  label: string;
  tone: 'info' | 'warning' | 'error' | 'muted';
  active?: boolean;
};

/**
 * Return a Vault row status indicator ONLY when actionable or in progress.
 * Completed/verified documents with nothing pending return undefined to keep
 * rows clean and uncluttered.
 */
export function vaultRowStatus(
  processingStatus: string | undefined,
  state?: ProcessingState & { running?: boolean },
): VaultRowStatus | undefined {
  if (state?.error || state?.stage === 'extraction_failed' || state?.stage === 'analysis_failed' || processingStatus === 'failed') {
    return { label: 'Failed', tone: 'error' };
  }
  if (state?.stage === 'analysis_blocked') {
    return { label: 'Needs attention', tone: 'warning' };
  }
  if (state?.queued && !state.running) {
    return { label: 'Queued', tone: 'muted' };
  }
  if (state?.running || isProcessing(state?.stage) || processingStatus === 'processing') {
    const label = state?.stage === 'analyzing'
      ? 'Analysing…'
      : state?.stage === 'extracting'
        ? 'Extracting text…'
        : state?.stage === 'health_processing'
          ? 'Processing…'
          : 'Analysing…';
    return { label, tone: 'info', active: true };
  }
  if (state?.stage === 'uploaded' || processingStatus === 'uploaded') {
    return { label: 'Uploading…', tone: 'muted' };
  }
  if (state?.stage === 'text_ready') {
    return { label: 'Analysing…', tone: 'info' };
  }
  if (state?.stage === 'completed' && state.needsReview) {
    return { label: 'Needs review', tone: 'warning' };
  }
  return undefined;
}

export function processingMessage(state: ProcessingState) {
  if (state.error) return state.error;
  if (state.stage === 'analysis_blocked' && state.reason === 'input_limit') return 'Text is saved. This document exceeds the analysis limit. Split it into smaller files to analyze them.';
  if (state.stage === 'analysis_blocked') return 'Text is saved privately. Check that the backend is running the current version.';
  if (state.stage === 'extraction_failed') return 'Text extraction could not finish. Your uploaded file is still available.';
  if (state.stage === 'analysis_failed') return 'Structured analysis could not finish. Extracted text is saved and can be retried.';
  if (state.stage === 'health_workflow') return 'This report belongs to the existing health measurement workflow.';
  return undefined;
}

class ProcessingRequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request(userId: string, id: string, action: 'processing' | 'extract' | 'analyze', signal: AbortSignal, reprocess = false) {
  const session = async (refresh = false) => {
    const result = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
    if (result.error || result.data.session?.user.id !== userId) throw new ProcessingRequestError(401, 'Sign in to the owning account and retry.');
    return result.data.session.access_token;
  };
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort);
  if (signal.aborted) controller.abort();
  const timeout = setTimeout(abort, action === 'processing' ? 20_000 : 300_000);
  const send = (token: string) => fetch(`${API_BASE_URL}/api/documents/${encodeURIComponent(id)}/${action}${action === 'analyze' && reprocess ? '?reprocess=true' : ''}`, {
    method: action === 'processing' ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-Elivo-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC' }, signal: controller.signal,
  });
  try {
    let response = await send(await session());
    if (response.status === 401) response = await send(await session(true));
    if (!response.ok) {
      const message = response.status === 401 ? 'Your session expired. Sign in and retry.'
        : response.status === 404 ? 'Document or processing endpoint unavailable. Check the backend and retry.'
        : 'Processing could not finish. Check the backend and retry.';
      throw new ProcessingRequestError(response.status, message);
    }
    const body = await response.json();
    if (body?.document_id !== id) throw new ProcessingRequestError(0, 'The backend returned an unexpected response. Retry.');
    return body;
  } catch (error) {
    if (error instanceof ProcessingRequestError) throw error;
    throw new ProcessingRequestError(0, 'Couldn’t reach the processing backend. Check your connection and retry.');
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}

export async function getProcessingState(userId: string, id: string, signal: AbortSignal): Promise<ProcessingState> {
  const body = await request(userId, id, 'processing', signal);
  if (!processingStages.includes(body.stage)) throw new Error('The backend returned an unknown processing stage.');
  return {
    stage: body.stage,
    reason: body.reason,
    ...(typeof body.document_type === 'string' && { documentType: body.document_type }),
    ...(typeof body.needs_review === 'boolean' && { needsReview: body.needs_review }),
    ...(typeof body.expiry_date === 'string' && { expiryDate: body.expiry_date }),
    checkedAt: Date.now(),
  };
}

export async function searchDocuments(
  userId: string,
  query: string,
  signal: AbortSignal,
  options?: { familyProfileId?: string; category?: string },
): Promise<SearchMatch[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const getToken = async (refresh = false) => {
    const result = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
    if (result.error || result.data.session?.user.id !== userId) {
      throw new ProcessingRequestError(401, 'Sign in to the owning account and retry.');
    }
    return result.data.session.access_token;
  };
  const params = new URLSearchParams({ q: trimmed });
  if (options?.familyProfileId) params.set('family_profile_id', options.familyProfileId);
  if (options?.category && options.category !== 'All') params.set('category', options.category);

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort);
  if (signal.aborted) controller.abort();
  const timeout = setTimeout(abort, 15_000);
  const send = (token: string) => fetch(`${API_BASE_URL}/api/documents/search?${params.toString()}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: controller.signal,
  });
  try {
    let response = await send(await getToken());
    if (response.status === 401) response = await send(await getToken(true));
    if (!response.ok) throw new ProcessingRequestError(response.status, 'Couldn’t search documents.');
    const body = await response.json();
    if (!Array.isArray(body?.matches)) return [];
    return body.matches.filter((item: unknown): item is SearchMatch =>
      Boolean(item && typeof item === 'object' && typeof (item as SearchMatch).document_id === 'string'),
    );
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}

export async function processDocument(
  userId: string, id: string, signal: AbortSignal, update: (state: ProcessingState) => void,
  pause = () => new Promise<void>(resolve => setTimeout(resolve, 2000)),
  reprocess = false,
) {
  let current: ProcessingState = { stage: 'uploaded' };
  let attemptedExtract = false, attemptedAnalysis = false;
  const deadline = Date.now() + 5 * 60_000;
  const report = (state: ProcessingState) => { current = state; if (!signal.aborted) update(state); };
  try {
    while (!signal.aborted && Date.now() < deadline) {
      report(await getProcessingState(userId, id, signal));
      if (signal.aborted) return;
      if (isProcessing(current.stage)) { await pause(); continue; }
      if ((current.stage === 'uploaded' || current.stage === 'extraction_failed') && !attemptedExtract) {
        attemptedExtract = true;
        report({stage: 'extracting'});
        await request(userId, id, 'extract', signal);
        continue;
      }
      if ((current.stage === 'text_ready' || current.stage === 'analysis_failed' || (reprocess && current.stage === 'completed')) && !attemptedAnalysis) {
        attemptedAnalysis = true;
        report({stage: 'analyzing'});
        await request(userId, id, 'analyze', signal, reprocess);
        continue;
      }
      return;
    }
    if (!signal.aborted) report({ ...current, error: 'Processing is taking longer than expected. Check status again.' });
  } catch (error) {
    if (signal.aborted) return;
    // A request may have committed before the connection failed. Reconcile
    // against the backend before showing a retry, without issuing another POST.
    try { report(await getProcessingState(userId, id, signal)); } catch { /* retain last known stage */ }
    if (reprocess || (current.stage !== 'completed' && current.stage !== 'analysis_blocked')) {
      report({ ...current, error: error instanceof Error ? error.message : 'Processing failed. Retry.' });
    }
  }
}
