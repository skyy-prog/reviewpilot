import { config } from './config.js';

// Optional Telegram message. Silently skipped if not configured.
export async function notify(text: string): Promise<void> {
  if (!config.telegramToken || !config.telegramChatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${config.telegramToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: config.telegramChatId, text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.warn('Telegram notify failed:', (e as Error).message);
  }
}
