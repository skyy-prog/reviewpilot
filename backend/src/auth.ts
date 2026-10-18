import crypto from 'crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config.js';

// Simple single-password login for the dashboard.
// A successful login sets a signed, HttpOnly cookie that expires after 7 days.
// The webhook (/webhook) is NOT behind this. GitHub proves itself with its own signature.

const COOKIE = 'rp_session';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function sign(data: string): string {
  return crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');
}

function makeToken(): string {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + MAX_AGE_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function validToken(token: string | undefined): boolean {
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: number };
    return typeof exp === 'number' && exp > Date.now();
  } catch {
    return false;
  }
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

function passwordMatches(input: string): boolean {
  // Hash both sides so the comparison is constant-time and length-independent.
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(config.dashboardPassword).digest();
  return crypto.timingSafeEqual(a, b);
}

// --- brute-force protection: 5 wrong attempts per IP per 15 minutes ---
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const attempts = new Map<string, { count: number; resetAt: number }>();

function isLockedOut(ip: string): boolean {
  const a = attempts.get(ip);
  if (!a) return false;
  if (a.resetAt < Date.now()) {
    attempts.delete(ip);
    return false;
  }
  return a.count >= MAX_ATTEMPTS;
}

function recordFailure(ip: string): void {
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || a.resetAt < now) attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  else a.count++;
}

export const authRouter = Router();

authRouter.post('/login', (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (isLockedOut(ip)) {
    res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!passwordMatches(password)) {
    recordFailure(ip);
    res.status(401).json({ error: 'Wrong password.' });
    return;
  }
  attempts.delete(ip);
  res.cookie(COOKIE, makeToken(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure || req.secure,
    maxAge: MAX_AGE_MS,
    path: '/',
  });
  res.json({ ok: true });
});

authRouter.post('/logout', (_req: Request, res: Response) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/me', (req: Request, res: Response) => {
  res.json({ authenticated: validToken(readCookie(req, COOKIE)) });
});

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (validToken(readCookie(req, COOKIE))) {
    next();
    return;
  }
  res.status(401).json({ error: 'Unauthorized' });
}
