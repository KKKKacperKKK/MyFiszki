# Fiszki

Aplikacja internetowa do nauki z fiszek: własne zestawy, fiszki z obrazkami, odczyt na głos i tryb nauki z kartą obracaną w 3D.

| Warstwa | Technologia |
| --- | --- |
| Frontend | React 19, React Router, Tailwind CSS 4, Vite |
| Backend | Node.js, Express 5 (REST API) |
| Baza danych | Turso (libSQL/SQLite), dostęp wyłącznie z backendu |
| Obrazki | lokalne pliki developerskie; Netlify Blobs na wdrożeniu |

## Co potrafi

- **Konta wyłącznie na nazwę użytkownika i hasło.** Bez adresu e-mail, numeru telefonu, kodów weryfikacyjnych i logowania przez zewnętrzne serwisy. Hasła są haszowane algorytmem bcrypt, a sesja to token JWT.
- **Prywatne dane.** Każdy użytkownik widzi tylko własne zestawy, fiszki i obrazki.
- **Zestawy i fiszki.** Tworzenie, edycja i usuwanie (zawsze z potwierdzeniem). Fiszka ma awers, rewers i opcjonalny obrazek — wgrany z dysku, przeciągnięty, wklejony ze schowka albo podany jako adres URL.
- **Odczyt na głos.** Ikona głośnika po obu stronach każdej fiszki (Web Speech API przeglądarki), z przełącznikiem wolniejszego tempa `0,65×`. Język jest rozpoznawany automatycznie albo wybierany ręcznie — osobno dla awersu i rewersu.
- **Tryby nauki.** Klasyczny przegląd fiszek oraz „Lekcja” z partią 5–50 kart, samooceną, czterema ocenami i 5 przegródkami Leitnera. Postęp jest zapisywany osobno dla użytkownika; trudne fiszki można od razu edytować.
- **Wygląd.** Motyw jasny i ciemny, układ dopasowany do telefonu i komputera.

## Uruchomienie lokalne

### 1. Wymagania

**Node.js 22.13 lub nowszy**:

```bash
node -v
```

### 2. Zainstaluj zależności

W katalogu projektu:

```bash
npm ci
```

### 3. Skonfiguruj połączenie z Turso

Ustaw lokalnie zmienne `TURSO_DATABASE_URL` i `TURSO_AUTH_TOKEN` (np. w ignorowanym pliku `.env`). Aplikacja używa istniejącego schematu Turso i nie tworzy ani nie migruje tabel.

### 4. Uruchom aplikację

```bash
npm run dev
```

Frontend: <http://localhost:5173>, API: <http://localhost:3000/api/health>. Tryb developerski korzysta z Netlify Dev, a endpoint Identity jest przekazywany do połączonej witryny Netlify. Jeśli repozytorium nie jest jeszcze połączone z witryną Netlify, najpierw uruchom `netlify login` i `netlify link`. Lokalne pliki Blobs (obrazki i sekret JWT) są w ignorowanym katalogu `.local-data/`.

Zatrzymanie aplikacji: `Ctrl+C`.

## Konfiguracja (opcjonalna)

Ustaw `TURSO_DATABASE_URL` i `TURSO_AUTH_TOKEN` lokalnie oraz jako poufne zmienne środowiskowe witryny Netlify. Token jest używany wyłącznie przez backend. Dla wdrożenia ustaw również `JWT_SECRET` (minimum 32 losowe znaki).

| Zmienna | Domyślnie | Znaczenie |
| --- | --- | --- |
| `PORT` | `3000` | port serwera |
| `HOST` | `0.0.0.0` | adres, na którym serwer nasłuchuje |
| `TURSO_DATABASE_URL` | brak | adres istniejącej bazy Turso; używany tylko przez backend |
| `TURSO_AUTH_TOKEN` | brak | token uwierzytelniający Turso; przechowuj jako poufną zmienną środowiskową |
| `JWT_SECRET` | losowy, zapisany lokalnie w `.local-data/` lub na Netlify w Blobs | sekret do podpisywania tokenów (min. 32 znaki) |
| `JWT_EXPIRES_IN` | `7d` | czas ważności sesji |
| `BCRYPT_ROUNDS` | `12` | koszt haszowania haseł |
| `MAX_UPLOAD_MB` | `5` | maksymalny rozmiar obrazka |
| `TRUST_PROXY` | — | liczba serwerów pośredniczących (zwykle `1`), gdy aplikacja działa za nginx, Caddy itp. |
| `ALLOW_EMBEDDING` | — | `1` pozwala osadzić aplikację poza Netlify; na Netlify polityka CSP i `X-Frame-Options` w `netlify.toml` domyślnie zezwalają tylko na tę samą domenę |

## Wdrożenie na Netlify

1. Wypchnij repozytorium do GitHub, GitLab lub Bitbucket i zaimportuj je jako nową witrynę Netlify. Katalog bazowy pozostaw jako katalog główny repozytorium.
2. `netlify.toml` ustawia polecenie builda (`npm run build`), katalog publikacji (`dist`) i Node.js 22. Nie nadpisuj tych ustawień w panelu.
3. Włącz **Netlify Server**. Ta funkcja jest Early Access i wymaga planu z kredytami lub Enterprise.
4. Dodaj `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` i `JWT_SECRET` w ustawieniach zmiennych środowiskowych witryny. Nie zapisuj sekretów w repozytorium ani `netlify.toml`.
5. Wypchnij zmiany i po wdrożeniu sprawdź `/api/health`, a następnie zweryfikuj dane endpointem kontrolnym.

Backend jest obsługiwany przez Netlify Server pod `/api/*`; frontend jest publikowany jako statyczny build. Aplikacja nie uruchamia migracji ani nie zmienia schematu istniejącej bazy Turso.

Tymczasowy endpoint `GET /api/health/database-counts` zwraca liczniki tabel `users`, `decks` i `cards`. Po wdrożeniu oczekiwane wartości to odpowiednio `3`, `1` i `15`. Usuń endpoint po zakończeniu weryfikacji.

## Tryb deweloperski

```bash
npm run dev
```

`npm run dev` uruchamia Netlify Dev, a przez niego API i Vite. Otwórz <http://localhost:5173> (port Vite); wymagane są skonfigurowane zmienne połączenia z Turso oraz połączenie repozytorium z witryną Netlify dla Identity. Adres Identity dla kontekstu `dev` znajduje się w `netlify.toml` i powinien odpowiadać głównemu adresowi powiązanej witryny.

## Testy

```bash
npm test
```

`npm test` uruchamia testy logiki nauki, agregacji statystyk, kalendarza i lokalnego magazynu plików.

## Struktura projektu

```
fiszki/
├── server/                  backend (Express)
│   ├── index.js             start serwera
│   ├── app.js               składanie aplikacji: API, pliki frontendu, nagłówki, obsługa błędów
│   ├── db.js                współdzielony klient Turso/libSQL
│   ├── auth.js              bcrypt, JWT, middleware wymagające logowania
│   ├── validation.js        sprawdzanie danych wejściowych
│   ├── uploads.js           zapis i weryfikacja przesłanych obrazków
│   ├── blob-store.js        lokalne pliki developerskie / Netlify Blobs
│   ├── rate-limit.js        limity prób logowania i rejestracji
│   ├── routes/              auth.js, decks.js, cards.js — punkty końcowe API
│   └── sample-deck.js       przykładowy zestaw (+ sample-images/)
├── client/                  frontend (React)
│   ├── index.html
│   ├── public/              favicon, wczesne ustawienie motywu
│   └── src/
│       ├── pages/           AuthPage, DecksPage, DeckPage, StudyPage, AccountPage
│       ├── components/      FlipCard, SpeakButton, okna dialogowe, formularze, elementy interfejsu
│       ├── lib/             api.js, auth.jsx, speech.js (TTS), lang.js (wykrywanie języka), images.js
│       └── index.css        Tailwind, kolory obu motywów, animacja obrotu karty
├── tests/api.test.js        testy API
├── netlify/server/          backend Express dla Netlify Server
├── netlify.toml             konfiguracja builda, routingu i nagłówków
└── dist/                    zbudowany frontend (wynik `npm run build`)
```

## Baza danych

Schemat istnieje już w Turso. Aplikacja łączy się z nim przez `@libsql/client`; nie zawiera systemu migracji i nie uruchamia poleceń DDL przy starcie.

| Tabela | Najważniejsze kolumny |
| --- | --- |
| `users` | `username`, `username_key` (nazwa małymi literami, unikalna), `password_hash` (bcrypt), `token_version` |
| `decks` | `user_id` → `users`, `name`, `description`, `front_lang`, `back_lang` (język odczytu: `auto` albo np. `en-US`) |
| `cards` | `deck_id` → `decks`, `front`, `back`, `image_file` (lokalny plik albo klucz Netlify Blobs) albo `image_url`, `image_side`, `position` |
| `learning_progress` | klucz `user_id` + `card_id` + `direction`, `rating` (1–6), `next_review_at` |
| `review_log` | historia ocen: `user_id`, `card_id`, `direction`, `rating`, `reviewed_at` |

Usunięcie użytkownika usuwa jego zestawy, a usunięcie zestawu — jego fiszki (`ON DELETE CASCADE`); serwer kasuje przy tym pliki obrazków.

Kopie konta można eksportować i importować w **Konto → Kopia zapasowa**. Klient bazy nie jest używany przez frontend.

## API

Wszystkie adresy poza rejestracją, logowaniem, `/api/health` i tymczasowym `/api/health/database-counts` wymagają nagłówka `Authorization: Bearer <token>`.

| Metoda | Adres | Opis |
| --- | --- | --- |
| `POST` | `/api/auth/register` | rejestracja: `{ username, password }` → `{ token, user }` |
| `POST` | `/api/auth/login` | logowanie: `{ username, password }` → `{ token, user }` |
| `GET` | `/api/auth/me` | zalogowany użytkownik |
| `PUT` | `/api/auth/password` | zmiana hasła: `{ currentPassword, newPassword }` |
| `DELETE` | `/api/auth/account` | usunięcie konta: `{ password }` |
| `GET` | `/api/decks` | lista zestawów |
| `GET` | `/api/stats?timeZone=Europe/Warsaw` | statystyki nauki zalogowanego użytkownika we wskazanej strefie IANA |
| `POST` | `/api/decks` | nowy zestaw: `{ name, description?, frontLang?, backLang? }` |
| `POST` | `/api/decks/sample` | przykładowy zestaw |
| `GET` | `/api/decks/:id` | zestaw z fiszkami |
| `GET` | `/api/decks/:id/export?includeDates=true` | eksport zestawu do JSON (`includeDates` może być `true` lub `false`) |
| `GET` | `/api/decks/:id/lesson?limit=15` | wybór zaległych i nowych fiszek do lekcji (limit 1–50) |
| `POST` | `/api/decks/:id/lesson/:cardId/rate` | zapis oceny kierunku (1–6) i wpisu historii w jednej transakcji |
| `PATCH` | `/api/decks/:id` | edycja zestawu |
| `DELETE` | `/api/decks/:id` | usunięcie zestawu z fiszkami i obrazkami |
| `POST` | `/api/decks/:id/cards` | nowa fiszka: JSON `{ front, back, imageUrl?, imageSide? }` albo `multipart/form-data` z plikiem `image` |
| `POST` | `/api/decks/:id/cards/import` | import fiszek JSON (`polish` → awers, `english` → rewers; opcjonalnie `?skipDuplicates=true`) |
| `GET` | `/api/data/export?includeDates=true` | eksport zestawów, fiszek, postępów i ustawień nauki (`includeDates` może być `true` lub `false`) |
| `POST` | `/api/data/import` | import kopii konta, eksportu zestawu lub legacy pliku fiszek |
| `PATCH` | `/api/cards/:id` | edycja fiszki (`removeImage: true` usuwa obrazek) |
| `DELETE` | `/api/cards/:id` | usunięcie fiszki |
| `GET` | `/api/cards/:id/image` | obrazek wgrany do fiszki |
| `GET` | `/api/health` | kontrola działania serwera |
| `GET` | `/api/health/database-counts` | tymczasowa weryfikacja liczby wierszy w `users`, `decks` i `cards`; usuń po sprawdzeniu wdrożenia |

Błędy mają postać `{ "error": { "code", "message", "fields"? } }`.

### Import fiszek z JSON

W widoku istniejącego zestawu wybierz **Importuj z JSON**. Dotychczasowy format listy lub obiektu `cards` z polami `polish` i `english` pozostaje obsługiwany (do 2 MB). Obsługiwany jest też eksport zestawu z aplikacji (do 25 MB), który może odtworzyć postępy i historię ocen. Jeżeli w eksporcie pominięto daty, zachowane zostaną oceny postępów, powtórki będą od razu do wykonania, a historia ocen nie zostanie odtworzona. Duplikaty w pliku i zestawie trzeba jawnie pominąć lub anulować.

W **Konto → Kopia zapasowa** można eksportować wszystkie zestawy i importować pełną kopię, eksport pojedynczego zestawu albo legacy plik fiszek (wtedy powstanie zestaw „Import z JSON”). Import dodaje zestawy jako nowe, nie usuwa istniejących danych i zachowuje bieżące ustawienia nauki. Obrazki fiszek nie są eksportowane.

```json
{
  "cards": [
    { "polish": "dom", "english": "house" },
    { "polish": "kot", "english": "cat" }
  ]
}
```

## Bezpieczeństwo

- **Hasła:** bcrypt (koszt 12), od 8 znaków do 72 bajtów. Hasło w postaci jawnej nie jest nigdzie zapisywane.
- **Sesja:** token JWT (HS256, ważny 7 dni) przesyłany w nagłówku `Authorization`. Sekret jest losowany przy pierwszym starcie. Zmiana hasła unieważnia wszystkie wcześniej wydane tokeny.
- **Izolacja danych:** każde zapytanie o zestaw, fiszkę lub obrazek zawiera warunek na właściciela. Cudzy zasób zwraca `404` — tak samo jak nieistniejący.
- **Limity:** 8 nieudanych logowań na 15 minut dla pary adres IP + nazwa użytkownika, 60 dla adresu IP, 30 nowych kont na godzinę z jednego adresu IP.
- **Obrazki:** typ pliku jest sprawdzany po zawartości (JPG, PNG, WebP, GIF, AVIF; SVG jest odrzucany), pliki dostają losowe nazwy i są wydawane tylko właścicielowi.
- **Przeglądarka:** polityka CSP bez skryptów i stylów wpisanych w HTML, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`.

Świadome kompromisy:

- Token jest przechowywany w `localStorage`. Dzięki temu aplikacja nie jest podatna na ataki CSRF i działa także osadzona w ramce; przed kradzieżą tokenu chroni ścisła polityka CSP i to, że treść użytkowników jest zawsze wyświetlana jako tekst.
- Zapomnianego hasła nie da się odzyskać — to bezpośredni skutek braku adresu e-mail. Hasło można zmienić po zalogowaniu (menu konta).
- Wylogowanie usuwa token z przeglądarki. Wylogowanie ze wszystkich urządzeń naraz zapewnia zmiana hasła.
- Obrazek podany jako adres URL przeglądarka pobiera bezpośrednio z zewnętrznego serwera (bez nagłówka `Referer`); serwer aplikacji go nie kopiuje.
- Liczniki limitów są trzymane w pamięci procesu, więc aplikacja jest przewidziana do pracy w jednej instancji.

## Odczyt na głos

Aplikacja korzysta z syntezatora mowy wbudowanego w przeglądarkę (`speechSynthesis`), więc lista dostępnych głosów zależy od systemu i przeglądarki. Jeśli dla wybranego języka nie ma głosu, aplikacja o tym informuje. Głosy można doinstalować w ustawieniach systemu (Windows: *Czas i język → Mowa*, macOS: *Dostępność → Zawartość mówiona*, Android: *Zamiana tekstu na mowę*).

Przycisk `1×` obok głośnika przełącza na wolniejsze tempo `0,65×`; ponowne kliknięcie przywraca normalne tempo. Wybór jest zapamiętywany w tej przeglądarce i dotyczy wszystkich fiszek.

Język odczytu ustawia się dla zestawu, osobno dla awersu i rewersu: w oknie **Edytuj zestaw** albo ikoną języka w trybie nauki. W trybie **Automatycznie** język jest rozpoznawany na podstawie treści wszystkich fiszek w zestawie. Jest to heurystyka: pewnie rozpoznaje teksty ze znakami diakrytycznymi i całe zdania, a przy kilku krótkich słowach może się pomylić — wtedy wystarczy wybrać język ręcznie.

## Skróty w trybie nauki

| Działanie | Klawiatura | Mysz / dotyk |
| --- | --- | --- |
| Odwrócenie fiszki | `Spacja` lub `Enter` | kliknięcie lub dotknięcie karty |
| Następna fiszka | `→` | przycisk „Następna”, przesunięcie palcem w lewo |
| Poprzednia fiszka | `←` | przycisk „Poprzednia”, przesunięcie palcem w prawo |

## Rozwiązywanie problemów

| Objaw | Rozwiązanie |
| --- | --- |
| Backend nie łączy się z bazą | Sprawdź poufne zmienne `TURSO_DATABASE_URL` i `TURSO_AUTH_TOKEN` w środowisku uruchomieniowym. |
| Netlify nie uruchamia backendu | Sprawdź dostęp do Netlify Server (Early Access) i czy plik `netlify/server/index.mjs` jest w repozytorium. |
| „Frontend nie został jeszcze zbudowany” | Uruchom `npm run build`. |
| Głośnik nie czyta albo czyta ze złym akcentem | Sprawdź, czy system ma głos dla danego języka, i wybierz język ręcznie w ustawieniach zestawu. |
| Obrazek z adresu URL się nie wyświetla | Adres musi prowadzić bezpośrednio do pliku graficznego, a serwer, z którego pochodzi, musi pozwalać na jego wyświetlanie na innych stronach. |
