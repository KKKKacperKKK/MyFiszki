import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { PasswordField } from '../components/PasswordField.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import { Alert, Button, Logo, TextField } from '../components/ui.jsx';
import { ApiError } from '../lib/api.js';
import { identityMessage, useAuth } from '../lib/auth.jsx';
import { useDocumentTitle } from '../lib/hooks.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate({ email, password, confirmPassword, mode }) {
  const errors = {};
  if (mode !== 'recovery') {
    if (!email) errors.username = 'Podaj adres e-mail.';
    else if (!EMAIL_PATTERN.test(email)) errors.username = 'Podaj prawidłowy adres e-mail.';
  }
  if (mode === 'forgot') return errors;

  if (!password) errors.password = 'Podaj hasło.';
  else if (mode !== 'login' && [...password].length < 8) errors.password = 'Hasło musi mieć co najmniej 8 znaków.';

  if (mode !== 'login') {
    if (!confirmPassword) errors.confirmPassword = 'Powtórz hasło.';
    else if (password !== confirmPassword) errors.confirmPassword = 'Hasła nie są takie same.';
  }
  return errors;
}

const TITLES = { login: 'Zaloguj się', register: 'Załóż konto', forgot: 'Nie pamiętasz hasła?', recovery: 'Ustaw nowe hasło' };

/** Ekran logowania, rejestracji i resetu hasła — konta obsługuje Netlify Identity (e-mail + hasło). */
export default function AuthPage({ mode }) {
  const needsConfirm = mode === 'register' || mode === 'recovery';
  useDocumentTitle(TITLES[mode]);

  const { login, register, requestPasswordRecovery, completeRecovery, notice } = useAuth();
  const location = useLocation();
  const usernameRef = useRef(null);
  const passwordRef = useRef(null);
  const confirmPasswordRef = useRef(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ mode, errors: {}, formError: null, info: null });
  const { errors, formError, info } = feedback.mode === mode ? feedback : { errors: {}, formError: null, info: null };
  const showProblems = (nextErrors, nextFormError = null, nextInfo = null) =>
    setFeedback({ mode, errors: nextErrors, formError: nextFormError, info: nextInfo });

  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) (mode === 'recovery' ? passwordRef : usernameRef).current?.focus();
  }, [mode]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;

    const email = username.trim();
    const problems = validate({ email, password, confirmPassword, mode });
    if (Object.keys(problems).length > 0) {
      showProblems(problems);
      (problems.username ? usernameRef : problems.password ? passwordRef : confirmPasswordRef).current?.focus();
      return;
    }

    setBusy(true);
    showProblems({});
    try {
      if (mode === 'login') await login(email, password, rememberMe);
      else if (mode === 'register') {
        const active = await register(email, password);
        if (!active) {
          setPassword('');
          setConfirmPassword('');
          showProblems({}, null, 'Konto zostało utworzone. Sprawdź skrzynkę e-mail i kliknij link potwierdzający, a potem zaloguj się.');
        }
      } else if (mode === 'forgot') {
        await requestPasswordRecovery(email);
        showProblems({}, null, 'Jeśli konto istnieje, wysłaliśmy link do ustawienia nowego hasła.');
      } else {
        await completeRecovery(password);
      }
      setBusy(false);
    } catch (err) {
      setBusy(false);
      showProblems({}, err instanceof ApiError ? err.message : identityMessage(err));
    }
  }

  return (
    <div className="auth-page flex min-h-dvh flex-col">
      <div className="flex justify-end p-3 sm:p-4">
        <ThemeToggle />
      </div>

      <main className="flex flex-1 flex-col items-center px-4 pb-20 pt-2 sm:justify-center sm:pt-0">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center text-center">
            <Link to="/" className="flex flex-col items-center" aria-label="MyFiszki — strona główna">
              <Logo className="size-14" />
              <span className="mt-4 font-serif text-4xl font-semibold tracking-tight">MyFiszki</span>
            </Link>
          </div>

          <div className="paper p-6 sm:p-8">
            <h1 className="font-serif text-2xl font-semibold tracking-tight">{TITLES[mode]}</h1>

            {notice ? (
              <Alert tone="info" className="mt-4">
                {notice}
              </Alert>
            ) : null}
            {info ? (
              <Alert tone="info" className="mt-4">
                {info}
              </Alert>
            ) : null}

            <form onSubmit={handleSubmit} noValidate className="mt-5 grid gap-4">
              {mode !== 'recovery' ? (
                <TextField
                  ref={usernameRef}
                  label="Adres e-mail"
                  name="email"
                  type="email"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  error={errors.username}
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={254}
                  required
                />
              ) : null}
              {mode !== 'forgot' ? (
                <PasswordField
                  ref={passwordRef}
                  label={mode === 'recovery' ? 'Nowe hasło' : undefined}
                  name="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  error={errors.password}
                  hint={needsConfirm ? 'Co najmniej 8 znaków.' : undefined}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                />
              ) : null}

              {mode === 'forgot' && <p className="text-sm text-muted">
                Jeśli konto istnieje, wyślemy link do ustawienia nowego hasła.
              </p>}
              {formError ? <Alert>{formError}</Alert> : null}

                      {needsConfirm ? (
                        <PasswordField
                          ref={confirmPasswordRef}
                          label="Powtórz hasło"
                          name="confirmPassword"
                          value={confirmPassword}
                          onChange={(event) => setConfirmPassword(event.target.value)}
                          error={errors.confirmPassword}
                          autoComplete="new-password"
                          required
                        />
                      ) : null}

              {mode === 'login' && import.meta.env.MODE === 'demo' && (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <input type="checkbox" className="size-5 accent-accent" checked={rememberMe}
                    onChange={(event) => setRememberMe(event.target.checked)} />
                  Zapamiętaj mnie
                </label>
              )}
              <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-1 w-full">
                {{ login: 'Zaloguj się', register: 'Załóż konto', forgot: 'Wyślij link', recovery: 'Zapisz hasło' }[mode]}
              </Button>
              {mode !== 'login' && mode !== 'recovery' && (
                <Link to="/login" state={location.state} className="flex min-h-11 items-center justify-center font-semibold text-accent underline">
                  Wróć do logowania
                </Link>
              )}
              {mode === 'login' ? (
                <Link to="/forgot-password" className="justify-self-center text-sm font-medium text-muted underline-offset-4 hover:underline">
                  Nie pamiętasz hasła?
                </Link>
              ) : null}
            </form>

          </div>

          {mode === 'login' ? (
          <p className="mt-6 text-center text-[15px] text-muted">
            Nie masz jeszcze konta?{' '}
            <Link
              to="/register"
              state={location.state}
              className="rounded font-semibold text-accent underline-offset-4 hover:underline"
            >
              Załóż konto
            </Link>
          </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
