import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LimitBanner } from './limit-banner';

describe('LimitBanner', () => {
  it('shows the exact limit message once the limit is reached', () => {
    render(<LimitBanner status={{ tradeDate: '2026-01-05', tradeCount: 3, limit: 3, remaining: 0, limitReached: true, message: 'Dnešní limit dosažen.' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Dnešní limit dosažen.');
    expect(screen.getByRole('alert')).toHaveTextContent('3 z 3');
  });

  it('shows the remaining budget otherwise', () => {
    render(<LimitBanner status={{ tradeDate: '2026-01-05', tradeCount: 1, limit: 3, remaining: 2, limitReached: false, message: null }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Dnes 1 obchod z 3');
    expect(screen.getByRole('status')).toHaveTextContent('Zbývá 2.');
    expect(screen.queryByText('Dnešní limit dosažen.')).not.toBeInTheDocument();
  });
});
