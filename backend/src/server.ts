import crypto from 'crypto';
import express from 'express';
import { config, requireEnv } from './config.js';
import { api } from './api.js';
requireEnv('WEBHOOK_SECRET', 'DATABASE_URL');
const { db } = await import('./db.js');

const app = express();
// Dashboard API (JSON). The webhook route below uses its own raw-body parser.
app.use('/api', express.json(), api);
app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

// IMPORTANT: raw body is needed to verify GitHub's HMAC signature.
app.post('/webhook', express.raw({ type: 'application/json', limit: '5mb' }), async (req, res) => {
  const signature = req.get('x-hub-signature-256') || '';
  const expected =
    'sha256=' + crypto.createHmac('sha256', config.webhookSecret).update(req.body).digest('hex');

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).send('Invalid signature');
    return;
  }

  const event = req.get('x-github-event');
  const payload = JSON.parse((req.body as Buffer).toString('utf8'));

  try {
    if (event === 'pull_request') {
      const reviewable = ['opened', 'synchronize', 'reopened', 'ready_for_review'];
      const pr = payload.pull_request;

      if (reviewable.includes(payload.action) && !pr.draft) {
        // UNIQUE(repo, pr_number, head_sha) makes GitHub retries harmless.
        const r = await db.query(
          `INSERT INTO jobs (installation_id, repo, pr_number, head_sha)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (repo, pr_number, head_sha) DO NOTHING`,
          [payload.installation.id, payload.repository.full_name, pr.number, pr.head.sha]
        );
        console.log(
          `PR #${pr.number} ${payload.action} on ${payload.repository.full_name} -> ` +
            (r.rowCount ? 'job queued' : 'duplicate, skipped')
        );
      }
    } else if (event === 'ping') {
      console.log('Ping received from GitHub. Webhook is connected.');
    }
  } catch (e) {
    console.error('Webhook handling failed:', e);
    res.sendStatus(500); // GitHub can redeliver
    return;
  }

  res.sendStatus(200); // reply fast; the worker does the slow part
});

app.listen(config.port, () => console.log(`ReviewPilot server listening on :${config.port}`));
