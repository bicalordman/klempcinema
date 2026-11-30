import { Inject, Injectable } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { DiscordPlugin, PLUGINS, TelegramPlugin } from './interfaces';

export interface NotifyResult {
  sent: string[];
  failed: { channel: string; error: string }[];
}

@Injectable()
export class PluginsService {
  constructor(
    private readonly settings: SettingsService,
    @Inject(PLUGINS.telegram) private readonly telegram: TelegramPlugin,
    @Inject(PLUGINS.discord) private readonly discord: DiscordPlugin,
  ) {}

  /** Sends the text to every channel the user configured. */
  async notify(userId: string, text: string): Promise<NotifyResult> {
    const s = await this.settings.get(userId);
    const result: NotifyResult = { sent: [], failed: [] };
    const jobs: [string, () => Promise<void>][] = [];
    if (s.telegramChatId) {
      jobs.push(['telegram', () => this.telegram.send(s.telegramChatId as string, text)]);
    }
    if (s.discordWebhookUrl) jobs.push(['discord', () => this.discord.send(s.discordWebhookUrl as string, text)]);
    for (const [channel, job] of jobs) {
      try {
        await job();
        result.sent.push(channel);
      } catch (err) {
        result.failed.push({ channel, error: (err as Error).message });
      }
    }
    return result;
  }
}
