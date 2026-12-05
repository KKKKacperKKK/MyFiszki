import { useRef, useState } from 'react';
import { Download, FileJson, Upload } from 'lucide-react';
import { ACCOUNT_IMPORT_LIMITS } from '../../../shared/constants.js';
import { ACCOUNT_BACKUP_FORMAT, DATA_BACKUP_VERSION } from '../../../shared/data-transfer.js';
import { parseCardImport } from '../../../shared/card-import.js';
import { api } from '../lib/api.js';
import { useToast } from './Toast.jsx';
import { Alert, Button, Spinner } from './ui.jsx';
import { Dialog } from './Dialog.jsx';

function fileSlug(value) {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'fiszki';
}

function exportFileName(name) {
  const now = new Date();
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  return `${fileSlug(name)}-${date}.json`;
}

export function DataExportDialog({ endpoint, name, onClose }) {
  const toast = useToast();
  const [includeDates, setIncludeDates] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function exportData() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const backup = await api(`${endpoint}?includeDates=${includeDates}`);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = exportFileName(name);
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      toast('Pobrano plik JSON.');
      onClose();
    } catch (err) {
      setError(err.message || 'Nie udało się przygotować eksportu.');
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Eksportuj do JSON"
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Anuluj</Button>
          <Button variant="primary" icon={Download} onClick={exportData} loading={busy}>
            Pobierz plik
          </Button>
        </>
      )}
    >
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          type="checkbox"
          checked={includeDates}
          onChange={(event) => setIncludeDates(event.target.checked)}
          className="mt-1 size-4 accent-accent"
        />
        <span>
          Dołącz daty nauki: terminy kolejnych powtórek i historię ocen.
          <span className="mt-1 block text-muted">Bez dat zachowane zostaną oceny postępów, ale nie historia ocen.</span>
          <span className="mt-1 block text-muted">Obrazki fiszek nie są eksportowane.</span>
        </span>
      </label>
      {error ? <Alert className="mt-4">{error}</Alert> : null}
    </Dialog>
  );
}

export function AccountImportDialog({ onClose, onImported }) {
  const fileInputRef = useRef(null);
  const [source, setSource] = useState(null);
  const [fileName, setFileName] = useState('');
  const [summary, setSummary] = useState(null);
  const [fileError, setFileError] = useState(null);
  const [importError, setImportError] = useState(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);

  async function chooseFile(file) {
    if (!file || busy) return;
    setSource(null);
    setSummary(null);
    setFileName(file.name);
    setFileError(null);
    setImportError(null);

    if (!/\.json$/i.test(file.name)) {
      setFileError('Wybierz plik z rozszerzeniem .json.');
      return;
    }
    if (file.size > ACCOUNT_IMPORT_LIMITS.fileSizeBytes) {
      setFileError('Plik kopii może mieć maksymalnie 25 MB.');
      return;
    }

    setReading(true);
    try {
      const text = await file.text();
      const backup = JSON.parse(text.replace(/^\uFEFF/, ''));
      let decks;
      let cards;
      if (backup?.format === ACCOUNT_BACKUP_FORMAT && backup?.version === DATA_BACKUP_VERSION && Array.isArray(backup.decks)) {
        decks = backup.decks.length;
        cards = backup.decks.reduce((total, deck) => total + (Array.isArray(deck.cards) ? deck.cards.length : 0), 0);
      } else {
        const legacy = parseCardImport(text, { maxCards: ACCOUNT_IMPORT_LIMITS.cardsPerDeck });
        if (legacy.error || legacy.problems.length) {
          throw new Error('Wybierz kopię konta lub prawidłowy plik fiszek JSON.');
        }
        decks = 1;
        cards = legacy.cards.length;
      }
      setSource(text);
      setSummary({ decks, cards });
    } catch (err) {
      setFileError(err instanceof SyntaxError ? 'Plik nie zawiera prawidłowego JSON-a.' : err.message);
    } finally {
      setReading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function importBackup() {
    if (source === null || busy) return;
    setBusy(true);
    setImportError(null);
    try {
      const result = await api('/data/import', { method: 'POST', body: source, contentType: 'text/plain' });
      await onImported(result);
    } catch (err) {
      setImportError(err.message || 'Nie udało się zaimportować kopii.');
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Importuj kopię konta"
      onClose={onClose}
      busy={busy}
      dismissOnBackdrop={false}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Anuluj</Button>
          <Button variant="primary" icon={Upload} onClick={importBackup} disabled={!source || reading || busy} loading={busy}>
            Importuj dane
          </Button>
        </>
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        aria-label="Wybierz kopię konta JSON"
        onChange={(event) => chooseFile(event.target.files?.[0])}
      />
      <p className="text-sm leading-relaxed text-muted">
        Zestawy i postępy zostaną dodane do konta; istniejące dane nie zostaną usunięte. Obecne ustawienia nauki pozostaną bez zmian.
      </p>
      <div className="mt-4 rounded-2xl border border-dashed border-line-strong bg-subtle/50 p-5 text-center">
        <FileJson className="mx-auto size-7 text-accent" aria-hidden="true" />
        <p className="mt-2 font-medium">Wybierz kopię konta, eksport zestawu lub plik fiszek</p>
        <p className="mt-1 text-sm text-muted">Maksymalnie 25 MB.</p>
        <Button
          className="mt-3"
          variant="secondary"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy || reading}
          data-autofocus
        >
          Wybierz plik
        </Button>
      </div>
      {fileName ? <p className="mt-3 truncate text-sm text-muted">{fileName}</p> : null}
      {reading ? (
        <p className="mt-3 flex items-center justify-center gap-2 text-sm text-muted" role="status">
          <Spinner className="size-4" /> Odczytywanie pliku…
        </p>
      ) : null}
      {fileError ? <Alert className="mt-3">{fileError}</Alert> : null}
      {importError ? <Alert className="mt-3">{importError}</Alert> : null}
      {summary ? (
        <p className="mt-3 text-sm font-medium" role="status">
          Wykryto {summary.decks} zestawów i {summary.cards} fiszek.
        </p>
      ) : null}
    </Dialog>
  );
}
