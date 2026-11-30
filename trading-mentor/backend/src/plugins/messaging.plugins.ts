import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { validateDiscordWebhook } from '../settings/settings.service';
import { DiscordPlugin, FetchLike, TelegramPlugin } from './interfaces';

const TIMEOUT_MS = 10_000;

async function postJson(fetchImpl: FetchLike, url: string, body: unknown): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) throw new BadGatewayException(`Odeslání selhalo (HTTP ${res.status})`);
  } catch (err) {
    if (err instanceof BadGatewayException) throw err;
    throw new BadGatewayException('Odeslání selhalo (síťová chyba)');
  } finally {
    clearTimeout(timer);
  }
}

export class TelegramBotPlugin implements TelegramPlugin {
  readonly id = 'telegram-bot';

  constructor(
    private readonly token: string | undefined,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
    private readonly baseUrl = 'https://api.telegram.org',
  ) {}

  get configured(): boolean {
    return Boolean(this.token);
  }

  async send(chatId: string, text: string): Promise<void> {
    if (!this.token) throw new ServiceUnavailableException('TELEGRAM_BOT_TOKEN není nastaven');
    await postJson(this.fetchImpl, `${this.baseUrl}/bot${this.token}/sendMessage`, { chat_id: chatId, text: text.slice(0, 4000) });
  }
}

export class DiscordWebhookPlugin implements DiscordPlugin {
  readonly id = 'discord-webhook';

  constructor(private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike) {}

  async send(webhookUrl: string, text: string): Promise<void> {
    const url = validateDiscordWebhook(webhookUrl);
    await postJson(this.fetchImpl, url, { content: text.slice(0, 1900) });
  }
}
