export interface Count {
  label: string;
  count: number;
}

export interface Stats {
  reviews: number;
  findings: number;
  high_risk: number;
  repos: number;
  avg_ms: number;
  failed_jobs: number;
  by_severity: Count[];
  by_category: Count[];
  per_day: { day: string; count: number }[];
  feedback: { up: number; down: number };
}

export interface ReviewRow {
  id: number;
  repo: string;
  pr_number: number;
  head_sha: string;
  summary: string;
  risk_level: 'low' | 'medium' | 'high';
  duration_ms: number;
  created_at: string;
  findings_count: number;
}

export interface Finding {
  id: number;
  file: string;
  line: number;
  severity: 'low' | 'medium' | 'high';
  category: string;
  comment: string;
  suggestion: string;
  feedback: number | null;
}

export interface ReviewDetail extends Omit<ReviewRow, 'findings_count'> {
  findings: Finding[];
}

// Thrown on 401 so the app can show the login screen again.
export class UnauthorizedError extends Error {
  constructor() {
    super('Unauthorized');
  }
}

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (res.status === 401) throw new UnauthorizedError();
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json() as Promise<T>;
}

export const getStats = () => get<Stats>('/api/stats');
export const getReviews = () => get<ReviewRow[]>('/api/reviews');
export const getReview = (id: number) => get<ReviewDetail>(`/api/reviews/${id}`);

export async function sendFeedback(findingId: number, value: -1 | 0 | 1): Promise<void> {
  const res = await fetch(`/api/findings/${findingId}/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
  });
  if (res.status === 401) throw new UnauthorizedError();
  if (!res.ok) throw new Error('Could not save feedback');
}

export async function checkSession(): Promise<boolean> {
  const res = await fetch('/api/me');
  if (!res.ok) return false;
  return ((await res.json()) as { authenticated: boolean }).authenticated;
}

export async function login(password: string): Promise<void> {
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (res.ok) return;
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(body.error || 'Login failed');
}

export async function logout(): Promise<void> {
  await fetch('/api/logout', { method: 'POST' });
}
