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

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url);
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
  if (!res.ok) throw new Error('Could not save feedback');
}
