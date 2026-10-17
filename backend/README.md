# ReviewPilot (backend, TypeScript)

A GitHub App that reviews pull requests with an LLM and posts inline comments.

```
GitHub --webhook--> server.ts --> jobs table (Postgres) --> worker.ts --> Gemini
                                                              |
                                      GitHub PR review  <-----+
```

## Setup
1. `npm install`
2. Copy `.env.example` to `.env` and fill it in
3. `npm run migrate`  (creates the tables)
4. Terminal 1: `npm run server`
5. Terminal 2: `npm run worker`
6. Terminal 3: `npx smee-client --url https://smee.io/YOUR_CHANNEL --target http://localhost:3000/webhook`
7. Open a PR on a repo where the app is installed

Check types any time with `npm run typecheck`.

## Files
| File | Job |
|---|---|
| src/server.ts | Receives webhooks, verifies signature, queues a job |
| src/worker.ts | Claims jobs, fetches diff, calls LLM, posts review |
| src/github.ts | App auth and GitHub API calls (Octokit) |
| src/diff.ts | Filters noise files, maps diff lines to line numbers |
| src/llm.ts | Prompt, Gemini call, JSON validation (zod) |
| src/notify.ts | Optional Telegram message |
| db/schema.sql | jobs, reviews, findings tables |
