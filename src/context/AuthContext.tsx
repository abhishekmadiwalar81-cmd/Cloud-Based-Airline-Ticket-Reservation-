import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, signInWithGoogle as firebaseGooglePopup, logOutFirebase } from '../lib/firebase.ts';
import { apiRequest, setMemorySessionToken } from '../lib/api.ts';
import type { UserProfile } from '../types.ts';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  authModalOpen: boolean;
  authModalMode: 'login' | 'register' | 'reset';
  authPromptMessage: string | null;
  openAuthModal: (mode?: 'login' | 'register' | 'reset', message?: string) => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<UserProfile>;
  loginWithEmail: (email: string, password: string) => Promise<UserProfile>;
  registerWithEmail: (email: string, password: string, fullName: string, phone?: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'reset'>('login');
  const [authPromptMessage, setAuthPromptMessage] = useState<string | null>(null);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: UserProfile }>('/auth/me', { requireAuth: true });
      setUser(res.user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setMemorySessionToken(null);
        await refreshProfile();
      } else {
        setUser((prev) => (prev?.uid.startsWith('local-') ? prev : null));
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [refreshProfile]);

  const openAuthModal = useCallback((mode: 'login' | 'register' | 'reset' = 'login', message?: string) => {
    setAuthModalMode(mode);
    setAuthPromptMessage(message ?? null);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthPromptMessage(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setMemorySessionToken(null);
    await firebaseGooglePopup();
    const res = await apiRequest<{ user: UserProfile }>('/auth/me', { requireAuth: true });
    setUser(res.user);
    setAuthModalOpen(false);
    setAuthPromptMessage(null);
    return res.user;
  }, []);

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ token: string; user: UserProfile }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setMemorySessionToken(res.token);
    setUser(res.user);
    setAuthModalOpen(false);
    setAuthPromptMessage(null);
    return res.user;
  }, []);

  const registerWithEmail = useCallback(async (email: string, password: string, fullName: string, phone?: string) => {
    const res = await apiRequest<{ token: string; user: UserProfile }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, fullName, phone }),
    });
    setMemorySessionToken(res.token);
    setUser(res.user);
    setAuthModalOpen(false);
    setAuthPromptMessage(null);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    setMemorySessionToken(null);
    await logOutFirebase().catch(() => {});
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authModalOpen,
        authModalMode,
        authPromptMessage,
        openAuthModal,
        closeAuthModal,
        signInWithGoogle,
        loginWithEmail,
        registerWithEmail,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
