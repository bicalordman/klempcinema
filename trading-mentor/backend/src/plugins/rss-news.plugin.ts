import { createHash } from 'crypto';
import { XMLParser } from 'fast-xml-parser';
import { FetchLike, NewsItem, NewsPlugin } from './interfaces';

const MAX_FEED_BYTES = 2_000_000;
const FETCH_TIMEOUT_MS = 10_000;

function textOf(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (typeof v === 'object' && '#text' in (v as Record<string, unknown>)) return String((v as Record<string, unknown>)['#text']);
  return '';
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
}

function linkOf(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  const first = Array.isArray(v) ? v[0] : v;
  if (first && typeof first === 'object') return (first as Record<string, string>)['@_href'];
  return undefined;
}

function safeUrl(u: string | undefined): string | undefined {
  if (!u) return undefined;
  try {
    const p = new URL(u);
    return p.protocol === 'https:' || p.protocol === 'http:' ? p.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Reads RSS 2.0 / Atom feeds that the operator listed in NEWS_RSS_FEEDS. Users cannot supply feed URLs. */
export class RssNewsPlugin implements NewsPlugin {
  readonly id = 'rss-news';
  private readonly parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', processEntities: true });

  constructor(
    private readonly feeds: string[],
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
  ) {}

  async fetchLatest(limit: number): Promise<NewsItem[]> {
    const all: NewsItem[] = [];
    for (const feed of this.feeds) {
      try {
        all.push(...(await this.readFeed(feed)));
      } catch {
        // one unreachable feed must not block the others; the caller sees fewer items
      }
    }
    return all.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()).slice(0, limit);
  }

  private async readFeed(feedUrl: string): Promise<NewsItem[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await this.fetchImpl(feedUrl, { signal: controller.signal, headers: { accept: 'application/rss+xml, application/atom+xml, text/xml' } });
      if (!res.ok) throw new Error(`Feed ${feedUrl} returned ${res.status}`);
      const body = await res.text();
      if (body.length > MAX_FEED_BYTES) throw new Error('Feed too large');
      return this.parse(body, new URL(feedUrl).hostname);
    } finally {
      clearTimeout(timer);
    }
  }

  parse(xml: string, source: string): NewsItem[] {
    const doc = this.parser.parse(xml);
    const rawItems: unknown[] = doc?.rss?.channel?.item ?? doc?.feed?.entry ?? doc?.['rdf:RDF']?.item ?? [];
    const items = Array.isArray(rawItems) ? rawItems : [rawItems];
    const out: NewsItem[] = [];
    for (const raw of items as Record<string, unknown>[]) {
      const title = stripHtml(textOf(raw.title));
      if (!title) continue;
      const url = safeUrl(linkOf(raw.link));
      const when = new Date(textOf(raw.pubDate) || textOf(raw.published) || textOf(raw.updated) || textOf(raw['dc:date']));
      if (Number.isNaN(when.getTime())) continue;
      const id = textOf(raw.guid) || textOf(raw.id) || url || createHash('sha1').update(`${source}|${title}`).digest('hex');
      out.push({
        externalId: createHash('sha1').update(`${source}|${id}`).digest('hex'),
        title,
        publishedAt: when,
        source,
        url,
        summary: stripHtml(textOf(raw.description) || textOf(raw.summary)) || undefined,
      });
    }
    return out;
  }
}
