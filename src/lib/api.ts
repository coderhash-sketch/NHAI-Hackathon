import type {
  AuditEventItem,
  AuthUser,
  DocumentItem,
  EvaluationHistoryItem,
  EvaluationState,
  FindingItem,
  NeedsHumanResponse,
  ProjectCompletenessReport,
  ProjectDiagnosticsReport,
  ProjectEntityItem,
  ProjectRuleResultsResponse,
  ProjectSummary,
  RealDataClassification,
  ReviewDecisionType,
  RulePackResponse,
  UserRole,
  VersionComparisonResult,
} from './types';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly data?: unknown;
  constructor(status: number, code: string, message: string, data?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

function looksLikeHtml(contentType: string, rawText: string): boolean {
  if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
    return true;
  }
  const trimmed = rawText.trimStart();
  return /^<!doctype\b/i.test(trimmed) || /^<html\b/i.test(trimmed) || /^<head\b/i.test(trimmed);
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || {});
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (init?.body instanceof FormData) {
    headers.delete('Content-Type');
  } else if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const url = `/api/v1${path}`;
  const method = (init?.method || 'GET').toUpperCase();
  const res = await fetch(url, {
    ...init,
    headers,
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  if (looksLikeHtml(contentType, rawText)) {
    if (res.status === 413) {
      throw new ApiError(
        413,
        'UPLOAD_TOO_LARGE',
        'Upload rejected: file exceeds the server or proxy request size limit (HTTP 413).'
      );
    }

    const message =
      res.status >= 500
        ? `Server returned an HTML error page instead of JSON (HTTP ${res.status}).`
        : `Unexpected HTML response from API endpoint ${url} (HTTP ${res.status}). The backend route may be missing or intercepted by the web app fallback.`;
    throw new ApiError(res.status || 502, 'INVALID_API_RESPONSE', message);
  }

  if (!rawText.trim()) {
    if (res.ok && res.status === 204) {
      return undefined as T;
    }
    throw new ApiError(
      res.status || 500,
      res.ok ? 'EMPTY_RESPONSE' : 'HTTP_ERROR',
      res.ok
        ? 'Server returned an empty response when JSON was expected.'
        : `Request failed (${res.status}) with an empty response.`
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ApiError(
      res.status || 500,
      'INVALID_JSON_RESPONSE',
      res.ok
        ? `Server returned non-JSON content (${contentType || 'unknown content-type'}).`
        : `Request failed (${res.status}): ${rawText.slice(0, 200).trim()}`
    );
  }

  if (!res.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const errObj =
      obj?.error && typeof obj.error === 'object' ? (obj.error as Record<string, unknown>) : null;
    const code =
      (typeof errObj?.code === 'string' && errObj.code) ||
      (typeof obj?.code === 'string' && obj.code) ||
      'HTTP_ERROR';
    const message =
      (typeof errObj?.message === 'string' && errObj.message) ||
      (typeof obj?.message === 'string' && obj.message) ||
      `Request failed (${res.status})`;

    throw new ApiError(res.status, code, message, parsed);
  }

  return parsed as T;
}

export async function apiFetchBlob(path: string): Promise<Blob> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const url = `/api/v1${path}`;
  const res = await fetch(url, { headers });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  if (!res.ok || contentType.includes('text/html')) {
    const rawText = await res.text();
    if (contentType.includes('application/json')) {
      try {
        const parsed = JSON.parse(rawText) as { error?: { code?: string; message?: string } };
        throw new ApiError(
          res.status || 500,
          parsed.error?.code || 'FETCH_FAILED',
          parsed.error?.message || `Failed to load source artifact (${res.status})`
        );
      } catch (err) {
        if (err instanceof ApiError) throw err;
      }
    }
    throw new ApiError(
      res.status || 502,
      'FETCH_FAILED',
      contentType.includes('text/html')
        ? `Source endpoint ${url} returned HTML instead of a document file.`
        : `Failed to load source artifact (${res.status})`
    );
  }
  return res.blob();
}

export const api = {
  health: () => apiFetch<{ status: string; version: string }>('/health'),
  authStatus: () =>
    apiFetch<{ demo_mode: boolean; admin_claimed: boolean; llm_enabled: boolean }>('/auth/status'),
  setupAdmin: (password: string) =>
    apiFetch<{ access_token: string; user: AuthUser }>('/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  login: (email: string, password: string) =>
    apiFetch<{ access_token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  enterDemo: (role: UserRole) =>
    apiFetch<{ access_token: string; user: AuthUser }>('/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
  me: () => apiFetch<{ user: AuthUser }>('/auth/me'),

  listProjects: () => apiFetch<{ projects: ProjectSummary[] }>('/projects'),
  createProject: (body: {
    name: string;
    project_code: string;
    highway_name?: string;
    start_chainage_m?: number;
    end_chainage_m?: number;
  }) =>
    apiFetch<ProjectSummary>('/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getProject: (projectId: string) => apiFetch<ProjectSummary>(`/projects/${projectId}`),
  clearSyntheticDocuments: (projectId: string) =>
    apiFetch<{ removed_documents: number; remaining_documents: number }>(
      `/projects/${projectId}/clear-synthetic`,
      { method: 'POST' }
    ),

  listDocuments: (projectId: string) =>
    apiFetch<{ documents: DocumentItem[]; warnings: string[] }>(`/projects/${projectId}/documents`),
  uploadDocuments: (projectId: string, files: File[], versionTag?: string) => {
    const fd = new FormData();
    if (versionTag && versionTag.trim()) {
      fd.append('version_tag', versionTag.trim());
    }
    for (const f of files) fd.append('files', f);
    return apiFetch<{
      results: Array<{
        status: 'uploaded' | 'duplicate_warning' | 'rejected';
        filename: string;
        document?: DocumentItem;
        warning?: string;
        error?: { code: string; message: string };
      }>;
      warnings: string[];
    }>(`/projects/${projectId}/documents`, {
      method: 'POST',
      body: fd,
    });
  },
  updateDocumentClassification: (
    documentId: string,
    body: { document_type: string; version_tag?: string | null }
  ) =>
    apiFetch<{ document: DocumentItem }>(`/documents/${documentId}/classification`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  reprocessDocument: (documentId: string) =>
    apiFetch<{ document: DocumentItem }>(`/documents/${documentId}/reprocess`, {
      method: 'POST',
    }),
  getCompleteness: (projectId: string) =>
    apiFetch<ProjectCompletenessReport>(`/projects/${projectId}/completeness`),
  compareVersions: (projectId: string, baseline?: string, target?: string) => {
    const qs = new URLSearchParams();
    if (baseline) qs.set('baseline', baseline);
    if (target) qs.set('target', target);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<VersionComparisonResult>(`/projects/${projectId}/version-compare${suffix}`);
  },
  getDiagnostics: (projectId: string) =>
    apiFetch<ProjectDiagnosticsReport>(`/projects/${projectId}/diagnostics`),

  getSheetPreview: (documentId: string, sheetName?: string) =>
    apiFetch<{
      document_id: string;
      filename: string;
      sheet_names: string[];
      active_sheet: string;
      merges?: string[];
      rows: Array<{
        row_number: number;
        cells: Array<{
          address: string;
          col: number;
          value: string;
          formula?: string | null;
          numFmt?: string | null;
          mergedRange?: string | null;
        }>;
      }>;
    }>(
      `/documents/${documentId}/source?preview=sheet${
        sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''
      }`
    ),

  getTextPreview: (documentId: string) =>
    apiFetch<{
      document_id: string;
      filename: string;
      mime_type: string;
      total_pages: number;
      note: string | null;
      lines: Array<{ page_number: number; text: string }>;
    }>(`/documents/${documentId}/source?preview=text`),

  startRun: (projectId: string) =>
    apiFetch<{ run_id: string; status: string; stages: string[]; run: ProjectSummary['latest_run'] }>(
      `/projects/${projectId}/runs`,
      { method: 'POST', body: JSON.stringify({ rule_pack: 'nh753b', rule_pack_version: '1.1.0' }) }
    ),
  loadSyntheticDemo: (projectId: string) =>
    apiFetch<{ run: ProjectSummary['latest_run'] }>(`/projects/${projectId}/synthetic-demo`, {
      method: 'POST',
    }),

  listFindings: (projectId: string, params: Record<string, string>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v) qs.set(k, v);
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ run_id: string | null; findings: FindingItem[] }>(
      `/projects/${projectId}/findings${suffix}`
    );
  },
  getFinding: (findingId: string) => apiFetch<FindingItem>(`/findings/${findingId}`),

  submitReview: (
    findingId: string,
    body: {
      decision: ReviewDecisionType;
      comment: string;
      decision_reason?: string;
      edited_fields?: Record<string, unknown>;
    }
  ) =>
    apiFetch<{ review_id: string; finding: FindingItem }>(`/findings/${findingId}/reviews`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  classifyFindingRealData: (
    findingId: string,
    body: { classification: RealDataClassification; note?: string }
  ) =>
    apiFetch<{ finding: FindingItem }>(`/findings/${findingId}/classification`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getNeedsHuman: (projectId: string) =>
    apiFetch<NeedsHumanResponse>(`/projects/${projectId}/needs-human`),
  getProjectRuleResults: (projectId: string, runId?: string) =>
    apiFetch<ProjectRuleResultsResponse>(
      `/projects/${projectId}/rule-results${runId ? `?run_id=${encodeURIComponent(runId)}` : ''}`
    ),
  listEntities: (projectId: string) =>
    apiFetch<{ entities: ProjectEntityItem[] }>(`/projects/${projectId}/entities`),
  verifyRuleResult: (
    resultId: string,
    body: { note: string; verified_status: 'manually_verified' | 'flagged_for_follow_up' }
  ) =>
    apiFetch(`/rule-results/${resultId}/verify`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  resolveEntityLink: (linkId: string, body: { action: 'confirm' | 'reject'; note: string }) =>
    apiFetch(`/entity-links/${linkId}/resolve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listAuditEvents: (projectId: string) =>
    apiFetch<{ audit_events: AuditEventItem[] }>(`/projects/${projectId}/audit-events`),
  listRules: () => apiFetch<RulePackResponse>('/rules'),

  createExport: (
    projectId: string,
    body: { run_id?: string; format: 'pdf' | 'csv' | 'json'; include_needs_human: boolean }
  ) =>
    apiFetch<{ export_id: string; filename: string; format: string; created_at: string }>(
      `/projects/${projectId}/exports`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  getEvaluation: (projectId: string) =>
    apiFetch<EvaluationState>(`/projects/${projectId}/evaluation`),
  runEvaluation: (projectId: string) =>
    apiFetch<{ id: string; metrics: EvaluationState['metrics'] }>(
      `/projects/${projectId}/evaluation/run`,
      { method: 'POST' }
    ),
  getEvaluationHistory: (projectId: string) =>
    apiFetch<{ history: EvaluationHistoryItem[] }>(`/projects/${projectId}/evaluation/history`),
  exportEvaluationReport: (projectId: string, format: 'pdf' | 'csv') =>
    apiFetch<{ export_id: string; filename: string; format: string; created_at: string }>(
      `/projects/${projectId}/evaluation/export`,
      { method: 'POST', body: JSON.stringify({ format }) }
    ),
};
