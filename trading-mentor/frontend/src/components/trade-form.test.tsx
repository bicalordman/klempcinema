import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyValues, toTradeInput, TradeForm, validateTradeValues } from './trade-form';

afterEach(() => vi.unstubAllGlobals());

const filled = () => ({ ...emptyValues(new Date('2026-01-05T09:00:00')), instrument: 'eurusd', entryPrice: '1,1', size: '10000', setup: 'Breakout', tags: 'a, b' });

describe('trade form values', () => {
  it('validates required numbers and the closed/exit pairing', () => {
    expect(validateTradeValues({ ...filled(), instrument: '' })).toMatch(/instrument/i);
    expect(validateTradeValues({ ...filled(), entryPrice: '0' })).toMatch(/Vstupní cena/);
    expect(validateTradeValues({ ...filled(), size: '' })).toMatch(/Velikost/);
    expect(validateTradeValues({ ...filled(), exitPrice: '1.2' })).toMatch(/společně/);
    expect(validateTradeValues({ ...filled(), closedAt: '2026-01-05T08:00', exitPrice: '1.2' })).toMatch(/před otevřením/);
    expect(validateTradeValues({ ...filled(), closedAt: '2026-01-05T09:30', exitPrice: '1.2' })).toBeNull();
    expect(validateTradeValues(filled())).toBeNull();
  });

  it('builds the API payload: uppercase instrument, decimal comma, optional fields omitted', () => {
    const input = toTradeInput(filled());
    expect(input).toMatchObject({ instrument: 'EURUSD', direction: 'LONG', entryPrice: 1.1, size: 10000, setup: 'Breakout', tags: ['a', 'b'], followedPlan: true });
    expect(input).not.toHaveProperty('exitPrice');
    expect(input).not.toHaveProperty('closedAt');
    expect(input).not.toHaveProperty('notes');
  });
});

describe('TradeForm', () => {
  it('shows client-side validation errors without calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<TradeForm onSaved={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Zapsat obchod' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Zadej instrument.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the daily-limit message and re-submits with an explicit acknowledgement', async () => {
    const calls: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push(body);
      if (!body.acknowledgeOverLimit) {
        return new Response(JSON.stringify({ statusCode: 409, code: 'DAILY_LIMIT_REACHED', message: 'Dnešní limit dosažen.' }), { status: 409 });
      }
      return new Response(JSON.stringify({ action: 'record' }), { status: 201 });
    }));
    const onSaved = vi.fn();
    render(<TradeForm onSaved={onSaved} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Instrument'), 'EURUSD');
    await user.type(screen.getByLabelText('Vstupní cena'), '1.1');
    await user.type(screen.getByLabelText('Velikost'), '1000');
    await user.click(screen.getByRole('button', { name: 'Zapsat obchod' }));

    const banner = await screen.findByTestId('limit-error');
    expect(banner).toHaveTextContent('Dnešní limit dosažen.');
    expect(onSaved).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Zapsat přesto/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(2);
    expect(calls[0]).not.toHaveProperty('acknowledgeOverLimit');
    expect(calls[1]).toMatchObject({ acknowledgeOverLimit: true, instrument: 'EURUSD' });
    expect(screen.queryByTestId('limit-error')).not.toBeInTheDocument();
    expect(screen.getByText(/porušení limitu/)).toBeInTheDocument();
  });

  it('shows backend validation errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: ['size must be a positive number'] }), { status: 400 })));
    render(<TradeForm onSaved={() => undefined} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Instrument'), 'EURUSD');
    await user.type(screen.getByLabelText('Vstupní cena'), '1.1');
    await user.type(screen.getByLabelText('Velikost'), '1');
    await user.click(screen.getByRole('button', { name: 'Zapsat obchod' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('size must be a positive number');
  });
});
