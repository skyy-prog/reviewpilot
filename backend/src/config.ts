import 'dotenv/config';
import fs from 'fs';

function loadPrivateKey(): string {
  if (process.env.PRIVATE_KEY) return process.env.PRIVATE_KEY.replace(/\\n/g, '\n');
  const path = process.env.PRIVATE_KEY_PATH;
  if (!path) throw new Error('Set PRIVATE_KEY_PATH or PRIVATE_KEY in .env');
  return fs.readFileSync(path, 'utf8');
}

export const config = {
  port: Number(process.env.PORT || 3000),
  appId: process.env.APP_ID as string,
  webhookSecret: process.env.WEBHOOK_SECRET as string,
  get privateKey(): string {
    return loadPrivateKey();
  },
  databaseUrl: process.env.DATABASE_URL as string,
  geminiKey: process.env.GEMINI_API_KEY as string,
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
  maxFiles: Number(process.env.MAX_FILES || 30),
  maxFindings: Number(process.env.MAX_FINDINGS || 10),
  telegramToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramChatId: process.env.TELEGRAM_CHAT_ID,
};

export function requireEnv(...names: string[]): void {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) {
    console.error(`Missing env vars: ${missing.join(', ')} (check your .env file)`);
    process.exit(1);
  }
}
