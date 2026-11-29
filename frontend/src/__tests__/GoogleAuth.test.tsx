import '../setupTests';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { GoogleLoginModal } from '../components/GoogleLoginModal';
import * as api from '../lib/api';
import * as offlineStore from '../lib/offlineStore';
import type { UserProfile, GoogleAuthResponse } from '../types/syllabus';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    googleLogin: vi.fn(),
    fetchCurrentUser: vi.fn(),
    claimLegacySyllabi: vi.fn(),
  };
});

vi.mock('../lib/offlineStore', async () => {
  const actual = await vi.importActual<typeof import('../lib/offlineStore')>('../lib/offlineStore');
  return {
    ...actual,
    clearAllPendingMutations: vi.fn().mockResolvedValue(undefined),
  };
});

const mockUser: UserProfile = {
  id: 'usr_test_123',
  email: 'student@example.edu',
  name: 'Test Student',
  picture_url: 'https://example.com/avatar.jpg',
  unclaimed_syllabi_count: 2,
};

const mockAuthResponse: GoogleAuthResponse = {
  access_token: 'fake_jwt_token_xyz',
  token_type: 'bearer',
  user: mockUser,
  unclaimed_syllabi_count: 2,
};

// Test consumer component to verify context state
const TestConsumer: React.FC = () => {
  const { user, isAuthenticated, loginWithGoogle, logout, unclaimedCount, claimLegacy } = useAuth();
  return (
    <div>
      <div data-testid="auth-status">{isAuthenticated ? 'authenticated' : 'unauthenticated'}</div>
      <div data-testid="user-email">{user?.email || 'no-email'}</div>
      <div data-testid="unclaimed-count">{unclaimedCount}</div>
      <button data-testid="btn-login" onClick={() => loginWithGoogle('valid_id_token_123')}>
        Login
      </button>
      <button data-testid="btn-logout" onClick={() => logout()}>
        Logout
      </button>
      <button data-testid="btn-claim" onClick={() => claimLegacy()}>
        Claim
      </button>
    </div>
  );
};

describe('Google Authentication & Multi-User Persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders unauthenticated state by default when no token exists', () => {
    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    expect(screen.getByTestId('user-email')).toHaveTextContent('no-email');
    expect(screen.getByTestId('unclaimed-count')).toHaveTextContent('0');
  });

  it('successful login updates user state and persists token to localStorage', async () => {
    vi.mocked(api.googleLogin).mockResolvedValue(mockAuthResponse);

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    fireEvent.click(screen.getByTestId('btn-login'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
      expect(screen.getByTestId('user-email')).toHaveTextContent('student@example.edu');
      expect(screen.getByTestId('unclaimed-count')).toHaveTextContent('2');
    });

    // Check localStorage was populated
    const stored = localStorage.getItem(api.AUTH_STORAGE_KEY);
    expect(stored).not.toBeNull();
    const parsed = JSON.parse(stored!);
    expect(parsed.access_token).toBe('fake_jwt_token_xyz');
    expect(parsed.user.email).toBe('student@example.edu');
  });

  it('logout clears session and calls clearAllPendingMutations to isolate outbox', async () => {
    // Pre-populate localStorage
    localStorage.setItem(
      api.AUTH_STORAGE_KEY,
      JSON.stringify({
        access_token: 'fake_jwt_token_xyz',
        user: mockUser,
      })
    );
    vi.mocked(api.fetchCurrentUser).mockResolvedValue(mockUser);

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    });

    fireEvent.click(screen.getByTestId('btn-logout'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
      expect(screen.getByTestId('user-email')).toHaveTextContent('no-email');
    });

    expect(localStorage.getItem(api.AUTH_STORAGE_KEY)).toBeNull();
    expect(offlineStore.clearAllPendingMutations).toHaveBeenCalledWith('usr_test_123');
  });

  it('claims legacy syllabi successfully and updates unclaimed count', async () => {
    vi.mocked(api.googleLogin).mockResolvedValue(mockAuthResponse);
    vi.mocked(api.claimLegacySyllabi).mockResolvedValue({ claimed_count: 2 });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    fireEvent.click(screen.getByTestId('btn-login'));

    await waitFor(() => {
      expect(screen.getByTestId('unclaimed-count')).toHaveTextContent('2');
    });

    fireEvent.click(screen.getByTestId('btn-claim'));

    await waitFor(() => {
      expect(api.claimLegacySyllabi).toHaveBeenCalled();
      expect(screen.getByTestId('unclaimed-count')).toHaveTextContent('0');
    });
  });

  it('GoogleLoginModal renders zero-file-bucket explanation and user profile when logged in', async () => {
    localStorage.setItem(
      api.AUTH_STORAGE_KEY,
      JSON.stringify({
        access_token: 'fake_jwt_token_xyz',
        user: mockUser,
      })
    );
    vi.mocked(api.fetchCurrentUser).mockResolvedValue(mockUser);

    render(
      <AuthProvider>
        <GoogleLoginModal isOpen={true} onClose={vi.fn()} />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Account Profile')).toBeInTheDocument();
      expect(screen.getByText('Test Student')).toBeInTheDocument();
      expect(screen.getByText('student@example.edu')).toBeInTheDocument();
      expect(screen.getByText('Verified Google Account')).toBeInTheDocument();
      expect(screen.getByText('Zero-File-Bucket Architecture')).toBeInTheDocument();
      expect(screen.getByText(/Original PDF, DOCX, and TXT files are not stored/)).toBeInTheDocument();
    });
  });

  it('GoogleLoginModal renders manual token sign-in form for developer environments', async () => {
    vi.mocked(api.googleLogin).mockResolvedValue(mockAuthResponse);

    render(
      <AuthProvider>
        <GoogleLoginModal isOpen={true} onClose={vi.fn()} />
      </AuthProvider>
    );

    // In dev environment with no clientId, manual input is auto-expanded
    const textarea = screen.getByPlaceholderText(/Paste raw Google ID-token/);
    expect(textarea).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: 'dev_mock_id_token' } });
    const submitBtn = screen.getByRole('button', { name: /Sign In with Token/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(api.googleLogin).toHaveBeenCalledWith('dev_mock_id_token');
    });
  });
});
