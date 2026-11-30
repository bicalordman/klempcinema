import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/lib/auth';
import { AuthForm } from './auth-form';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }), usePathname: () => '/login' }));

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockReset();
});

function stubApi(handlers: Record<string, (init: RequestInit) => Response>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const handler = handlers[`${init.method ?? 'GET'} ${url}`];
    if (!handler) throw new Error(`unexpected request ${init.method ?? 'GET'} ${url}`);
    return handler(init);
  }));
}

const unauthenticated = () => new Response(JSON.stringify({ message: 'Přihlášení je vyžadováno' }), { status: 401 });

describe('AuthForm', () => {
  it('logs in and redirects to the dashboard', async () => {
    stubApi({
      'GET /api/auth/me': unauthenticated,
      'POST /api/auth/login': (init) => {
        expect(JSON.parse(String(init.body))).toEqual({ email: 'a@example.com', password: 'secret-password' });
        return new Response(JSON.stringify({ user: { id: '1', email: 'a@example.com', displayName: 'A' } }), { status: 200 });
      },
    });
    render(<AuthProvider><AuthForm mode="login" /></AuthProvider>);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('E-mail'), 'a@example.com');
    await user.type(screen.getByLabelText('Heslo'), 'secret-password');
    await user.click(screen.getByRole('button', { name: 'Přihlásit se' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('shows the server message for wrong credentials', async () => {
    stubApi({
      'GET /api/auth/me': unauthenticated,
      'POST /api/auth/login': () => new Response(JSON.stringify({ message: 'Neplatný e-mail nebo heslo' }), { status: 401 }),
    });
    render(<AuthProvider><AuthForm mode="login" /></AuthProvider>);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('E-mail'), 'a@example.com');
    await user.type(screen.getByLabelText('Heslo'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Přihlásit se' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Neplatný e-mail nebo heslo');
    expect(replace).not.toHaveBeenCalled();
  });

  it('requires a display name and a long password to register', async () => {
    stubApi({ 'GET /api/auth/me': unauthenticated });
    render(<AuthProvider><AuthForm mode="register" /></AuthProvider>);
    expect(await screen.findByLabelText('Jméno')).toBeRequired();
    expect(screen.getByLabelText(/^Heslo/)).toHaveAttribute('minlength', '10');
  });

  it('skips the form for an already signed-in user', async () => {
    stubApi({ 'GET /api/auth/me': () => new Response(JSON.stringify({ id: '1', email: 'a@example.com', displayName: 'A' }), { status: 200 }) });
    render(<AuthProvider><AuthForm mode="login" /></AuthProvider>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  });
});
