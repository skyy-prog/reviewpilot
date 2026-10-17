# ReviewPilot

A GitHub App that reviews pull requests with an LLM, posts inline comments, and shows history and feedback on a dashboard.

```
GitHub --webhook--> server --> jobs table (Postgres/Neon) --> worker --> Gemini
                                                                 |
                                         review on the PR  <-----+
dashboard (React) --> /api --> server --> Postgres
```

## Folders
| Folder | What |
|---|---|
| `backend/` | Express server (webhook + API) and the review worker, TypeScript |
| `frontend/` | React + Vite dashboard, TypeScript |
| `.github/workflows/ci.yml` | CI: typecheck, build, and Docker image build on every push |
| `docker-compose.yml` | Runs server, worker, and frontend together |

## Run without Docker (development)
1. `cd backend && npm install`, create `backend/.env` from `backend/.env.example`, then `npm run migrate`
2. Terminal 1: `cd backend && npm run server`
3. Terminal 2: `cd backend && npm run worker`
4. Terminal 3: `npx smee-client --url <your smee url> --target http://localhost:3000/webhook`
5. Terminal 4: `cd frontend && npm install && npm run dev`, then open http://localhost:5173

## Run with Docker
1. Copy your GitHub App private key to `backend/private-key.pem`
2. Make sure `backend/.env` is filled in
3. `docker compose up --build`  (dashboard at http://localhost:8080)
4. For local webhook testing also set `SMEE_URL` in a root `.env`, then run `docker compose --profile dev up --build`

Never commit `.env` or any `.pem` file. `.gitignore` already blocks them.

## CI
`.github/workflows/ci.yml` runs on every push and pull request to `main`:
backend typecheck and build, frontend build, then both Docker images are built (not pushed).
Auto-deploy to Azure is the next step.
