// Files that add noise and no value to a review.
const IGNORE_PATTERNS: RegExp[] = [
  /(^|\/)package-lock\.json$/,
  /(^|\/)yarn\.lock$/,
  /(^|\/)pnpm-lock\.yaml$/,
  /\.lock$/,
  /(^|\/)(dist|build|node_modules|vendor|coverage)\//,
  /\.min\.(js|css)$/,
  /\.(png|jpe?g|gif|svg|ico|webp|pdf|zip|woff2?|ttf|mp4|mp3)$/i,
  /\.map$/,
];

export function shouldReview(
  file: { filename: string; status?: string; patch?: string },
  extraIgnore: string[] = []
): boolean {
  if (!file.patch) return false; // binary or too large for GitHub to show
  if (file.status === 'removed') return false;
  if (IGNORE_PATTERNS.some((re) => re.test(file.filename))) return false;
  return !extraIgnore.some((glob) => globToRegex(glob).test(file.filename));
}

function globToRegex(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::DOUBLESTAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/::DOUBLESTAR::/g, '.*');
  return new RegExp(`(^|/)${escaped}$`);
}

export interface AnnotatedPatch {
  annotated: string;
  commentable: Set<number>;
}

/**
 * Walks a unified-diff patch and returns:
 *  - annotated: the patch text with real new-file line numbers prefixed on
 *    added/context lines, so the LLM can cite exact lines
 *  - commentable: new-file line numbers GitHub will accept inline comments on
 */
export function annotatePatch(patch: string): AnnotatedPatch {
  const commentable = new Set<number>();
  const out: string[] = [];
  let newLine = 0;

  for (const raw of patch.split('\n')) {
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      newLine = Number(hunk[1]);
      out.push(raw);
      continue;
    }
    if (raw.startsWith('+')) {
      commentable.add(newLine);
      out.push(`${newLine}: ${raw}`);
      newLine++;
    } else if (raw.startsWith('-')) {
      out.push(`   ${raw}`); // removed line, no new-file number
    } else if (raw.startsWith('\\')) {
      continue; // "\ No newline at end of file"
    } else {
      commentable.add(newLine);
      out.push(`${newLine}:  ${raw.slice(1)}`);
      newLine++;
    }
  }
  return { annotated: out.join('\n'), commentable };
}
