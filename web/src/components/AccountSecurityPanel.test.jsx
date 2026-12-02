import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AccountSecurityPanel from './AccountSecurityPanel.jsx';
import { clearStoredSession, saveSession } from '../services/authService.js';

describe('AccountSecurityPanel Component', () => {
  const validToken = 'B'.repeat(43);

  beforeEach(() => {
    clearStoredSession();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    clearStoredSession();
  });

  it('loads linked identities and active sessions for authenticated user and supports revoking remote sessions', async () => {
    saveSession({
      accessToken: 'acc-jwt',
      refreshToken: 'ref-jwt',
      user: { id: 'u1', email: 'runner@gmail.com', displayName: 'Prashant C.', emailVerified: false },
    });

    const fetchMock = vi.fn(async (url, init = {}) => {
      if (url.endsWith('/api/auth/identities')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            identities: [
              { id: 'id-1', provider: 'GOOGLE', emailAtSignup: 'runner@gmail.com', lastUsedAt: '2026-12-01T10:00:00Z' },
              { id: 'id-2', provider: 'PASSWORD', emailAtSignup: 'runner@gmail.com', createdAt: '2026-11-20T09:00:00Z' },
            ],
          }),
        };
      }
      if (url.endsWith('/api/auth/sessions') && (!init.method || init.method === 'GET')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              { id: 'sess-1', deviceLabel: 'Mac / Chrome', current: true, lastUsedAt: '2026-12-02T10:00:00Z' },
              { id: 'sess-2', deviceLabel: 'Android / Chrome', current: false, lastUsedAt: '2026-12-01T08:00:00Z' },
            ],
          }),
        };
      }
      if (url.endsWith('/api/auth/sessions/sess-2') && init.method === 'DELETE') {
        return { ok: true, status: 204 };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AccountSecurityPanel
        user={{ id: 'u1', email: 'runner@gmail.com', emailVerified: false }}
        cardStyle={{ padding: 16 }}
      />
    );

    expect(await screen.findByText('Google OAuth')).toBeInTheDocument();
    expect(screen.getByText('Email & Password')).toBeInTheDocument();
    expect(screen.getByText('Mac / Chrome')).toBeInTheDocument();
    expect(screen.getByText('Android / Chrome')).toBeInTheDocument();
    expect(screen.getByText('PENDING VERIFICATION')).toBeInTheDocument();

    const revokeBtn = screen.getByRole('button', { name: /^Revoke$/i });
    await userEvent.click(revokeBtn);

    await waitFor(() => expect(screen.queryByText('Android / Chrome')).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent(/Device session revoked\./i);
  });

  it('requests and confirms email verification token and validates/changes password', async () => {
    saveSession({
      accessToken: 'acc-jwt',
      refreshToken: 'ref-jwt',
      user: { id: 'u1', email: 'runner@gmail.com', emailVerified: false },
    });

    const fetchMock = vi.fn(async (url) => {
      if (url.endsWith('/api/auth/identities')) return { ok: true, status: 200, json: async () => ({ identities: [] }) };
      if (url.endsWith('/api/auth/sessions')) return { ok: true, status: 200, json: async () => ({ sessions: [] }) };
      if (url.endsWith('/api/auth/verify-email/request')) {
        return { ok: true, status: 202, json: async () => ({ message: 'Verification email sent.' }) };
      }
      if (url.endsWith('/api/auth/verify-email/confirm')) {
        return { ok: true, status: 200, json: async () => ({ verified: true }) };
      }
      if (url.endsWith('/api/auth/password/change')) {
        return { ok: true, status: 200, json: async () => ({ updated: true }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AccountSecurityPanel
        user={{ id: 'u1', email: 'runner@gmail.com', emailVerified: false }}
        cardStyle={{ padding: 16 }}
      />
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Send Verification Email/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Verification email sent\./i);

    await user.type(screen.getByLabelText(/Verification Token/i), validToken);
    await user.click(screen.getByRole('button', { name: /Confirm Email/i }));
    expect(await screen.findByText(/✓ VERIFIED/i)).toBeInTheDocument();

    // Password mismatch validation
    await user.type(screen.getByLabelText(/Current Password/i), 'OldPass123!');
    await user.type(screen.getByLabelText(/^New Password$/i), 'NewStrongPass99');
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'Mismatch99');
    await user.click(screen.getByRole('button', { name: /Update Password/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/New passwords do not match\./i);

    // Valid password update
    await user.clear(screen.getByLabelText(/Confirm New Password/i));
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewStrongPass99');
    await user.click(screen.getByRole('button', { name: /Update Password/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Password updated cleanly!/i);
  });
});
