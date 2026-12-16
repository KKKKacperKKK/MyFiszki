import { useState } from 'react';
import { BarChart3, EllipsisVertical, Layers, Pencil, Play, Plus, Sparkles, Trash2, WifiOff } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Space } from '../components/Space.jsx';
import { DeckFormDialog } from '../components/DeckFormDialog.jsx';
import { ConfirmDialog } from '../components/Dialog.jsx';
import { Menu, MenuItem } from '../components/Menu.jsx';
import { useToast } from '../components/Toast.jsx';
import { Button, ButtonLink, IconButton, Skeleton, StatePanel } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useDocumentTitle, useFetch } from '../lib/hooks.js';
import { cardsLabel, decksLabel, timeAgo, withCardsPhrase } from '../lib/utils.js';

function DeckTile({ deck, onEdit, onDelete }) {
  return (
    <li className="deck-tile group relative flex min-h-52 flex-col rounded-3xl border border-line bg-surface p-5 transition-[border-color,box-shadow,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-accent/35 hover:shadow-pop focus-within:border-accent/50 focus-within:ring-2 focus-within:ring-accent/20">
      <img className="deck-art" alt="" loading="lazy" src={`/art/${['boat','bag','leaf'][deck.id % 3]}.webp`} />
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 font-serif text-xl font-semibold leading-snug tracking-tight wrap-anywhere">
            <Link
              to={`/decks/${deck.id}`}
              className="outline-hidden after:absolute after:inset-0 after:rounded-3xl focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent"
            >
              {deck.name}
            </Link>
          </h2>
          {Number.isInteger(deck.dueCount) && deck.dueCount > 0 ? (
            <span className="relative z-10 mt-2 inline-flex min-h-7 items-center rounded-full bg-warning-soft px-2.5 text-xs font-semibold text-warning">
              Do powtórki · {deck.dueCount}
            </span>
          ) : null}
        </div>
        <Menu
          label={`Opcje zestawu ${deck.name}`}
          className="-mr-2 -mt-2 shrink-0"
          trigger={(props) => <IconButton label={`Opcje zestawu ${deck.name}`} icon={EllipsisVertical} size="sm" {...props} />}
        >
          <MenuItem icon={Pencil} onSelect={onEdit}>
            Edytuj zestaw
          </MenuItem>
          <MenuItem icon={Trash2} danger onSelect={onDelete}>
            Usuń zestaw
          </MenuItem>
        </Menu>
      </div>

      {deck.description ? <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted wrap-anywhere">{deck.description}</p> : null}

      <div className="mt-auto flex items-end justify-between gap-3 pt-5">
        <p className="min-w-0 text-[13px] leading-5 text-muted sm:text-sm">
          <span className="font-medium text-ink">{cardsLabel(deck.cardCount)}</span>
          <span className="mx-1.5" aria-hidden="true">
            ·
          </span>
          {timeAgo(deck.updatedAt)}
        </p>
        {deck.cardCount > 0 ? (
          <ButtonLink to={`/decks/${deck.id}/study`} variant="primary" size="sm" icon={Play} className="relative z-10" aria-label={`Ucz się: ${deck.name}`}>
            Ucz się
          </ButtonLink>
        ) : null}
      </div>
    </li>
  );
}

/** Strona główna po zalogowaniu: lista zestawów zalogowanego użytkownika. */
export default function DecksPage() {
  useDocumentTitle('Zestawy');

  const navigate = useNavigate();
  const toast = useToast();
  const { status, data, error, reload, setData } = useFetch('/decks');
  const [dialog, setDialog] = useState(null); // { type: 'create' } | { type: 'edit' | 'delete', deck }
  const [query, search] = useState('');
  const [addingSample, setAddingSample] = useState(false);

  const decks = data?.decks ?? [];
  const totalCards = decks.reduce((sum, deck) => sum + deck.cardCount, 0);

  async function addSampleDeck() {
    setAddingSample(true);
    try {
      const { deck } = await api('/decks/sample', { method: 'POST' });
      navigate(`/decks/${deck.id}`);
    } catch (err) {
      toast(err.message, { type: 'error' });
      setAddingSample(false);
    }
  }

  async function deleteDeck(deck) {
    await api(`/decks/${deck.id}`, { method: 'DELETE' });
    setData((current) => ({ decks: current.decks.filter((item) => item.id !== deck.id) }));
    setDialog(null);
    toast(`Usunięto zestaw „${deck.name}”.`);
  }

  function handleSaved(saved) {
    if (dialog.type === 'create') {
      navigate(`/decks/${saved.id}`); // nowy zestaw otwieramy od razu, żeby można było dodać fiszki
      return;
    }
    // Zmieniony zestaw trafia na początek listy — tak jak po ponownym wczytaniu strony.
    setData((current) => ({ decks: [saved, ...current.decks.filter((item) => item.id !== saved.id)] }));
    setDialog(null);
    toast('Zapisano zmiany.');
  }

  return (
    <>
      {decks.length > 0 && <Space title="Moje zestawy">
        <ul className="deck-list">
          {decks.slice(0,4).map((deck,i) => <li key={deck.id}>
            <Link to={'/decks/' + deck.id}>
              <img src={'/art/' + ['boat','bag','leaf','book'][i] + '.webp'} width="66" height="66" alt="" />
              <span><strong>{deck.name}</strong>{cardsLabel(deck.cardCount)}</span>
              <span className="ml-auto text-2xl text-accent" aria-hidden="true">›</span>
            </Link>
          </li>)}
        </ul>
        <Link className="cta mt-auto" to="#biblioteka">Szukaj, dodaj lub importuj</Link>
      </Space>}
      <div id="biblioteka" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          {decks.length ? <h2 className="text-3xl">Biblioteka</h2> : <h1 className="text-4xl">Twoje zestawy</h1>}
          <p className="mt-1.5 min-h-6 text-sm leading-6 text-muted sm:text-[15px]">
            {status === 'ready' && decks.length > 0 ? `${decksLabel(decks.length)} · ${cardsLabel(totalCards)}` : null}
          </p>
        </div>
        {status === 'ready' ? (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <ButtonLink to="/account#kopia" variant="secondary">Importuj</ButtonLink>
            <ButtonLink to="/statistics" variant="secondary" icon={BarChart3}>Statystyki</ButtonLink>
            {decks.length > 0 ? (
              <Button variant="primary" icon={Plus} onClick={() => setDialog({ type: 'create' })}>
                Nowy zestaw
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-8">
        {status === 'loading' ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Wczytywanie zestawów">
            {[0, 1, 2].map((item) => (
              <Skeleton key={item} className="h-40 rounded-2xl" />
            ))}
          </div>
        ) : null}

        {status === 'error' ? (
          <StatePanel
            icon={WifiOff}
            title="Nie udało się wczytać zestawów"
            actions={
              <Button variant="primary" onClick={reload}>
                Spróbuj ponownie
              </Button>
            }
          >
            {error.message}
          </StatePanel>
        ) : null}

        {status === 'ready' && decks.length === 0 ? (
          <StatePanel
            icon={Layers}
            title="Nie masz jeszcze żadnego zestawu"
            className="rounded-3xl border border-dashed border-line-strong bg-surface shadow-sm"
            actions={
              <>
                <Button variant="primary" icon={Plus} onClick={() => setDialog({ type: 'create' })}>
                  Utwórz zestaw
                </Button>
                <Button icon={Sparkles} onClick={addSampleDeck} loading={addingSample}>
                  Dodaj przykładowy zestaw
                </Button>
              </>
            }
          >
            Utwórz pierwszy zestaw i dodaj do niego fiszki albo zacznij od gotowego przykładu, żeby zobaczyć, jak działa tryb nauki.
          </StatePanel>
        ) : null}

        {status === 'ready' && decks.length > 0 ? (
          <>
          <input type="search" className="mb-5 min-h-12 w-full rounded-xl border border-line-strong bg-surface px-4" aria-label="Szukaj zestawu" placeholder="Szukaj zestawu" value={query} onChange={event => search(event.target.value)} />
          <ul className="deck-results grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {decks.filter(deck => deck.name.toLocaleLowerCase('pl').includes(query.trim().toLocaleLowerCase('pl'))).map((deck) => (
              <DeckTile
                key={deck.id}
                deck={deck}
                onEdit={() => setDialog({ type: 'edit', deck })}
                onDelete={() => setDialog({ type: 'delete', deck })}
              />
            ))}
          </ul>
          <p role="status" className="no-results">Brak pasujących zestawów.</p>
          </>
        ) : null}
      </div>

      {dialog?.type === 'create' || dialog?.type === 'edit' ? (
        <DeckFormDialog deck={dialog.deck} onClose={() => setDialog(null)} onSaved={handleSaved} />
      ) : null}

      {dialog?.type === 'delete' ? (
        <ConfirmDialog
          title="Usunąć zestaw?"
          confirmLabel="Usuń zestaw"
          onConfirm={() => deleteDeck(dialog.deck)}
          onClose={() => setDialog(null)}
        >
          Zestaw <strong className="font-semibold text-ink wrap-anywhere">„{dialog.deck.name}”</strong> zostanie trwale usunięty
          {withCardsPhrase(dialog.deck.cardCount)}. Tej operacji nie można cofnąć.
        </ConfirmDialog>
      ) : null}
    </>
  );
}
