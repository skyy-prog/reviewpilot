import { z } from 'zod';
import { config } from './config.js';

const FindingSchema = z.object({
  file: z.string(),
  line: z.number().int(),
  severity: z.enum(['low', 'medium', 'high']),
  category: z.string().default('general'),
  comment: z.string(),
  suggestion: z.string().optional().default(''),
});

const ReviewSchema = z.object({
  summary: z.string(),
  risk_level: z.enum(['low', 'medium', 'high']).default('low'),
  findings: z.array(FindingSchema).default([]),
});

export type Finding = z.infer<typeof FindingSchema>;
export type ReviewResult = z.infer<typeof ReviewSchema>;

export class RetryableError extends Error {
  retryable = true;
}

const SYSTEM_PROMPT = `You are a careful senior software engineer reviewing a pull request.

Rules:
- Only comment on lines that were ADDED in this PR (lines that start with a line number followed by "+").
- Report real problems: bugs, security issues (SQL injection, secrets, missing auth, unsafe input), missing error handling, missing tests for new logic, performance traps.
- Do NOT comment on style, naming or formatting unless it causes a bug.
- If you are unsure, stay silent. Fewer, higher-quality comments are better.
- Maximum {MAX} findings. Prefer the most severe.
- "line" must be a line number exactly as shown in the annotated diff.
- Respond ONLY with JSON in this shape:
{"summary": "2-3 sentences on what the PR does",
 "risk_level": "low|medium|high",
 "findings": [{"file": "path", "line": 12, "severity": "low|medium|high", "category": "security|bug|tests|performance|other", "comment": "what is wrong and why", "suggestion": "how to fix it"}]}`;

export interface ReviewInput {
  title: string;
  description: string | null;
  files: { filename: string; annotated: string }[];
  focus?: string[];
}

export async function reviewWithLLM({
  title,
  description,
  files,
  focus = [],
}: ReviewInput): Promise<ReviewResult> {
  const prompt = [
    `PR title: ${title}`,
    `PR description: ${description || '(none)'}`,
    focus.length ? `Focus especially on: ${focus.join(', ')}` : '',
    '',
    ...files.map((f) => `### FILE: ${f.filename}\n${f.annotated}`),
  ].join('\n');

  const body = {
    systemInstruction: {
      parts: [{ text: SYSTEM_PROMPT.replace('{MAX}', String(config.maxFindings)) }],
    },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.geminiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });

  if (!res.ok) {
    const err = new Error(`LLM API error ${res.status}: ${(await res.text()).slice(0, 300)}`) as Error & {
      retryable: boolean;
    };
    err.retryable = res.status === 429 || res.status >= 500;
    throw err;
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new RetryableError('LLM returned invalid JSON');
  }
  return ReviewSchema.parse(parsed);
}
