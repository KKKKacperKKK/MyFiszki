import { useRef, useState } from 'react';
import { Clipboard, FileJson, Upload } from 'lucide-react';
import { api } from '../lib/api.js';
import { cx } from '../lib/utils.js';
import { cardImportFileProblem, parseCardImport } from '../../../shared/card-import.js';
import { Dialog } from './Dialog.jsx';
import { Alert, Button, IconButton, Spinner } from './ui.jsx';

const EXAMPLE_JSON = JSON.stringify({
  cards: [
    { polish: 'dom', english: 'house' },
    { polish: 'kot', english: 'cat' },
  ],
}, null, 2);

function ExampleLink() {
  const href = `data:application/json;charset=utf-8,${encodeURIComponent(EXAMPLE_JSON)}`;
  return (
    <a
      href={href}
      download="przykladowe-fiszki.json"
      className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <FileJson className="size-4" aria-hidden="true" />
      Pobierz przykładowy plik
    </a>
  );
}

export function CardImportHelpDialog({ onClose }) {
  const [copyStatus, setCopyStatus] = useState(null);

  async function copyExample() {
    try {
      await navigator.clipboard.writeText(EXAMPLE_JSON);
      setCopyStatus('Skopiowano przykład.');
    } catch {
      setCopyStatus('Nie udało się skopiować przykładu. Zaznacz go i skopiuj ręcznie.');
    }
  }

  return (
    <Dialog
      title="Format pliku JSON"
      onClose={onClose}
      size="sm"
      footer={(
        <>
          <ExampleLink />
          <Button variant="primary" onClick={onClose}>Gotowe</Button>
        </>
      )}
    >
      <p className="text-sm leading-relaxed text-muted">
        Plik może zawierać listę fiszek albo obiekt z polem <code>cards</code>. Każda fiszka wymaga pól
        <code> polish</code> i <code>english</code>. Można też wczytać eksport zestawu z aplikacji, który zawiera awers, rewers
        oraz zapisany postęp. Dodatkowe pola w zwykłym pliku są pomijane.
      </p>
      <pre className="mt-4 max-h-64 overflow-auto rounded-xl bg-subtle p-3 text-xs leading-relaxed text-ink">
        <code>{EXAMPLE_JSON}</code>
      </pre>
      <Button className="mt-3" variant="secondary" icon={Clipboard} onClick={copyExample} data-autofocus>
        Kopiuj przykład
      </Button>
      {copyStatus ? <p className="mt-2 text-sm text-muted" role="status">{copyStatus}</p> : null}
    </Dialog>
  );
}

export function CardImportDialog({ deckId, existingCards, onClose, onImported }) {
  const fileInputRef = useRef(null);
  const [source, setSource] = useState(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState(null);
  const [fileError, setFileError] = useState(null);
  const [importError, setImportError] = useState(null);
  const [serverDuplicateIndexes, setServerDuplicateIndexes] = useState([]);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function chooseFile(file) {
    if (!file || busy) return;
    setSource(null);
    setPreview(null);
    setFileName(file.name);
    setFileError(null);
    setImportError(null);
    setServerDuplicateIndexes([]);

    const problem = cardImportFileProblem(file);
    if (problem) {
      setFileError(problem);
      return;
    }

    setReading(true);
    try {
      const text = await file.text();
      const result = parseCardImport(text, { existingCards });
      setSource(text);
      setPreview(result);
      setFileError(result.error);
    } catch {
      setFileError('Nie udało się odczytać wybranego pliku.');
    } finally {
      setReading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function importCards() {
    if (!preview || preview.error || preview.problems.length || source === null || busy) return;

    const duplicateIndexes = new Set([
      ...preview.duplicates.map(({ index }) => index),
      ...serverDuplicateIndexes,
    ]);
    const skipDuplicates = duplicateIndexes.size > 0;
    setBusy(true);
    setImportError(null);
    try {
      const path = `/decks/${deckId}/cards/import${skipDuplicates ? '?skipDuplicates=true' : ''}`;
      const result = await api(path, { method: 'POST', body: source, contentType: 'text/plain' });
      await onImported(result);
    } catch (error) {
      if (error.code === 'duplicates_found' && error.fields?.duplicateIndexes) {
        const indexes = error.fields.duplicateIndexes.split(',').map(Number).filter(Number.isInteger);
        setServerDuplicateIndexes(indexes);
      }
      setImportError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const duplicateRows = new Map((preview?.duplicates ?? []).map((duplicate) => [duplicate.index, duplicate]));
  for (const index of serverDuplicateIndexes) {
    if (!duplicateRows.has(index)) duplicateRows.set(index, { index, source: 'deck' });
  }
  const duplicateCount = duplicateRows.size;
  const isValid = Boolean(preview && !preview.error && preview.problems.length === 0 && source !== null);
  const canImport = isValid && !reading && !busy;

  return (
    <Dialog
      title="Importuj fiszki z JSON"
      onClose={onClose}
      busy={busy}
      size="md"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Anuluj</Button>
          <Button variant="primary" icon={Upload} onClick={importCards} disabled={!canImport} loading={busy}>
            {duplicateCount ? 'Pomiń duplikaty i importuj' : 'Importuj'}
          </Button>
        </>
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        aria-label="Wybierz plik JSON"
        onChange={(event) => chooseFile(event.target.files?.[0])}
      />
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          chooseFile(event.dataTransfer.files?.[0]);
        }}
        className={cx(
          'rounded-2xl border border-dashed p-5 text-center transition-colors',
          dragging ? 'border-accent bg-accent-soft' : 'border-line-strong bg-subtle/50',
        )}
      >
        <FileJson className="mx-auto size-7 text-accent" aria-hidden="true" />
        <p className="mt-2 font-medium">Upuść plik JSON lub wybierz go z urządzenia</p>
        <p className="mt-1 text-sm text-muted">Zwykły plik do 2 MB, eksport zestawu do 25 MB.</p>
        <Button
          className="mt-3"
          variant="secondary"
          onClick={() => fileInputRef.current?.click()}
          data-autofocus
          disabled={busy || reading}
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

      {preview && !preview.error ? (
        <div className="mt-4 space-y-3" aria-live="polite">
          <p className="text-sm font-medium">
            Wykryto {preview.totalCards} fiszek; poprawnych: {preview.cards.length}.
          </p>

          {preview.problems.length ? (
            <section className="rounded-xl border border-danger/30 bg-danger-soft p-3" aria-label="Nieprawidłowe fiszki">
              <h3 className="font-semibold text-danger">Popraw plik i wybierz go ponownie:</h3>
              <ol className="mt-2 max-h-40 list-inside list-decimal space-y-1 overflow-y-auto text-sm text-ink">
                {preview.problems.map(({ index, reason }) => <li key={index}>Fiszka {index}: {reason}</li>)}
              </ol>
            </section>
          ) : null}

          {duplicateCount ? (
            <section className="rounded-xl border border-warning/40 bg-warning-soft p-3" aria-label="Duplikaty">
              <h3 className="font-semibold">Duplikaty ({duplicateCount})</h3>
              <p className="mt-1 text-sm text-muted">Możesz je pominąć przy imporcie albo anulować całą operację.</p>
              <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-sm">
                {[...duplicateRows.values()].sort((a, b) => a.index - b.index).map((duplicate) => (
                  <li key={duplicate.index}>
                    Fiszka {duplicate.index}: {duplicate.source === 'deck' ? 'już istnieje w zestawie' : `powtarza fiszkę ${duplicate.duplicateOfIndex} w pliku`}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {preview.cards.length ? (
            <section aria-label="Podgląd fiszek">
              <h3 className="font-semibold">Podgląd pierwszych {Math.min(5, preview.cards.length)} fiszek</h3>
              <ol className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                {preview.cards.slice(0, 5).map(({ index, polish, english }) => (
                  <li key={index} className="grid gap-1 rounded-xl border border-line bg-surface p-3 text-sm sm:grid-cols-2 sm:gap-3">
                    <p className="min-w-0 whitespace-pre-wrap wrap-anywhere"><span className="text-muted">Awers: </span>{polish}</p>
                    <p className="min-w-0 whitespace-pre-wrap wrap-anywhere"><span className="text-muted">Rewers: </span>{english}</p>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
