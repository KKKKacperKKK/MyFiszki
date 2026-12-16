import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AUTH_EVENTS,
  AuthError,
  MissingIdentityError,
  getUser,
  handleAuthCallback,
  login as identityLogin,
  logout as identityLogout,
  onAuthChange,
  requestPasswordRecovery,
  signup as identitySignup,
  updateUser,
} from '@netlify/identity';
import { api, setUnauthorizedHandler } from './api.js';
import { clearPrivateImages } from './images.js';
import { stopSpeaking } from './speech.js';

const AuthContext = createContext(null);

const ANONYMOUS = { status: 'anonymous', user: null, error: null };
const LOADING = { status: 'loading', user: null, error: null };

/** Zamienia błędy Netlify Identity na polskie komunikaty. */
export function identityMessage(error) {
  if (error instanceof MissingIdentityError) return 'Logowanie Netlify Identity nie jest włączone dla tej strony.';
  if (error instanceof AuthError) {
    switch (error.status) {
      case 400:
      case 401:
        return 'Nieprawidłowy e-mail lub hasło (albo adres e-mail nie został jeszcze potwierdzony).';
      case 403:
        return 'Rejestracja nowych kont jest wyłączona.';
      case 422:
        return 'Nieprawidłowe dane. Sprawdź adres e-mail i hasło (min. 8 znaków).';
      case 429:
        return 'Zbyt wiele prób. Spróbuj ponownie później.';
      default:
        return error.message || 'Wystąpił błąd logowania.';
    }
  }
  return error?.message || 'Wystąpił nieoczekiwany błąd.';
}

/**
 * Stan logowania całej aplikacji (Netlify Identity).
 * status: 'loading' | 'authenticated' | 'anonymous' | 'error' (brak połączenia z API) | 'recovery' (ustaw nowe hasło)
 */
export function AuthProvider({ children }) {
  const [state, setState] = useState(LOADING);
  const [notice, setNotice] = useState(null);
  const [checkCount, setCheckCount] = useState(0);

  const endSession = useCallback(() => {
    clearPrivateImages();
    stopSpeaking();
    setState(ANONYMOUS);
  }, []);

  const loadAppUser = useCallback(async () => {
    try {
      const { user } = await api('/auth/me');
      setState((previous) => {
        if (previous.user && previous.user.id !== user.id) clearPrivateImages();
        return { status: 'authenticated', user, error: null };
      });
    } catch (error) {
      if (error.status === 401) setState(ANONYMOUS);
      else setState({ status: 'error', user: null, error });
    }
  }, []);

  // Start: obsługa linków z e-maili (potwierdzenie, reset hasła, zaproszenie), potem sprawdzenie sesji.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await handleAuthCallback();
        if (result?.type === 'recovery') {
          if (!cancelled) setState({ status: 'recovery', user: null, error: null });
          return;
        }
        if (result?.type === 'confirmation') setNotice(null);
      } catch (error) {
        if (!cancelled) setNotice(identityMessage(error));
      }
      const identityUser = await getUser();
      if (cancelled) return;
      if (identityUser) await loadAppUser();
      else setState(ANONYMOUS);
    })();
    return () => {
      cancelled = true;
    };
  }, [checkCount, loadAppUser]);

  // Logowanie/wylogowanie w innych kartach.
  useEffect(
    () =>
      onAuthChange((event) => {
        if (event === AUTH_EVENTS.LOGOUT) endSession();
        else if (event === AUTH_EVENTS.LOGIN) loadAppUser();
      }),
    [endSession, loadAppUser],
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      endSession();
      setNotice('Sesja wygasła. Zaloguj się ponownie.');
    });
    return () => setUnauthorizedHandler(null);
  }, [endSession]);

  const value = useMemo(
    () => ({
      status: state.status,
      user: state.user,
      error: state.error,
      notice,

      async login(email, password, rememberMe) {
        if (import.meta.env.MODE === 'demo') await identityLogin(email, password, rememberMe);
        else await identityLogin(email, password);
        setNotice(null);
        await loadAppUser();
      },

      /** Zwraca `true`, gdy konto jest od razu aktywne; `false`, gdy trzeba potwierdzić e-mail. */
      async register(email, password) {
        const user = await identitySignup(email, password);
        if (user.emailVerified) {
          await loadAppUser();
          return true;
        }
        return false;
      },

      requestPasswordRecovery,

      async logout() {
        setNotice(null);
        try {
          await identityLogout();
        } finally {
          endSession();
        }
      },

      async changePassword(newPassword) {
        await updateUser({ password: newPassword });
      },

      /** Ustawienie nowego hasła po kliknięciu linku resetującego. */
      async completeRecovery(newPassword) {
        await updateUser({ password: newPassword });
        await loadAppUser();
      },

      async deleteAccount() {
        await api('/auth/account', { method: 'DELETE' });
        try {
          await identityLogout();
        } catch {
          /* konto już nie istnieje */
        }
        setNotice('Konto zostało usunięte.');
        endSession();
      },

      retry() {
        setState(LOADING);
        setCheckCount((count) => count + 1);
      },
    }),
    [state, notice, endSession, loadAppUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth wymaga komponentu <AuthProvider>.');
  return context;
}
