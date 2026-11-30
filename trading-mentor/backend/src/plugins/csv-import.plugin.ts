import { createHash } from 'crypto';
import { parse } from 'csv-parse/sync';
import { BadRequestException } from '@nestjs/common';
import { BrokerImportPlugin, ImportParseResult, ImportedTradeRow } from './interfaces';

export const MAX_IMPORT_BYTES = 1_000_000;
export const MAX_IMPORT_ROWS = 500;

const ALIASES: Record<string, string[]> = {
  instrument: ['instrument', 'symbol', 'ticker'],
  direction: ['direction', 'side', 'type'],
  openedAt: ['opened_at', 'open_time', 'entry_time', 'opentime'],
  closedAt: ['closed_at', 'close_time', 'exit_time', 'closetime'],
  entryPrice: ['entry_price', 'open_price', 'openprice'],
  exitPrice: ['exit_price', 'close_price', 'closeprice'],
  size: ['size', 'quantity', 'qty', 'volume'],
  fees: ['fees', 'commission', 'fee'],
  pnl: ['pnl', 'profit', 'net_pnl'],
  setup: ['setup', 'strategy'],
  externalId: ['id', 'ticket', 'external_id', 'order_id'],
};

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

export function neutralizeFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function detectDelimiter(content: string): string {
  const firstLine = content.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const semicolons = (firstLine.match(/;/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  return semicolons > commas ? ';' : ',';
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function pick(row: Record<string, string>, field: string): string | undefined {
  for (const alias of ALIASES[field]) {
    const v = row[alias];
    if (v !== undefined && v.trim() !== '') return v.trim();
  }
  return undefined;
}

function parseDate(value: string, field: string): Date {
  if (!ISO_DATETIME.test(value)) throw new Error(`${field}: očekáván ISO 8601 čas (např. 2026-01-05T09:30:00Z)`);
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(value);
  const d = new Date(hasZone ? value.replace(' ', 'T') : `${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`${field}: neplatné datum`);
  return d;
}

function parseNumber(value: string | undefined, field: string, opts: { positive?: boolean; optional?: boolean } = {}): number | undefined {
  if (value === undefined) {
    if (opts.optional) return undefined;
    throw new Error(`${field}: chybí hodnota`);
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(value.replace(',', '.'))) throw new Error(`${field}: není číslo`);
  const n = Number(value.replace(',', '.'));
  if (opts.positive && n <= 0) throw new Error(`${field}: musí být kladné`);
  return n;
}

function parseDirection(value: string | undefined): 'LONG' | 'SHORT' {
  const v = (value ?? '').toLowerCase();
  if (['long', 'buy', 'b'].includes(v)) return 'LONG';
  if (['short', 'sell', 's'].includes(v)) return 'SHORT';
  throw new Error('direction: očekáváno long/short (nebo buy/sell)');
}

export class GenericCsvBrokerImportPlugin implements BrokerImportPlugin {
  readonly id = 'generic-csv';

  parse(content: string): ImportParseResult {
    if (Buffer.byteLength(content, 'utf8') > MAX_IMPORT_BYTES) throw new BadRequestException('CSV je příliš velké (max 1 MB)');
    let records: Record<string, string>[];
    try {
      records = parse(content.replace(/^\uFEFF/, ''), {
        columns: (header: string[]) => header.map(normalizeHeader),
        skip_empty_lines: true,
        trim: true,
        bom: true,
        relax_column_count: false,
        delimiter: detectDelimiter(content),
      });
    } catch (err) {
      throw new BadRequestException(`CSV nelze zpracovat: ${(err as Error).message}`);
    }
    if (records.length > MAX_IMPORT_ROWS) throw new BadRequestException(`CSV má příliš mnoho řádků (max ${MAX_IMPORT_ROWS})`);

    const rows: ImportedTradeRow[] = [];
    const errors: { line: number; message: string }[] = [];
    records.forEach((rec, i) => {
      const line = i + 2;
      try {
        const instrumentRaw = pick(rec, 'instrument');
        if (!instrumentRaw) throw new Error('instrument: chybí hodnota');
        const instrument = neutralizeFormula(instrumentRaw);
        const direction = parseDirection(pick(rec, 'direction'));
        const openedAt = parseDate(pick(rec, 'openedAt') ?? '', 'opened_at');
        const closedRaw = pick(rec, 'closedAt');
        const closedAt = closedRaw ? parseDate(closedRaw, 'closed_at') : undefined;
        const entryPrice = parseNumber(pick(rec, 'entryPrice'), 'entry_price', { positive: true }) as number;
        const exitPrice = parseNumber(pick(rec, 'exitPrice'), 'exit_price', { positive: true, optional: true });
        const size = parseNumber(pick(rec, 'size'), 'size', { positive: true }) as number;
        const fees = parseNumber(pick(rec, 'fees'), 'fees', { optional: true });
        const pnl = parseNumber(pick(rec, 'pnl'), 'pnl', { optional: true });
        const setupRaw = pick(rec, 'setup');
        const explicitId = pick(rec, 'externalId');
        const externalId = explicitId
          ? neutralizeFormula(explicitId).slice(0, 100)
          : createHash('sha1').update(`${instrument}|${direction}|${openedAt.toISOString()}|${entryPrice}|${size}`).digest('hex');
        rows.push({
          instrument, direction, openedAt, closedAt, entryPrice, exitPrice, size,
          fees: fees !== undefined && fees < 0 ? Math.abs(fees) : fees,
          pnl,
          setup: setupRaw ? neutralizeFormula(setupRaw) : undefined,
          externalId,
          line,
        });
      } catch (err) {
        errors.push({ line, message: (err as Error).message });
      }
    });
    return { totalRows: records.length, rows, errors };
  }
}
