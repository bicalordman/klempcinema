import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { DatabaseService } from '../db/database.service';
import { UserSettings } from '../domain/types';
import { isValidTimezone } from '../common/time';

export const DISCORD_HOSTS = ['discord.com', 'discordapp.com'];

export function validateDiscordWebhook(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new BadRequestException('Discord webhook URL není platná');
  }
  const hostOk = DISCORD_HOSTS.some((h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`));
  if (parsed.protocol !== 'https:' || !hostOk || !parsed.pathname.startsWith('/api/webhooks/')) {
    throw new BadRequestException('Discord webhook musí být https URL na discord.com (/api/webhooks/...)');
  }
  return parsed.toString();
}

export interface SettingsPatch {
  timezone?: string;
  accountBalance?: number;
  currency?: string;
  maxTradesPerDay?: number;
  telegramChatId?: string | null;
  discordWebhookUrl?: string | null;
  notifyReports?: boolean;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

type Row = {
  timezone: string;
  account_balance: string;
  currency: string;
  max_trades_per_day: number;
  telegram_chat_id: string | null;
  discord_webhook_url: string | null;
  notify_reports: boolean;
  tradingview_token_hash: string | null;
};

function map(r: Row): UserSettings {
  return {
    timezone: r.timezone,
    accountBalance: Number(r.account_balance),
    currency: r.currency,
    maxTradesPerDay: r.max_trades_per_day,
    telegramChatId: r.telegram_chat_id,
    discordWebhookUrl: r.discord_webhook_url,
    notifyReports: r.notify_reports,
    hasTradingViewToken: r.tradingview_token_hash !== null,
  };
}

@Injectable()
export class SettingsService {
  constructor(private readonly db: DatabaseService) {}

  async get(userId: string): Promise<UserSettings> {
    const row = await this.db.one<Row>('SELECT * FROM user_settings WHERE user_id = $1', [userId]);
    if (!row) {
      const created = await this.db.one<Row>(
        'INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id RETURNING *',
        [userId],
      );
      return map(created as Row);
    }
    return map(row);
  }

  async update(userId: string, patch: SettingsPatch): Promise<UserSettings> {
    const current = await this.get(userId);
    if (patch.timezone !== undefined && !isValidTimezone(patch.timezone)) {
      throw new BadRequestException('Neplatná časová zóna');
    }
    const discord =
      patch.discordWebhookUrl === undefined
        ? current.discordWebhookUrl
        : patch.discordWebhookUrl === null || patch.discordWebhookUrl === ''
          ? null
          : validateDiscordWebhook(patch.discordWebhookUrl);
    const telegram =
      patch.telegramChatId === undefined ? current.telegramChatId : patch.telegramChatId === '' ? null : patch.telegramChatId;
    const row = await this.db.one<Row>(
      `UPDATE user_settings SET timezone = $2, account_balance = $3, currency = $4, max_trades_per_day = $5,
         telegram_chat_id = $6, discord_webhook_url = $7, notify_reports = $8, updated_at = now()
       WHERE user_id = $1 RETURNING *`,
      [
        userId,
        patch.timezone ?? current.timezone,
        patch.accountBalance ?? current.accountBalance,
        (patch.currency ?? current.currency).toUpperCase(),
        patch.maxTradesPerDay ?? current.maxTradesPerDay,
        telegram,
        discord,
        patch.notifyReports ?? current.notifyReports,
      ],
    );
    return map(row as Row);
  }

  async rotateTradingViewToken(userId: string): Promise<string> {
    await this.get(userId);
    const token = `tmtv_${randomBytes(24).toString('hex')}`;
    await this.db.query('UPDATE user_settings SET tradingview_token_hash = $2, updated_at = now() WHERE user_id = $1', [
      userId,
      hashToken(token),
    ]);
    return token;
  }

  async userIdForTradingViewToken(token: string): Promise<string | null> {
    const row = await this.db.one<{ user_id: string }>('SELECT user_id FROM user_settings WHERE tradingview_token_hash = $1', [
      hashToken(token),
    ]);
    return row?.user_id ?? null;
  }
}
