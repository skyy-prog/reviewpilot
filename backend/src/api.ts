import { Router } from 'express';
import type { Request, Response } from 'express';
import { db } from './db.js';

// Read-only dashboard API, plus the 👍/👎 feedback endpoint.
// Protected by requireAuth (see server.ts): every route here needs a valid login cookie.
export const api = Router();

type Handler = (req: Request, res: Response) => Promise<void>;

function safe(fn: Handler): Handler {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      console.error('API error:', (e as Error).message);
      res.status(500).json({ error: 'Internal error' });
    }
  };
}

api.get(
  '/stats',
  safe(async (_req, res) => {
    const [totals, bySeverity, byCategory, perDay, feedback] = await Promise.all([
      db.query(`
        SELECT
          (SELECT count(*) FROM reviews)::int AS reviews,
          (SELECT count(*) FROM findings)::int AS findings,
          (SELECT count(*) FROM reviews WHERE risk_level = 'high')::int AS high_risk,
          (SELECT count(DISTINCT repo) FROM reviews)::int AS repos,
          COALESCE((SELECT avg(duration_ms) FROM reviews), 0)::int AS avg_ms,
          (SELECT count(*) FROM jobs WHERE status = 'failed')::int AS failed_jobs`),
      db.query(`SELECT severity AS label, count(*)::int AS count FROM findings GROUP BY severity`),
      db.query(`SELECT category AS label, count(*)::int AS count FROM findings
                GROUP BY category ORDER BY count DESC LIMIT 8`),
      db.query(`SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS count
                FROM reviews WHERE created_at > now() - interval '14 days'
                GROUP BY 1 ORDER BY 1`),
      db.query(`SELECT
                  count(*) FILTER (WHERE feedback = 1)::int AS up,
                  count(*) FILTER (WHERE feedback = -1)::int AS down
                FROM findings`),
    ]);

    res.json({
      ...totals.rows[0],
      by_severity: bySeverity.rows,
      by_category: byCategory.rows,
      per_day: perDay.rows,
      feedback: feedback.rows[0],
    });
  })
);

api.get(
  '/reviews',
  safe(async (_req, res) => {
    const { rows } = await db.query(`
      SELECT r.id::int AS id, r.repo, r.pr_number, r.head_sha, r.summary, r.risk_level,
             r.duration_ms, r.created_at,
             (SELECT count(*) FROM findings f WHERE f.review_id = r.id)::int AS findings_count
      FROM reviews r
      ORDER BY r.created_at DESC
      LIMIT 50`);
    res.json(rows);
  })
);

api.get(
  '/reviews/:id',
  safe(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Bad id' });
      return;
    }
    const review = await db.query(
      `SELECT id::int AS id, repo, pr_number, head_sha, summary, risk_level, duration_ms, created_at
       FROM reviews WHERE id = $1`,
      [id]
    );
    if (!review.rows[0]) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const findings = await db.query(
      `SELECT id::int AS id, file, line, severity, category, comment, suggestion, feedback
       FROM findings WHERE review_id = $1
       ORDER BY CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, file, line`,
      [id]
    );
    res.json({ ...review.rows[0], findings: findings.rows });
  })
);

// Body: { "value": 1 | -1 | 0 }   (0 clears the vote)
api.post(
  '/findings/:id/feedback',
  safe(async (req, res) => {
    const id = Number(req.params.id);
    const value = Number(req.body?.value);
    if (!Number.isInteger(id) || ![-1, 0, 1].includes(value)) {
      res.status(400).json({ error: 'Bad request' });
      return;
    }
    const r = await db.query(`UPDATE findings SET feedback = NULLIF($1, 0) WHERE id = $2`, [value, id]);
    res.json({ ok: r.rowCount === 1 });
  })
);
