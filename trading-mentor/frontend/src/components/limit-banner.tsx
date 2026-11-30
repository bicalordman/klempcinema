'use client';

import { DayStatus } from '@/lib/types';
import { pluralTrades } from '@/lib/format';

export const LIMIT_REACHED_TEXT = 'Dnešní limit dosažen.';

export function LimitBanner({ status }: { status: DayStatus }) {
  if (status.limitReached) {
    return (
      <div className="limit-banner limit-reached" role="alert" data-testid="limit-banner">
        <strong>{status.message ?? LIMIT_REACHED_TEXT}</strong>
        <span>
          {status.tradeCount} z {status.limit} povolených obchodů. Další obchod by porušil tvoje pravidlo.
        </span>
      </div>
    );
  }
  return (
    <div className="limit-banner limit-ok" role="status" data-testid="limit-banner">
      <strong>
        Dnes {pluralTrades(status.tradeCount)} z {status.limit}
      </strong>
      <span>Zbývá {status.remaining}.</span>
    </div>
  );
}
