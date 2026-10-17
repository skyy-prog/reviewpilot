import yaml from 'js-yaml';
import { config, requireEnv } from './config.js';

requireEnv('APP_ID', 'DATABASE_URL', 'GEMINI_API_KEY');
const { db } = await import('./db.js');
const { getInstallationClient, listPullFiles, readRepoFile, getPull, postReview } = await import('./github.js');
const { shouldReview, annotatePatch } = await import('./diff.js');
const { reviewWithLLM } = await import('./llm.js');
const { notify } = await import('./notify.js');

import type { Octokit } from './github.js';
import type { Finding } from './llm.js';

interface Job {
  id: number;
  installation_id: string;
  repo: string;
  pr_number: number;
  head_sha: string;
  attempts: number;
}

interface RepoConfig {
  ignore?: string[];
  focus?: string[];
}

const MAX_ATTEMPTS = 3;
const POLL_MS = 3000;

// Atomically claim one job. SKIP LOCKED means two workers never take the same row.
async function claimJob(): Promise<Job | undefined> {
  const { rows } = await db.query<Job>(`
    UPDATE jobs SET status = 'running', attempts = attempts + 1
    WHERE id = (
      SELECT id FROM jobs
      WHERE status = 'queued' AND run_after <= now()
      ORDER BY id
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *`);
  return rows[0];
}

async function loadRepoConfig(octokit: Octokit, owner: string, repo: string, ref: string): Promise<RepoConfig> {
  try {
    const text = await readRepoFile(octokit, owner, repo, '.reviewpilot.yml', ref);
    return text ? ((yaml.load(text) as RepoConfig) || {}) : {};
  } catch (e) {
    console.warn('Could not read .reviewpilot.yml:', (e as Error).message);
    return {};
  }
}

const icon = { low: '🟢', medium: '🟡', high: '🔴' } as const;

function formatFinding(f: Finding): string {
  return (
    `${icon[f.severity]} **${f.category}** (${f.severity}): ${f.comment}` +
    (f.suggestion ? `\n\n💡 ${f.suggestion}` : '')
  );
}

async function processJob(job: Job): Promise<void> {
  const started = Date.now();
  const [owner, repo] = job.repo.split('/');
  const octokit = await getInstallationClient(job.installation_id);

  const pr = await getPull(octokit, owner, repo, job.pr_number);
  if (pr.state !== 'open') return console.log(`PR #${job.pr_number} is not open, skipping`);
  if (pr.head.sha !== job.head_sha) return console.log(`PR #${job.pr_number} has a newer commit, skipping`);

  const repoConfig = await loadRepoConfig(octokit, owner, repo, job.head_sha);

  // 1. Fetch + filter the diff
  const allFiles = await listPullFiles(octokit, owner, repo, job.pr_number);
  const reviewable = allFiles
    .filter((f) => shouldReview(f, repoConfig.ignore || []))
    .slice(0, config.maxFiles)
    .map((f) => ({ filename: f.filename, ...annotatePatch(f.patch as string) }));

  if (reviewable.length === 0) {
    console.log(`PR #${job.pr_number}: nothing reviewable`);
    return;
  }

  // 2. Ask the LLM
  const result = await reviewWithLLM({
    title: pr.title,
    description: pr.body,
    files: reviewable,
    focus: repoConfig.focus || [],
  });

  // 3. Keep only findings that point at lines GitHub will accept
  const byFile = new Map(reviewable.map((f) => [f.filename, f.commentable]));
  const inline: Finding[] = [];
  const leftovers: Finding[] = [];
  for (const f of result.findings.slice(0, config.maxFindings)) {
    if (byFile.get(f.file)?.has(f.line)) inline.push(f);
    else leftovers.push(f);
  }

  let body = `## ReviewPilot summary\n\n${result.summary}\n\n**Risk level:** ${icon[result.risk_level]} ${result.risk_level}`;
  if (result.findings.length === 0) body += '\n\n✅ No issues found.';
  if (leftovers.length) {
    body +=
      '\n\n### Other notes\n' +
      leftovers.map((f) => `- \`${f.file}:${f.line}\` ${formatFinding(f)}`).join('\n');
  }
  body += '\n\n<sub>Automated review. It can be wrong, so use your judgment.</sub>';

  // 4. Post to GitHub
  await postReview(octokit, {
    owner,
    repo,
    pull_number: job.pr_number,
    commit_id: job.head_sha,
    body,
    comments: inline.map((f) => ({ path: f.file, line: f.line, side: 'RIGHT' as const, body: formatFinding(f) })),
  });

  // 5. Save to DB (dashboard later)
  const review = await db.query<{ id: number }>(
    `INSERT INTO reviews (repo, pr_number, head_sha, summary, risk_level, duration_ms)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (repo, pr_number, head_sha) DO UPDATE SET summary = EXCLUDED.summary
     RETURNING id`,
    [job.repo, job.pr_number, job.head_sha, result.summary, result.risk_level, Date.now() - started]
  );
  for (const f of result.findings) {
    await db.query(
      `INSERT INTO findings (review_id, file, line, severity, category, comment, suggestion)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [review.rows[0].id, f.file, f.line, f.severity, f.category, f.comment, f.suggestion]
    );
  }

  await notify(
    `ReviewPilot reviewed ${job.repo}#${job.pr_number}: ${result.findings.length} findings (${result.risk_level} risk)`
  );
  console.log(`PR #${job.pr_number}: review posted (${result.findings.length} findings)`);
}

async function tick(): Promise<boolean> {
  const job = await claimJob();
  if (!job) return false;

  try {
    await processJob(job);
    await db.query(`UPDATE jobs SET status = 'done' WHERE id = $1`, [job.id]);
  } catch (e) {
    const err = e as Error & { retryable?: boolean };
    console.error(`Job ${job.id} failed:`, err.message);
    const retry = err.retryable !== false && job.attempts < MAX_ATTEMPTS;
    // exponential backoff: 30s, 2m, 8m...
    const delaySec = 30 * 4 ** (job.attempts - 1);
    await db.query(
      `UPDATE jobs SET status = $2, last_error = $3, run_after = now() + ($4 || ' seconds')::interval WHERE id = $1`,
      [job.id, retry ? 'queued' : 'failed', err.message.slice(0, 500), String(delaySec)]
    );
  }
  return true;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log('ReviewPilot worker started');
while (true) {
  try {
    const worked = await tick();
    if (!worked) await sleep(POLL_MS);
  } catch (e) {
    console.error('Worker loop error:', (e as Error).message);
    await sleep(POLL_MS);
  }
}
