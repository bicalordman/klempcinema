import { BadRequestException } from '@nestjs/common';
import { TradingViewAlert, TradingViewPlugin } from './interfaces';

function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return t.length === 0 ? null : t.slice(0, max);
}

/** Parses the JSON body of a TradingView alert webhook (ticker, interval, time, close, message). */
export class TradingViewWebhookPlugin implements TradingViewPlugin {
  readonly id = 'tradingview-webhook';

  parseAlert(payload: unknown): TradingViewAlert {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new BadRequestException('Alert musí být JSON objekt');
    }
    const p = payload as Record<string, unknown>;
    const instrument = str(p.ticker ?? p.symbol, 32);
    if (!instrument) throw new BadRequestException('Alert musí obsahovat ticker');
    const message = str(p.message ?? p.text, 1000) ?? `Alert pro ${instrument}`;
    const time = p.time === undefined ? new Date() : new Date(String(p.time));
    if (Number.isNaN(time.getTime())) throw new BadRequestException('Neplatný čas alertu');
    const priceRaw = p.close ?? p.price;
    const price = priceRaw === undefined || priceRaw === null || priceRaw === '' ? null : Number(priceRaw);
    if (price !== null && !Number.isFinite(price)) throw new BadRequestException('Neplatná cena alertu');
    return {
      title: `${instrument}: ${message}`.slice(0, 300),
      time,
      instrument,
      price,
      interval: str(p.interval, 16),
      message,
    };
  }
}
