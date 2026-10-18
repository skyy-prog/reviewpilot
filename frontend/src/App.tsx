import { useCallback, useEffect, useState } from 'react';
import {
  UnauthorizedError,
  checkSession,
  login,
  logout,
  getReview,
  getReviews,
  getStats,
  sendFeedback,
  type Count,
  type Finding,
  type ReviewDetail,
  type ReviewRow,
  type Stats,
} from './api';

function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function Badge({ level }: { level: string }) {
  return <span className={`badge badge-${level}`}>{level}</span>;
}

function StatCard({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="card stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

function Bars({ title, data, colorFor }: { title: string; data: Count[]; colorFor?: (l: string) => string }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <div className="card">
      <h3>{title}</h3>
      {data.length === 0 && <p className="muted">No data yet</p>}
      {data.map((d) => (
        <div className="bar-row" key={d.label}>
          <span className="bar-label">{d.label}</span>
          <div className="bar-track">
            <div
              className="bar-fill"
              style={{ width: `${(d.count / max) * 100}%`, background: colorFor?.(d.label) }}
            />
          </div>
          <span className="bar-count">{d.count}</span>
        </div>
      ))}
    </div>
  );
}

function DayChart({ data }: { data: { day: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <div className="card">
      <h3>Reviews, last 14 days</h3>
      {data.length === 0 && <p className="muted">No reviews yet</p>}
      <div className="days">
        {data.map((d) => (
          <div className="day" key={d.day} title={`${d.day}: ${d.count}`}>
            <div className="day-bar" style={{ height: `${(d.count / max) * 100}%` }} />
            <span>{d.day.slice(5)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const severityColor = (l: string) =>
  l === 'high' ? 'var(--high)' : l === 'medium' ? 'var(--medium)' : 'var(--low)';

function FindingCard({
  f,
  onVote,
}: {
  f: Finding;
  onVote: (f: Finding, v: -1 | 0 | 1) => void;
}) {
  return (
    <div className="finding">
      <div className="finding-head">
        <Badge level={f.severity} />
        <span className="chip">{f.category}</span>
        <code>
          {f.file}:{f.line}
        </code>
      </div>
      <p>{f.comment}</p>
      {f.suggestion && <p className="suggestion">💡 {f.suggestion}</p>}
      <div className="votes">
        <button
          className={f.feedback === 1 ? 'vote active' : 'vote'}
          onClick={() => onVote(f, f.feedback === 1 ? 0 : 1)}
          aria-label="Helpful"
        >
          👍
        </button>
        <button
          className={f.feedback === -1 ? 'vote active' : 'vote'}
          onClick={() => onVote(f, f.feedback === -1 ? 0 : -1)}
          aria-label="Not helpful"
        >
          👎
        </button>
      </div>
    </div>
  );
}

function ReviewPanel({ id, onClose, onVoted }: { id: number; onClose: () => void; onVoted: () => void }) {
  const [review, setReview] = useState<ReviewDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setReview(null);
    getReview(id)
      .then(setReview)
      .catch((e: Error) => setError(e.message));
  }, [id]);

  async function vote(f: Finding, value: -1 | 0 | 1) {
    if (!review) return;
    // optimistic update, roll back on failure
    const prev = review;
    setReview({
      ...review,
      findings: review.findings.map((x) => (x.id === f.id ? { ...x, feedback: value === 0 ? null : value } : x)),
    });
    try {
      await sendFeedback(f.id, value);
      onVoted();
    } catch {
      setReview(prev);
    }
  }

  return (
    <aside className="panel">
      <button className="close" onClick={onClose}>
        ✕ Close
      </button>
      {error && <p className="error">{error}</p>}
      {!review && !error && <p className="muted">Loading…</p>}
      {review && (
        <>
          <h2>
            {review.repo} <span className="muted">#{review.pr_number}</span>
          </h2>
          <p>
            <Badge level={review.risk_level} /> <span className="muted">{timeAgo(review.created_at)}</span>
          </p>
          <p>{review.summary}</p>
          <a href={`https://github.com/${review.repo}/pull/${review.pr_number}`} target="_blank" rel="noreferrer">
            Open pull request on GitHub ↗
          </a>
          <h3>Findings ({review.findings.length})</h3>
          {review.findings.length === 0 && <p className="muted">No issues found. ✅</p>}
          {review.findings.map((f) => (
            <FindingCard key={f.id} f={f} onVote={vote} />
          ))}
        </>
      )}
    </aside>
  );
}

function Dashboard({ onLoggedOut }: { onLoggedOut: () => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([getStats(), getReviews()]);
      setStats(s);
      setReviews(r);
      setError('');
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        onLoggedOut();
        return;
      }
      setError((e as Error).message);
    }
  }, [onLoggedOut]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15000); // auto-refresh
    return () => clearInterval(t);
  }, [load]);

  const rated = stats ? stats.feedback.up + stats.feedback.down : 0;
  const helpful = stats && rated > 0 ? `${Math.round((stats.feedback.up / rated) * 100)}%` : '–';

  return (
    <div className={selected ? 'layout with-panel' : 'layout'}>
      <main>
        <header className="top">
          <div>
            <h1>ReviewPilot</h1>
            <p className="muted">Automated pull request reviews</p>
          </div>
          <button
            className="close"
            onClick={() => {
              void logout().then(onLoggedOut);
            }}
          >
            Log out
          </button>
        </header>

        {error && (
          <p className="error">
            Could not reach the API ({error}). Is the backend running on port 3000?
          </p>
        )}

        {stats && (
          <>
            <section className="grid stats">
              <StatCard label="Reviews" value={stats.reviews} hint={`${stats.repos} repo${stats.repos === 1 ? '' : 's'}`} />
              <StatCard label="Findings" value={stats.findings} />
              <StatCard label="High-risk PRs" value={stats.high_risk} />
              <StatCard label="Avg review time" value={`${(stats.avg_ms / 1000).toFixed(1)}s`} />
              <StatCard label="Helpful votes" value={helpful} hint={`${stats.feedback.up} 👍 · ${stats.feedback.down} 👎`} />
              <StatCard label="Failed jobs" value={stats.failed_jobs} />
            </section>

            <section className="grid charts">
              <Bars title="Findings by severity" data={stats.by_severity} colorFor={severityColor} />
              <Bars title="Findings by category" data={stats.by_category} />
              <DayChart data={stats.per_day} />
            </section>
          </>
        )}

        <section className="card">
          <h3>Recent reviews</h3>
          {reviews.length === 0 && !error && (
            <p className="muted">No reviews yet. Open a pull request on a repo where the app is installed.</p>
          )}
          <table>
            <thead>
              <tr>
                <th>Pull request</th>
                <th>Risk</th>
                <th>Findings</th>
                <th>Time</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {reviews.map((r) => (
                <tr key={r.id} className={r.id === selected ? 'row selected' : 'row'} onClick={() => setSelected(r.id)}>
                  <td>
                    {r.repo} <span className="muted">#{r.pr_number}</span>
                  </td>
                  <td>
                    <Badge level={r.risk_level} />
                  </td>
                  <td>{r.findings_count}</td>
                  <td>{(r.duration_ms / 1000).toFixed(1)}s</td>
                  <td className="muted">{timeAgo(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>

      {selected && <ReviewPanel id={selected} onClose={() => setSelected(null)} onVoted={() => void load()} />}
    </div>
  );
}

function LoginScreen({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(password);
      onSuccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={(e) => void submit(e)}>
        <h1>ReviewPilot</h1>
        <p className="muted">Enter the dashboard password.</p>
        <input
          type="password"
          autoFocus
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

export default function App() {
  // null = still checking, false = show login, true = show dashboard
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    checkSession()
      .then(setAuthed)
      .catch(() => setAuthed(false));
  }, []);

  const loggedOut = useCallback(() => setAuthed(false), []);

  if (authed === null) return null;
  if (!authed) return <LoginScreen onSuccess={() => setAuthed(true)} />;
  return <Dashboard onLoggedOut={loggedOut} />;
}
