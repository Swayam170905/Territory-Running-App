import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuthPage from './AuthPage.jsx';
import { computeAthleteGazeState } from './auth3d/authAthleteSceneBuilder.js';

describe('AuthPage Component & Privacy Gaze Controls', () => {
  let mockAuth;
  let mockOnSuccess;
  let mockOnNavigateLanding;

  beforeEach(() => {
    mockOnSuccess = vi.fn();
    mockOnNavigateLanding = vi.fn();
    mockAuth = {
      login: vi.fn().mockResolvedValue({ user: { id: 'u1', email: 'test@gmail.com', displayName: 'Test Runner' } }),
      register: vi.fn().mockResolvedValue({ user: { id: 'u2', email: 'new@gmail.com', displayName: 'New Runner' } }),
      googleLogin: vi.fn().mockResolvedValue({ user: { id: 'u3', email: 'g@gmail.com', displayName: 'Google Runner' } }),
      isAuthenticated: false,
      user: null,
      profile: null,
    };
  });

  it('renders Sign In mode by default with standing athlete stage and compact card', () => {
    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
      />
    );

    expect(screen.getByRole('heading', { name: /WELCOME TO THE BATTLEFIELD\./i })).toBeInTheDocument();
    expect(screen.getByText(/Your next journey starts here\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue with Google/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Email Address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Password \*/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ENTER THE ARENA →/i })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Athlete Studio/i })).toHaveAttribute('data-privacy-gaze', 'tracking');
  });

  it('averts athlete gaze when focusing credential fields and resumes tracking on blur', async () => {
    const user = userEvent.setup();
    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
      />
    );

    const stage = screen.getByRole('region', { name: /Athlete Studio/i });
    const emailInput = screen.getByLabelText(/Email Address/i);
    const pwInput = screen.getByLabelText(/^Password \*/i);

    await user.click(emailInput);
    expect(stage).toHaveAttribute('data-privacy-gaze', 'averted');
    expect(screen.getByText(/PRIVACY GAZE \/\/ LOOKS AWAY/i)).toBeInTheDocument();

    await user.click(pwInput);
    expect(stage).toHaveAttribute('data-privacy-gaze', 'averted');

    await user.click(screen.getByRole('button', { name: /Back to Home/i }));
    expect(stage).toHaveAttribute('data-privacy-gaze', 'tracking');
  });

  it('gaze solver damps toward cursor within anatomical limits and turns away cleanly on privacy focus', () => {
    let state = computeAthleteGazeState({ pointerX: 1, pointerY: 1, privacyActive: false, elapsed: 1.0, dt: 0.25 });
    for (let i = 0; i < 12; i++) {
      state = computeAthleteGazeState({ pointerX: 1, pointerY: 1, privacyActive: false, elapsed: 1 + i * 0.1, dt: 0.1, prev: state });
    }
    expect(state.yaw).toBeGreaterThan(0.1);
    expect(Math.abs(state.yaw)).toBeLessThanOrEqual(0.22);
    expect(Math.abs(state.eyeYaw)).toBeLessThanOrEqual(0.24);

    // Privacy look-away overrides cursor coordinates cleanly
    for (let i = 0; i < 16; i++) {
      state = computeAthleteGazeState({ pointerX: 1, pointerY: 1, privacyActive: true, elapsed: 2.5 + i * 0.1, dt: 0.1, prev: state });
    }
    expect(state.yaw).toBeLessThan(-0.25);
    expect(state.eyeYaw).toBeLessThan(-0.2);
    expect(state.dim).toBeLessThan(0.92);
  });

  it('switches between Sign In and Create Account tabs while preserving typed email', async () => {
    const user = userEvent.setup();
    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
      />
    );

    await user.type(screen.getByLabelText(/Email Address/i), 'runner@gmail.com');
    await user.click(screen.getByRole('tab', { name: /CREATE ACCOUNT/i }));

    expect(screen.getByLabelText(/Full Name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Phone Number/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Confirm Password/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Email Address/i)).toHaveValue('runner@gmail.com');
    expect(screen.getByRole('button', { name: /CREATE MY ACCOUNT →/i })).toBeInTheDocument();
  });

  it('toggles password visibility without clearing typed value', async () => {
    const user = userEvent.setup();
    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
      />
    );

    const pwInput = screen.getByLabelText(/^Password \*/i);
    await user.type(pwInput, 'MySecretPass99');
    expect(pwInput).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: /Show password/i }));
    expect(pwInput).toHaveAttribute('type', 'text');
    expect(pwInput).toHaveValue('MySecretPass99');
  });

  it('validates registration fields and shows clear errors for invalid input', async () => {
    const user = userEvent.setup();
    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
        initialMode="register"
      />
    );

    await user.type(screen.getByLabelText(/Full Name/i), 'A');
    await user.type(screen.getByLabelText(/Phone Number/i), '123');
    await user.type(screen.getByLabelText(/Email Address/i), 'runner@gmail.com');
    await user.type(screen.getByLabelText(/^Password \*/i), '12345678');
    await user.type(screen.getByLabelText(/Confirm Password/i), 'different123');

    await user.click(screen.getByRole('button', { name: /CREATE MY ACCOUNT →/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Full name must be between 2 and 60 characters/i);
    expect(mockAuth.register).not.toHaveBeenCalled();
  });

  it('validates phone numbers and Terms & Privacy disclosures on registration', async () => {
    const user = userEvent.setup();
    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
        initialMode="register"
      />
    );

    await user.click(screen.getByRole('button', { name: /Terms and Conditions/i }));
    expect(screen.getByRole('region', { name: /Policy notice/i })).toHaveTextContent(/H3 resolution-11/i);

    await user.type(screen.getByLabelText(/Full Name/i), 'Arjun Sharma');
    await user.type(screen.getByLabelText(/Phone Number/i), 'invalid-phone');
    await user.type(screen.getByLabelText(/Email Address/i), 'arjun@gmail.com');
    await user.type(screen.getByLabelText(/^Password \*/i), 'SecretPass123');
    await user.type(screen.getByLabelText(/Confirm Password/i), 'SecretPass123');

    await user.click(screen.getByRole('button', { name: /CREATE MY ACCOUNT →/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Please enter a valid phone number/i);
    expect(mockAuth.register).not.toHaveBeenCalled();
  });

  it('submits registration and login cleanly and supports Google OAuth errors + switch shortcut', async () => {
    const user = userEvent.setup();
    mockAuth.register.mockRejectedValueOnce(
      new Error('An account with this email address already exists. Please log in.')
    );

    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
        initialMode="register"
      />
    );

    await user.type(screen.getByLabelText(/Full Name/i), 'Duplicate Runner');
    await user.type(screen.getByLabelText(/Phone Number/i), '+91 98765 43210');
    await user.type(screen.getByLabelText(/Email Address/i), 'existing@gmail.com');
    await user.type(screen.getByLabelText(/^Password \*/i), 'SecretPass123');
    await user.type(screen.getByLabelText(/Confirm Password/i), 'SecretPass123');

    await user.click(screen.getByRole('button', { name: /CREATE MY ACCOUNT →/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/i);

    await user.click(screen.getByRole('button', { name: /Switch to Sign In →/i }));
    await user.click(screen.getByRole('button', { name: /ENTER THE ARENA →/i }));

    await waitFor(() => {
      expect(mockAuth.login).toHaveBeenCalledWith({
        email: 'existing@gmail.com',
        password: 'SecretPass123',
      });
      expect(mockOnSuccess).toHaveBeenCalledTimes(1);
    });
  });

  it('invokes Google sign-in and surfaces missing client ID configuration error cleanly', async () => {
    const user = userEvent.setup();
    mockAuth.googleLogin.mockRejectedValueOnce(
      new Error('Google sign-in is not set up on this site yet. Please use email and password.')
    );

    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
      />
    );

    await user.click(screen.getByRole('button', { name: /Continue with Google/i }));
    expect(mockAuth.googleLogin).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Google sign-in is not set up on this site yet/i);
    expect(screen.getByText(/VITE_GOOGLE_CLIENT_ID/i)).toBeInTheDocument();
  });

  it('supports Sign up with Google in registration mode and formats rate-limit retryAfter errors', async () => {
    const user = userEvent.setup();
    mockAuth.login.mockRejectedValueOnce({ code: 'RATE_LIMITED', message: 'Too many requests.', retryAfter: 45 });

    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
        initialMode="register"
      />
    );

    const googleSignUpBtn = screen.getByRole('button', { name: /Sign up with Google/i });
    await user.click(googleSignUpBtn);
    expect(mockAuth.googleLogin).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('tab', { name: /SIGN IN/i }));
    await user.type(screen.getByLabelText(/Email Address/i), 'runner@gmail.com');
    await user.type(screen.getByLabelText(/^Password \*/i), 'SecretPass123');
    await user.click(screen.getByRole('button', { name: /ENTER THE ARENA →/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Please wait 45s before retrying\./i);
  });

  it('handles Forgot Password, Reset Password with token validation, and Email Verification flows', async () => {
    const user = userEvent.setup();
    const validToken = 'A'.repeat(43);
    mockAuth.requestPasswordReset = vi.fn().mockResolvedValue({ message: 'Reset email sent.' });
    mockAuth.confirmPasswordReset = vi.fn().mockResolvedValue({ ok: true });
    mockAuth.confirmEmailVerification = vi.fn().mockResolvedValue({ ok: true });

    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
      />
    );

    // Forgot password flow
    await user.click(screen.getByRole('button', { name: /Forgot password\?/i }));
    expect(screen.getByRole('heading', { name: /RECOVER ACCESS\./i })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Email Address/i), 'runner@gmail.com');
    await user.click(screen.getByRole('button', { name: /SEND RESET EMAIL →/i }));
    expect(mockAuth.requestPasswordReset).toHaveBeenCalledWith('runner@gmail.com');
    expect(await screen.findByRole('status')).toHaveTextContent(/Reset email sent\./i);

    // Switch to Reset Password and test validation then submission
    await user.click(screen.getByRole('button', { name: /Have your reset token\?/i }));
    await user.type(screen.getByLabelText(/Reset Token/i), 'short-token');
    await user.type(screen.getByLabelText(/^New Password \*/i), 'NewStrongPass1');
    await user.type(screen.getByLabelText(/Confirm Password/i), 'NewStrongPass1');
    await user.click(screen.getByRole('button', { name: /RESET PASSWORD →/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/43-character password reset token/i);

    await user.clear(screen.getByLabelText(/Reset Token/i));
    await user.type(screen.getByLabelText(/Reset Token/i), validToken);
    await user.click(screen.getByRole('button', { name: /RESET PASSWORD →/i }));
    await waitFor(() => expect(mockAuth.confirmPasswordReset).toHaveBeenCalledWith({
      token: validToken,
      newPassword: 'NewStrongPass1',
    }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Password reset complete/i);

    // Switch to Verify Email tab
    await user.click(screen.getByRole('tab', { name: /VERIFY/i }));
    await user.type(screen.getByLabelText(/Verification Token/i), validToken);
    await user.click(screen.getByRole('button', { name: /CONFIRM EMAIL →/i }));
    await waitFor(() => expect(mockAuth.confirmEmailVerification).toHaveBeenCalledWith(validToken));
    expect(await screen.findByRole('status')).toHaveTextContent(/Email verified!/i);
  });

  it('supports dark/light theme toggling cleanly', async () => {
    const user = userEvent.setup();
    const onToggleTheme = vi.fn();
    render(
      <AuthPage
        theme="dark"
        onToggleTheme={onToggleTheme}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
      />
    );

    await user.click(screen.getByRole('button', { name: /Switch to light/i }));
    expect(onToggleTheme).toHaveBeenCalledTimes(1);
  });

  it('enforces 10-character mobile-aligned password policy on signup', async () => {
    const user = userEvent.setup();
    render(
      <AuthPage
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={mockOnNavigateLanding}
        onSuccess={mockOnSuccess}
        auth={mockAuth}
        initialMode="register"
      />
    );

    await user.type(screen.getByLabelText(/Full Name/i), 'Arjun Sharma');
    await user.type(screen.getByLabelText(/Phone Number/i), '+91 98765 43210');
    await user.type(screen.getByLabelText(/Email Address/i), 'arjun@gmail.com');
    await user.type(screen.getByLabelText(/^Password \*/i), 'short890');
    await user.type(screen.getByLabelText(/Confirm Password/i), 'short890');

    await user.click(screen.getByRole('button', { name: /CREATE MY ACCOUNT →/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/10–128 characters/i);
    expect(mockAuth.register).not.toHaveBeenCalled();
  });
});
