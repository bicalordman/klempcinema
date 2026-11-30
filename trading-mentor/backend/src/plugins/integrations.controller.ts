import { Body, Controller, Get, Global, HttpCode, Inject, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AgentRunner } from '../agents/agent-runner';
import { NewsAgent } from '../agents/news.agent';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { MarketEventsService } from '../market/market-events.service';
import { createHash } from 'crypto';
import { marketEventDocument } from '../rag/rag.documents';
import { RagService } from '../rag/rag.service';
import { APP_CONFIG, AppConfig } from '../config/config';
import { SettingsService } from '../settings/settings.service';
import { ManualEconomicCalendarPlugin } from './manual-calendar.plugin';
import { GenericCsvBrokerImportPlugin } from './csv-import.plugin';
import { OCRPlugin, PLUGINS, TradingViewPlugin } from './interfaces';
import { DiscordWebhookPlugin, TelegramBotPlugin } from './messaging.plugins';
import { UnavailableOcrPlugin } from './ocr.plugin';
import { PluginsService } from './plugins.service';
import { RssNewsPlugin } from './rss-news.plugin';
import { TradingViewWebhookPlugin } from './tradingview.plugin';

const TOKEN_RE = /^tmtv_[a-f0-9]{48}$/;

export const PLUGIN_CATALOG = [
  { interface: 'EconomicCalendarPlugin', id: 'manual-calendar', status: 'available', note: 'Události zadané ručně přes /market/events. Vzdálení poskytovatelé: NOT IMPLEMENTED.' },
  { interface: 'NewsPlugin', id: 'rss-news', status: 'available', note: 'RSS/Atom kanály z NEWS_RSS_FEEDS.' },
  { interface: 'TradingViewPlugin', id: 'tradingview-webhook', status: 'available', note: 'Webhook alertů, token v nastavení.' },
  { interface: 'BrokerImportPlugin', id: 'generic-csv', status: 'available', note: 'Obecné CSV. Formáty konkrétních brokerů: NOT IMPLEMENTED.' },
  { interface: 'OCRPlugin', id: 'ocr-unavailable', status: 'not_implemented', note: 'NOT IMPLEMENTED' },
  { interface: 'TelegramPlugin', id: 'telegram-bot', status: 'available', note: 'Vyžaduje TELEGRAM_BOT_TOKEN a telegramChatId v nastavení.' },
  { interface: 'DiscordPlugin', id: 'discord-webhook', status: 'available', note: 'Vyžaduje discordWebhookUrl v nastavení.' },
];

@Controller('integrations')
export class IntegrationsController {
  constructor(
    private readonly plugins: PluginsService,
    private readonly settings: SettingsService,
    private readonly events: MarketEventsService,
    private readonly rag: RagService,
    private readonly newsAgent: NewsAgent,
    private readonly runner: AgentRunner,
    @Inject(PLUGINS.tradingView) private readonly tradingView: TradingViewPlugin,
    @Inject(PLUGINS.ocr) private readonly ocr: OCRPlugin,
  ) {}

  @Get('plugins')
  catalog() {
    return PLUGIN_CATALOG;
  }

  @Post('news/refresh')
  refreshNews(@CurrentUser() user: AuthUser) {
    return this.runner.exec(this.newsAgent, { userId: user.id });
  }

  @Post('notify/test')
  @HttpCode(200)
  notifyTest(@CurrentUser() user: AuthUser) {
    return this.plugins.notify(user.id, 'Trading Mentor AI: testovací zpráva.');
  }

  @Post('ocr/extract')
  async extract(): Promise<{ text: string }> {
    return { text: await this.ocr.extractText(Buffer.alloc(0), 'image/png') };
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('tradingview/webhook/:token')
  @HttpCode(200)
  async webhook(@Param('token') token: string, @Body() body: unknown) {
    if (!TOKEN_RE.test(token)) throw new NotFoundException();
    const userId = await this.settings.userIdForTradingViewToken(token);
    if (!userId) throw new NotFoundException();
    const alert = this.tradingView.parseAlert(body);
    const externalId = createHash('sha1').update(`${alert.instrument}|${alert.time.toISOString()}|${alert.message}`).digest('hex');
    const { event, created } = await this.events.create(userId, {
      kind: 'tradingview',
      title: alert.title,
      impact: 'low',
      eventTime: alert.time,
      source: 'tradingview',
      externalId,
      body: [alert.interval ? `Interval ${alert.interval}.` : '', alert.price !== null ? `Cena ${alert.price}.` : '', alert.message].filter(Boolean).join(' '),
    });
    if (created) await this.rag.indexDocument(marketEventDocument(userId, event));
    return { stored: created };
  }
}

@Global()
@Module({
  controllers: [IntegrationsController],
  providers: [
    ManualEconomicCalendarPlugin,
    { provide: PLUGINS.economicCalendar, useExisting: ManualEconomicCalendarPlugin },
    { provide: PLUGINS.news, useFactory: (c: AppConfig) => new RssNewsPlugin(c.newsRssFeeds), inject: [APP_CONFIG] },
    { provide: PLUGINS.tradingView, useFactory: () => new TradingViewWebhookPlugin() },
    { provide: PLUGINS.brokerImport, useFactory: () => new GenericCsvBrokerImportPlugin() },
    { provide: PLUGINS.ocr, useClass: UnavailableOcrPlugin },
    { provide: PLUGINS.telegram, useFactory: (c: AppConfig) => new TelegramBotPlugin(c.telegramBotToken), inject: [APP_CONFIG] },
    { provide: PLUGINS.discord, useFactory: () => new DiscordWebhookPlugin() },
    PluginsService,
  ],
  exports: [
    PluginsService,
    PLUGINS.economicCalendar, PLUGINS.news, PLUGINS.tradingView, PLUGINS.brokerImport, PLUGINS.ocr, PLUGINS.telegram, PLUGINS.discord,
  ],
})
export class PluginsModule {}
