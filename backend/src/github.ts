import { App, Octokit as OctokitClient } from 'octokit';
import { config } from './config.js';

export type Octokit = InstanceType<typeof OctokitClient>;

export interface PullFile {
  filename: string;
  status: string;
  patch?: string;
}

let app: App | undefined;
function getApp(): App {
  if (!app) app = new App({ appId: config.appId, privateKey: config.privateKey, Octokit: OctokitClient });
  return app;
}

// Returns an Octokit client authenticated as the app's installation on a repo.
export async function getInstallationClient(installationId: number | string): Promise<Octokit> {
  return getApp().getInstallationOctokit(Number(installationId));
}

// Fetch all changed files of a PR (handles pagination).
export async function listPullFiles(
  octokit: Octokit,
  owner: string,
  repo: string,
  pull_number: number
): Promise<PullFile[]> {
  return octokit.paginate(octokit.rest.pulls.listFiles, {
    owner,
    repo,
    pull_number,
    per_page: 100,
  }) as Promise<PullFile[]>;
}

// Read an optional file from the repo (e.g. .reviewpilot.yml). Returns null if missing.
export async function readRepoFile(
  octokit: Octokit,
  owner: string,
  repo: string,
  path: string,
  ref: string
): Promise<string | null> {
  try {
    const { data } = await octokit.rest.repos.getContent({ owner, repo, path, ref });
    if (Array.isArray(data) || !('content' in data) || !data.content) return null;
    return Buffer.from(data.content, 'base64').toString('utf8');
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

export async function getPull(octokit: Octokit, owner: string, repo: string, pull_number: number) {
  const { data } = await octokit.rest.pulls.get({ owner, repo, pull_number });
  return data;
}

export interface InlineComment {
  path: string;
  line: number;
  side: 'RIGHT';
  body: string;
}

export async function postReview(
  octokit: Octokit,
  args: {
    owner: string;
    repo: string;
    pull_number: number;
    commit_id: string;
    body: string;
    comments: InlineComment[];
  }
) {
  return octokit.rest.pulls.createReview({ ...args, event: 'COMMENT' });
}
