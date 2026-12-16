import { Row, Space } from '../components/Space.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import { navigationScales, usePreferences } from '../lib/preferences.jsx';
import { useId, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Dialog } from '../components/Dialog.jsx';
import { AccountImportDialog, DataExportDialog } from '../components/DataTransferDialogs.jsx';
import { PasswordField } from '../components/PasswordField.jsx';
import { useToast } from '../components/Toast.jsx';
import { Alert, Button, ButtonLink, TextField } from '../components/ui.jsx';
import { identityMessage, useAuth } from '../lib/auth.jsx';
import { useDocumentTitle } from '../lib/hooks.js';
import { cardsLabel, decksLabel } from '../lib/utils.js';

const dateFormat = new Intl.DateTimeFormat('pl-PL', { dateStyle: 'long' });

function Section({ title, children, id }) {
  return (
    <section id={id} className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
      <h2 className="font-serif text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function ChangePasswordForm() {
  const { user, changePassword } = useAuth();
  const toast = useToast();
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [formError, setFormError] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    if ([...newPassword].length < 8) {
      setError('Hasło musi mieć co najmniej 8 znaków.');
      return;
    }
    setBusy(true);
    setError(null);
    setFormError(null);
    try {
      await changePassword(newPassword);
      setNewPassword('');
      toast('Hasło zostało zmienione.');
    } catch (err) {
      setFormError(identityMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-4 grid gap-4">
      <input type="text" name="username" autoComplete="username" value={user.email ?? user.username} readOnly hidden />
      <PasswordField
        label="Nowe hasło"
        name="new-password"
        value={newPassword}
        onChange={(event) => setNewPassword(event.target.value)}
        error={error}
        hint="Co najmniej 8 znaków."
        autoComplete="new-password"
      />
      {formError ? <Alert>{formError}</Alert> : null}
      <div>
        <Button type="submit" variant="primary" loading={busy}>
          Zmień hasło
        </Button>
      </div>
    </form>
  );
}

function DeleteAccountDialog({ onClose }) {
  const { user, deleteAccount } = useAuth();
  const navigate = useNavigate();
  const formId = useId();
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    if (confirmText.trim().toUpperCase() !== 'USUŃ') {
      setError('Wpisz USUŃ, aby potwierdzić.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Usunąć konto?"
      size="sm"
      busy={busy}
      dismissOnBackdrop={false}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Anuluj
          </Button>
          <Button variant="danger" type="submit" form={formId} loading={busy}>
            Usuń konto na zawsze
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="grid gap-4">
        <p className="text-[15px] leading-relaxed text-muted text-pretty">
          Konto <strong className="font-semibold text-ink wrap-anywhere">{user.email ?? user.username}</strong> zostanie trwale usunięte razem ze
          wszystkimi zestawami, fiszkami i obrazkami. Tej operacji nie można cofnąć.
        </p>
        <TextField
          label="Wpisz USUŃ, aby potwierdzić"
          name="confirm-delete"
          value={confirmText}
          onChange={(event) => setConfirmText(event.target.value)}
          error={error}
          autoComplete="off"
          data-autofocus
        />
      </form>
    </Dialog>
  );
}

/** Ustawienia konta: zmiana hasła i usunięcie konta. */
export default function AccountPage() {
  useDocumentTitle('Profil');
  const { user, logout } = useAuth();
  const preferences = usePreferences();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [transferDialog, setTransferDialog] = useState(null);

  return (
    <div>
        <Space label="Profil" title="Twoje ustawienia" art="riko">
          <Row label="Mój profil" detail="Awatar i odznaki" to="/statistics/profile" />
          <ButtonLink to="/statistics/profile#gear" className="w-full">Zarządzaj postacią</ButtonLink>
          <Row label="Nauka" detail="Odstępy powtórek" to="/study-settings" />
          <div className="flex min-h-14 items-center justify-between">Motyw <ThemeToggle /></div>
          <label className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-t border-line">
            Rozmiar menu
            <select className="rounded-lg border border-line bg-surface px-3 py-2"
              value={preferences.navigationScale} onChange={event => preferences.update({ navigationScale: Number(event.target.value) })}>
              {navigationScales.map(scale => <option key={scale} value={scale}>{scale}%</option>)}
            </select>
          </label>
          {Object.entries({ riko: 'Pokaż Riko', comments:'Komentarze Riko', animations:'Animacje Riko', rewards: 'Pokaż XP i nagrody', reduce: 'Ogranicz ruch' }).map(([key, title]) =>
            <label key={key} className="flex min-h-12 cursor-pointer items-center justify-between border-t border-line">
              {title}<input type="checkbox" className="size-5 accent-accent" checked={preferences[key]} onChange={e => preferences.update({ [key]: e.target.checked })} />
            </label>)}
          <p className="text-sm text-muted">Ukrycie nagród nie usuwa postępów. Ustawienia dotyczą tego urządzenia.</p>
          {preferences.localOnly && <p role="alert">Ustawienia są dostępne tylko do zamknięcia strony.</p>}
          <Row label="Konto" detail="Hasło i dane" to="#dane-konta" />
          <Button className="mt-auto" variant="primary" onClick={() => preferences.update({ riko: false, reduce: true, rewards: false })}>Wybierz tryb spokojny</Button>
        </Space>
        <div className="mx-auto mt-8 grid max-w-2xl gap-4">
        <Section id="dane-konta" title="Dane konta">
          <Button className="mt-3" onClick={() => logout().catch(() => toast('Nie udało się potwierdzić wylogowania.', { type: 'error' }))}>Wyloguj się</Button>
          <dl className="mt-4 grid gap-3 text-[15px] sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted">Adres e-mail</dt>
              <dd className="mt-0.5 font-medium wrap-anywhere">{user.email ?? user.username}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Konto założone</dt>
              <dd className="mt-0.5 font-medium">{dateFormat.format(new Date(user.createdAt))}</dd>
            </div>
          </dl>
        </Section>

        <Section id="kopia" title="Kopia zapasowa">
          <p className="mt-2 text-[15px] leading-relaxed text-muted text-pretty">
            Eksport obejmuje zestawy, fiszki, postępy, historię ocen i ustawienia nauki. Obrazki nie są eksportowane.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button variant="secondary" icon={Download} onClick={() => setTransferDialog('export')}>
              Eksportuj konto JSON
            </Button>
            <Button variant="secondary" icon={Upload} onClick={() => setTransferDialog('import')}>
              Importuj kopię JSON
            </Button>
          </div>
        </Section>

        <Section title="Zmiana hasła">
          <ChangePasswordForm />
        </Section>

        <Section title="Usunięcie konta">
          <p className="mt-2 text-[15px] leading-relaxed text-muted text-pretty">
            Usunięcie konta kasuje wszystkie Twoje zestawy, fiszki i przesłane obrazki. Tej operacji nie można cofnąć.
          </p>
          <Button variant="danger-outline" onClick={() => setDeleting(true)} className="mt-4">
            Usuń konto
          </Button>
        </Section>
      </div>

      {transferDialog === 'export' ? (
        <DataExportDialog
          endpoint="/data/export"
          name="kopia-konta"
          onClose={() => setTransferDialog(null)}
        />
      ) : null}
      {transferDialog === 'import' ? (
        <AccountImportDialog
          onClose={() => setTransferDialog(null)}
          onImported={({ decks, cards }) => {
            setTransferDialog(null);
            toast(`Dodano ${decksLabel(decks)} i ${cardsLabel(cards)}.`);
          }}
        />
      ) : null}
      {deleting ? <DeleteAccountDialog onClose={() => setDeleting(false)} /> : null}
    </div>
  );
}
