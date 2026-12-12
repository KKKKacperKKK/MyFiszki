# Audyt architektury i kontraktów API

Źródło: raport z sekcji 4 pakietu MYFISZKI_AUDIT_MATERIALS, stan źródeł z etapu 02. Numery linii dotyczą rewizji analizowanej w raporcie. Ustalenia pochodzą z odczytu statycznego.

Powiązane dokumenty: [rejestr ustaleń](findings.md), [audyt nauki](learning.md), [audyt bezpieczeństwa](security.md).

## 1. Podsumowanie techniczne

MyFiszki ma frontend React/Vite i jeden backend Express uruchamiany lokalnie lub przez Netlify Server. Oba punkty wejścia backendu korzystają z `createApp`, więc rejestrują te same **26 jawnych operacji REST**. Express odpowiada za uwierzytelnianie, własność zasobów, walidację, zapis i serializację. Turso/libSQL przechowuje dane aplikacji, a pliki obrazów trafiają do Netlify Blobs lub lokalnego magazynu. [Składanie aplikacji](../../server/app.js#L80) · [Wejście lokalne](../../server/index.js#L12) · [Wejście Netlify](../../netlify/server/index.mjs#L5)

Najważniejsze ustalenie dla przebudowy dotyczy ścieżki nauki. **Klasyczna nauka przechowuje przebieg sesji w przeglądarce. Lekcja zapisuje każdą ocenę w bazie i po zapisie uzgadnia kolejkę z serwerem.** Ekran lekcji pobiera powtórki przez `/api/decks/calendar/reviews`. Osobne `GET /api/decks/:deckId/lesson` jest nadal zarejestrowane i występuje w testach, ale obecny frontend go nie wywołuje. Testowanie wyłącznie tego endpointu pominęłoby rzeczywisty odczyt kolejki. [Klasyczna sesja](../../client/src/pages/StudyPage.jsx#L83) · [Start lekcji](../../client/src/pages/LessonPage.jsx#L496) · [Odczyt po ocenie](../../client/src/pages/LessonPage.jsx#L314) · [Osobna trasa lekcji](../../server/routes/decks.js#L257)

Dwie rozbieżności warto rozstrzygnąć przed przebudową. Eksport konta zawiera ustawienia interwałów, które import waliduje, lecz pomija przy zapisie. Ponadto wersjonowane reguły Netlify pomijają bezpośrednie wejścia na trzy aktywne trasy React. Faktyczne zachowanie tych wejść na wdrożeniu pozostaje do weryfikacji. [Eksport ustawień](../../shared/data-transfer.js#L69) · [Walidacja kopii](../../server/routes/data.js#L73) · [Zapis importu](../../server/routes/data.js#L165) · [Reguły Netlify](../../client/public/_redirects#L1)

## 2. Schemat architektury Mermaid

```mermaid
flowchart LR
    subgraph Browser["Przeglądarka"]
        Router["React Router i ekrany"]
        State["AuthProvider, ToastProvider, stan widoków"]
        HTTP["api / apiBlob"]
        Local["Web Speech, localStorage, cache obrazów"]
        Router --> State
        Router --> HTTP
        Router --> Local
    end

    Dev["Netlify Dev → Vite + lokalny Express"]
    Web["Netlify → statyczny dist + Netlify Server"]
    Identity["Netlify Identity"]
    App["Express createApp"]
    Auth["requireAuth i mapowanie identity_id"]
    Routes["Routery /api"]
    Data["Adapter db.js"]
    Media["uploads.js → blob-store.js"]
    DB["Turso / libSQL"]
    Files["Netlify Blobs lub lokalne pliki"]
    Shared["Wspólne formaty kopii, import, czas i interwały"]
    Leitner["Reguły i kolejka Leitnera"]

    HTTP -->|"lokalnie przez Vite"| Dev
    HTTP -->|"po wdrożeniu"| Web
    Dev --> App
    Web --> App
    State -->|"SDK, lokalnie przez proxy Identity"| Identity
    App --> Routes
    Routes --> Auth
    Auth --> Identity
    Auth --> Data
    Routes --> Data
    Routes --> Media
    Data --> DB
    Media --> Files
    Shared --> Router
    Shared --> Routes
    Leitner --> Router
    Leitner --> Routes
```

**Frontend.** `client/index.html` uruchamia `client/src/main.jsx`. `BrowserRouter`, `ToastProvider` i `AuthProvider` otaczają `App`. Widoki są w `pages/`, formularze, kalendarz i elementy UI w `components/`, klient HTTP i narzędzia przeglądarkowe w `lib/`. Stan sesji logowania jest w kontekście. `useFetch` prowadzi stan odczytu per widok, anuluje żądanie po zmianie ścieżki i udostępnia ponowienie oraz lokalną aktualizację po zapisie. Zmiana użytkownika przemontowuje drzewo tras. [Wejście React](../../client/src/main.jsx#L11) · [Stan logowania](../../client/src/lib/auth.jsx#L45) · [Stan odczytu](../../client/src/lib/hooks.js#L20) · [Klucz tras](../../client/src/App.jsx#L64)

**Routing React.** Anonimowy użytkownik ma `/login`, `/register`, `/forgot-password` i przekierowanie z zapamiętaniem pierwotnej ścieżki. Reset hasła jest osobnym stanem `AuthProvider`. Po zalogowaniu `Layout` obsługuje `/`, `/decks/:deckId`, `/account`, `/statistics`, `/study-settings` i stronę błędu. `/calendar`, `/decks/:deckId/study` i `/decks/:deckId/lesson` mają własne widoki sesji. [Routing](../../client/src/App.jsx#L16)

**Backend i kod współdzielony.** `server/routes/` łączy obsługę HTTP z zapytaniami i częścią logiki biznesowej. `db.js` udostępnia parametryzowane `get/all/run`, normalizuje wyniki i obsługuje transakcje zapisu. `validation.js` i `serializers.js` wyznaczają format wejścia i wyjścia. `shared/` zawiera parser importu, formaty kopii, limity, interwały i narzędzia czasu. `LessonPage` importuje również czyste funkcje bezpośrednio z `server/leitner.js`. To rzeczywista zależność frontendu od modułu w katalogu backendu. [Adapter danych](../../server/db.js#L11) · [Walidacja](../../server/validation.js#L104) · [Serializacja](../../server/serializers.js#L4) · [Importy lekcji](../../client/src/pages/LessonPage.jsx#L8)

**Uruchomienie.** Lokalny Express może załadować `.env`, sam nasłuchuje i może serwować `dist` z ogólnym fallbackiem SPA. W trybie developerskim Netlify Dev uruchamia Vite i Express, a Vite przekazuje `/api` do lokalnego Expressa i opcjonalnie `/.netlify/identity` do skonfigurowanej usługi. We wdrożeniu Netlify publikuje `dist`, a `netlify/server/index.mjs` mapuje `/api/*` na Express. Wybór lokalnego magazynu lub Netlify Blobs zależy od kontekstu wykonania. Lokalny Express również używa skonfigurowanego libSQL, więc lokalne uruchomienie samo w sobie nie zapewnia izolacji danych. [Start lokalny](../../server/index.js#L5) · [Fallback Express](../../server/app.js#L128) · [Procesy dev](../../scripts/dev.js#L9) · [Proxy Vite](../../vite.config.js#L8) · [Konfiguracja Netlify](../../netlify.toml#L1) · [Wybór magazynu](../../server/blob-store.js#L50)

## 3. Mapa modułów i funkcjonalności

„Aktywne” oznacza, że w aktualnym kodzie istnieje ścieżka od interfejsu do funkcji. Dostępność usługi i poprawność wykonania pozostają poza weryfikacją statyczną.

| Funkcja | Frontend | Backend, zależności i przechowywanie |
|---|---|---|
| Konto i sesja | `AuthPage`, `AuthProvider`, `AccountPage`. Rejestracja e-mailem, potwierdzenie, logowanie, wylogowanie, odzyskanie i zmiana hasła, usunięcie konta | SDK Netlify Identity obsługuje tożsamość. Express mapuje `identity_id` na `users` w Turso. Usunięcie angażuje także magazyn obrazów. [Provider](../../client/src/lib/auth.jsx#L115) · [Konto](../../server/routes/auth.js#L5) |
| Zestawy | `DecksPage`, `DeckPage`, `DeckFormDialog`. Lista, szczegóły, tworzenie, edycja, usunięcie, zestaw przykładowy | `routes/decks.js`, `sample-deck.js`, `validation.js`. Tabele `decks`, `cards`, magazyn plików dla obrazów przykładu. [Lista i przykład](../../client/src/pages/DecksPage.jsx#L72) · [Tworzenie](../../server/routes/decks.js#L202) |
| Fiszki i wyszukiwanie | `DeckPage`, `CardFormDialog`, `filterCards`. Dodawanie, edycja, usuwanie, filtr tekstu awersu i rewersu | `routes/cards.js` i `routes/decks.js`. Fiszki w `cards`, kolejność według `position`. Wyszukiwanie odbywa się na danych pobranych do widoku. [Widok zestawu](../../client/src/pages/DeckPage.jsx#L115) · [Dodanie fiszki](../../server/routes/decks.js#L422) |
| Obrazy | `CardFormDialog`, `CardImage`, `images.js`, `useCardImageSrc`. Plik, URL, strona wyświetlenia, podmiana i usunięcie. Leniwe pobieranie i cache obiektów Blob | `uploads.js`, `blob-store.js`, `routes/cards.js`. W `cards` klucz pliku lub URL. Plik w Blobs lub lokalnie. URL ładuje przeglądarka. [Przygotowanie obrazu](../../client/src/lib/images.js#L41) · [Odczyt w UI](../../client/src/lib/hooks.js#L90) · [Magazyn i walidacja](../../server/uploads.js#L26) |
| Import i eksport | `CardImportDialog`, `DataTransferDialogs`, akcje w `DeckPage` i `AccountPage`. Import do zestawu z decyzją o duplikatach, import na konto, eksport zestawu i konta z opcją terminów | `routes/decks.js`, `routes/data.js`, `shared/card-import.js`, `shared/data-transfer.js`, `server/data-transfer.js`. Kopie JSON przenoszą tekst i obsługiwane dane nauki. Eksport konta zawiera też interwały. [Import do zestawu](../../client/src/components/CardImportDialog.jsx#L123) · [Import na konto](../../client/src/components/DataTransferDialogs.jsx#L147) · [Format kopii](../../shared/data-transfer.js#L5) |
| Synteza mowy | `SpeakButton`, `SpeechLanguagePicker`, `lang.js`, `speech.js`. Wykrywanie lub ustawienie języka, głosy przeglądarki, wolniejsze tempo | Web Speech API. Tempo w `localStorage`, preferowane języki stron w `decks.front_lang/back_lang`. Zmiana z klasycznej nauki używa PATCH zestawu. [Tempo](../../client/src/lib/speech.js#L16) · [Wykrywanie języków zestawu](../../client/src/lib/lang.js#L359) · [Zapis języka](../../client/src/pages/StudyPage.jsx#L336) |
| Klasyczna nauka | `StudyPage`, `StudySession`, `FlipCard`. Kolejność, losowanie, odsłanianie, gesty, klawiatura i zakończenie | Odczyt zestawu i kart. Pozycja, odwrócenie i ukończenie sesji są w stanie React. [Stan sesji](../../client/src/pages/StudyPage.jsx#L83) · [Odczyt zestawu](../../server/routes/decks.js#L251) |
| Lekcje, powtórki i postęp | `LessonPage`, `LessonSession`, przyciski ocen, podsumowanie i lokalna kolejka. Kierunek pytania i kierunek zapisu są oddzielnymi polami | `routes/decks.js`, `leitner.js`, `study-settings.js`. Trwały postęp w `learning_progress` według użytkownika, fiszki i kierunku, historia w `review_log`. [Sesja](../../client/src/pages/LessonPage.jsx#L249) · [Transakcja oceny](../../server/routes/decks.js#L315) |
| Statystyki i kalendarz | `StatisticsPage`, `LessonPage`, `StudyCalendar`. Seria, aktywność, opanowanie, rozkład ocen, terminy i kalendarz globalny lub zestawu | `routes/statistics.js`, `statistics.js`, `routes/decks.js`, `study-calendar.js`, `shared/calendar-time.js`. Dane pochodne z zestawów, fiszek, postępu i historii. Kalendarz używa `Europe/Warsaw`, statystyki przyjmują strefę klienta. [Frontend statystyk](../../client/src/pages/StatisticsPage.jsx#L171) · [Kalendarz](../../server/routes/decks.js#L95) · [Strefa kalendarza](../../shared/calendar-time.js#L2) |
| Ustawienia i motyw | `StudySettingsPage`, `ThemeToggle`, `theme.js`. Edycja i reset sześciu interwałów, jasny/ciemny motyw oraz preferencja systemowa | Interwały w `study_settings`, z domyślnymi wartościami z `shared/`. Motyw w `localStorage` przeglądarki. [Ustawienia](../../server/routes/study-settings.js#L12) · [Motyw](../../client/src/lib/theme.js#L3) |

**Ścieżki bez potwierdzonego użycia.** `GET /api/decks/:deckId/lesson` występuje w testach API, a oba endpointy health są aktywne bez wywołań z UI. README określa `database-counts` jako tymczasowy. Nie ustalono zewnętrznych klientów tych tras. `parseRegistration`, `parseLogin` i lokalny moduł rate limitingu należą do starszej ścieżki i nie są podłączone do obecnego routera kont. Obsługa starszego JSON-a fiszek pozostaje aktywną funkcją zgodności. [Test lekcji](../../tests/study-api.test.js#L135) · [Diagnostyka](../../README.md#L80) · [Starsze walidatory](../../server/validation.js#L64) · [Router kont](../../server/routes/auth.js#L5) · [Zgodność importu](../../server/routes/data.js#L52)

## 4. Inwentaryzacja kontraktów REST API

**Reguły wspólne.** Wszystkie pozycje poza dwoma endpointami health wymagają `requireAuth`. Serwer akceptuje Bearer albo cookie `nf_jwt`. Aktualny `api.js` odświeża sesję przez SDK i wysyła żądanie z `credentials: 'same-origin'`. Sam nie ustawia `Authorization`, mimo komentarzy w kodzie i README. Middleware może utworzyć rekord `users` przy pierwszym uwierzytelnionym żądaniu, także przy `GET`. Każdy chroniony endpoint może zwrócić `401 unauthorized` lub `invalid_token` oraz `503 identity_unavailable` przy błędzie połączenia z Identity. Nieoczekiwany błąd daje `500 internal_error`. [Klient HTTP](../../client/src/lib/api.js#L23) · [Middleware Identity](../../server/auth.js#L5)

Express dodaje nagłówki bezpieczeństwa, kompresję i `Cache-Control: no-store` dla API, z wyjątkiem prywatnej odpowiedzi obrazu. Błędy mają format `{error:{code,message,fields?}}`. Parser JSON ma limit `100kb`, zwraca `400 invalid_json` lub `413 payload_too_large`. Multipart może zwrócić `400 invalid_upload` albo `413 file_too_large`. Nieznana trasa API daje `404`, z uwzględnieniem middleware zamontowanego pod danym prefiksem. Tabela pokazuje błędy specyficzne dla tras obok tych zasad. Liczba 26 obejmuje jawne rejestracje metod, bez automatycznej obsługi `HEAD` dla tras `GET`. [Obsługa błędów](../../server/app.js#L45) · [Prefiksy](../../server/app.js#L93)

**Modele odpowiedzi używane w tabeli**

- `User` ma `id`, `username`, `email`, `createdAt`. `Deck` ma `id`, `name`, `description`, `frontLang`, `backLang`, `cardCount`, `createdAt`, `updatedAt`. `Card` ma `id`, `deckId`, `front`, `back`, `image`, `imageSide`, `position`, `createdAt`, `updatedAt`. `image` jest `null` albo `{kind,src}` z `kind=upload|url`. `ReviewCard` to `Card` z `reviewDirection`, `questionDirection`, `rating`, `unlockedRating`, `nextReviewAt`. [Serializery](../../server/serializers.js#L4) · [Serializacja powtórki](../../server/routes/decks.js#L185)
- `DeckInput` to nazwa do 80 znaków, opcjonalny opis do 300 i opcjonalne `frontLang/backLang` jako `auto` lub kod języka. `CardInput` to `front/back` do 2000 znaków na stronę, opcjonalne `imageSide=front|back|both`, URL HTTP(S) lub plik `image` w multipart. PATCH przyjmuje część pól, w tym `removeImage` dla fiszki. Identyfikatory są odczytywane z dziesiętnych parametrów URL. [Walidacja zestawu](../../server/validation.js#L104) · [Walidacja fiszki i ID](../../server/validation.js#L151)
- Kopie mają `version:1` i `format:myfiszki-deck|myfiszki-account`. Zestaw zwraca `{format,version,deck,cards}`. Konto zwraca `{format,version,decks,studySettings:{intervals}}`, z kartami zagnieżdżonymi w zestawach. Karta kopii zawiera tekst jako `polish/english` i `learningProgress`, a przy włączonych datach również terminy i `reviewHistory`. [Format kopii](../../shared/data-transfer.js#L1)

### Diagnostyka, konto i kopie

| Metoda i pełna ścieżka | Wejście → odpowiedź | Dane, skutki i użycie |
|---|---|---|
| `GET /api/health` | Bez parametrów → `200 {status:"ok"}` | Publiczny. Handler bez zapytania do bazy. Brak użycia w UI. [app.js:105](../../server/app.js#L105) |
| `GET /api/health/database-counts` | Bez parametrów → `200 {users,decks,cards}` | Publiczny. Globalne liczniki tabel, bez zapisu. Brak użycia w UI. [app.js:106](../../server/app.js#L106) |
| `GET /api/auth/me` | Bez parametrów → `200 {user:User}` | Odczyt lub pierwsze utworzenie mapowania konta przez middleware. `AuthProvider` po logowaniu i przy odtwarzaniu sesji. [auth.js:8](../../server/routes/auth.js#L8) |
| `DELETE /api/auth/account` | Bez wymaganego body → `204` | Usuwa `users` w transakcji, zakłada kaskadę, sprząta obrazy, próbuje usunąć użytkownika Identity i usuwa bieżący token z cache. Błąd usunięcia w Identity jest logowany, odpowiedź pozostaje `204`. `AccountPage` przez `AuthProvider`. [auth.js:13](../../server/routes/auth.js#L13) |
| `GET /api/data/export` | Opcjonalne `includeDates=true\|false`, domyślnie `true` → `200` kopia konta. `422` przy innej wartości | Odczyt zestawów, kart, postępu, historii i interwałów. `AccountPage` → `DataExportDialog`. [data.js:112](../../server/routes/data.js#L112) |
| `POST /api/data/import` | `text/plain` z JSON-em kopii konta, zestawu albo starszych fiszek → `201 {decks,cards}`. `422 invalid_backup` lub `validation_error`, `409 limit_reached`, `413` parsera | Dodaje nowe zestawy i karty wraz z obsługiwanym postępem i historią w jednej transakcji. Limit kopii 25 MiB, dodatkowe limity zależą od formatu. Nie aktualizuje `study_settings`. `AccountImportDialog`. [data.js:23](../../server/routes/data.js#L23) · [data.js:152](../../server/routes/data.js#L152) |

### Zestawy, kalendarz i lekcje

| Metoda i pełna ścieżka | Wejście → odpowiedź | Dane, skutki i użycie |
|---|---|---|
| `GET /api/decks` | Bez parametrów → `200 {decks:Deck[]}` | Własne zestawy z licznikami, sortowane od ostatnio zmienionych. `DecksPage`, globalny `LessonPage`. [decks.js:90](../../server/routes/decks.js#L90) |
| `POST /api/decks` | JSON `DeckInput` → `201 {deck:Deck}`. `422`, `409 limit_reached` | Dodaje zestaw właściciela. Limit 500 zestawów. `DeckFormDialog`. [decks.js:202](../../server/routes/decks.js#L202) |
| `POST /api/decks/sample` | Bez wymaganego body → `201 {deck:Deck}`. `409 limit_reached`, `415` przy odrzuceniu obrazu przez wspólny zapis | Zapisuje obrazy przykładu oraz transakcyjnie zestaw i karty. Sprząta zapisane pliki przy błędzie. `DecksPage`. [decks.js:212](../../server/routes/decks.js#L212) |
| `GET /api/decks/:deckId` | ID zestawu → `200 {deck:Deck,cards:Card[]}`. `404` | Własny zestaw i karty według pozycji. `DeckPage`, `StudyPage`, `LessonPage` dla jednego zestawu. [decks.js:251](../../server/routes/decks.js#L251) |
| `PATCH /api/decks/:deckId` | ID i częściowy JSON `DeckInput` → `200 {deck:Deck}`. `404`, `422` | Zmienia metadane zestawu i `updatedAt`. `DeckFormDialog`, zmiana języka w `StudyPage`. [decks.js:390](../../server/routes/decks.js#L390) |
| `DELETE /api/decks/:deckId` | ID → `204`. `404` | Usuwa zestaw w transakcji, zakłada kaskadę dla fiszek, potem sprząta obrazy. `DecksPage`, `DeckPage`. [decks.js:408](../../server/routes/decks.js#L408) |
| `GET /api/decks/:deckId/export` | ID i opcjonalne `includeDates` jak dla konta → `200` kopia zestawu. `404`, `422` | Odczytuje karty, postęp i historię zestawu. `DeckPage` → `DataExportDialog`. [decks.js:49](../../server/routes/decks.js#L49) |
| `GET /api/decks/calendar` | Opcjonalne `month=YYYY-MM`, domyślnie bieżący, i `deckId` → `200 {month,today,days:[{date,lessons,entries}]}`. `422` za parametry, `404` za niedostępny zestaw | Odczyt terminów obu kierunków. Dla bieżącego miesiąca uwzględnia pozycje zaległe i bez terminu. `LessonPage` → `StudyCalendar`. [decks.js:95](../../server/routes/decks.js#L95) · [study-calendar.js:97](../../server/study-calendar.js#L97) |
| `GET /api/decks/calendar/reviews` | Opcjonalne `deckIds` jako lista unikalnych ID oddzielonych przecinkiem, maks. 500 → `200 {decks:Deck[],cards:ReviewCard[]}`. `422` za format | Odczyt aktualnie należnych powtórek z własnych zestawów. Niedostępne poprawne ID wypadają z wyniku. `LessonPage` przy starcie i po ocenie. [decks.js:140](../../server/routes/decks.js#L140) |
| `GET /api/decks/:deckId/lesson` | ID → `200 {deck:Deck,cards:ReviewCard[]}`. `404` | Grupuje rekordy postępu i wyznacza należne powtórki przez `dueReviewsForCard`. Obecny klient React pomija tę trasę. [decks.js:257](../../server/routes/decks.js#L257) |
| `POST /api/decks/:deckId/lesson/:cardId/rate` | ID zestawu i karty, JSON `{rating,review_direction}`. Ocena całkowita 1–6, kierunek `pl_en\|en_pl` → `200 {rating,unlockedRating,reviewDirection,nextReviewAt}`. `404`, `422` za wejście lub niedostępną ocenę | Sprawdza własność, odczytuje interwały, aktualizuje postęp i dopisuje historię w jednej transakcji. `LessonSession`. [decks.js:302](../../server/routes/decks.js#L302) |
| `POST /api/decks/:deckId/cards` | ID, JSON lub multipart `CardInput` → `201 {card:Card}`. `404`, `422`, `409 limit_reached`, `415 unsupported_image`, błędy multipart | Dodaje kartę na końcu, aktualizuje czas zestawu. Domyślna strona obrazu `both`, plik ma pierwszeństwo przed URL. `CardFormDialog`. [decks.js:422](../../server/routes/decks.js#L422) |
| `POST /api/decks/:deckId/cards/import` | ID, `text/plain` z JSON-em fiszek lub kopii zestawu, opcjonalne `skipDuplicates=true` → `201 {added,skipped}`. `404`, `422 invalid_import/invalid_cards`, `409 duplicates_found/limit_reached`, `413` | Transakcyjnie dopisuje karty i obsługiwane dane nauki. `duplicates_found` zwraca `fields.duplicateIndexes` jako tekst CSV. `CardImportDialog`. [decks.js:466](../../server/routes/decks.js#L466) |

### Fiszki, statystyki i ustawienia

| Metoda i pełna ścieżka | Wejście → odpowiedź | Dane, skutki i użycie |
|---|---|---|
| `GET /api/cards/:cardId/image` | ID, opcjonalne `v` w adresie służy cache → `200` bajty obrazu z MIME. `404` za kartę lub plik | Własność przez zestaw, odczyt magazynu. Prywatne cache i `Vary: Authorization`. `CardImage` przez `useCardImageSrc` i `apiBlob`. [cards.js:27](../../server/routes/cards.js#L27) |
| `PATCH /api/cards/:cardId` | ID, częściowy JSON lub multipart `CardInput` → `200 {card:Card}`. `404`, `422`, `415`, błędy multipart | Kolejność intencji obrazu to plik, URL, usunięcie, zachowanie. Aktualizuje kartę i zestaw. Po udanym zapisie usuwa zastąpiony plik, przy błędzie transakcji sprząta nowy. `CardFormDialog`. [cards.js:48](../../server/routes/cards.js#L48) |
| `DELETE /api/cards/:cardId` | ID → `204`. `404` | Usuwa kartę, aktualizuje czas zestawu, sprząta plik. `DeckPage`. [cards.js:100](../../server/routes/cards.js#L100) |
| `GET /api/stats` | Opcjonalne `timeZone`, domyślnie `Europe/Warsaw` także dla niepoprawnej wartości → `200 {timeZone,streak,days,learning,ratingDistribution,due,totals}` | Odczyt historii i bieżącego postępu użytkownika. `days` obejmuje 30 dni. `StatisticsPage` podaje strefę przeglądarki. [statistics.js:8](../../server/routes/statistics.js#L8) · [Format odpowiedzi](../../server/statistics.js#L290) |
| `GET /api/study/settings` | Bez parametrów → `200 {intervals}` | Odczyt sześciu interwałów użytkownika lub wartości domyślnych. `StudySettingsPage`, start lekcji. [study-settings.js:12](../../server/routes/study-settings.js#L12) |
| `PUT /api/study/settings` | JSON `{intervals}` z sześcioma całkowitymi wartościami minut, pierwsza od 0, pozostałe od 1, wszystkie do 525600 → `200 {intervals}`. `422` | Wstawia lub aktualizuje `study_settings` właściciela. `StudySettingsPage`. [study-settings.js:16](../../server/routes/study-settings.js#L16) |
| `DELETE /api/study/settings` | Bez wymaganego body → `200 {intervals}` z domyślnymi wartościami | Usuwa indywidualne ustawienia użytkownika. `StudySettingsPage`. [study-settings.js:36](../../server/routes/study-settings.js#L36) |

**Rozbieżności na granicy klient–serwer**

- Podgląd importu konta sprawdza format, wersję i liczbę kart, a serwer waliduje jeszcze zestawy, karty i ustawienia. Poprawny podgląd może więc zakończyć się `422`. Odwrotny przypadek też wynika ze źródła. Serwer przyjmuje kopię pustego zestawu jako nowy pusty zestaw, natomiast używany w UI parser podglądu odrzuca pustą tablicę kart. [Podgląd importu](../../client/src/components/DataTransferDialogs.jsx#L120) · [Import pustego zestawu](../../server/routes/data.js#L31) · [Parser kart](../../shared/card-import.js#L147)
- `StudyPage` aktualizuje język optymistycznie i ignoruje zwrócony `Deck`. Przy błędzie przywraca wcześniejszą parę języków. Zgodność przy nakładających się zmianach wymaga sprawdzenia kolejności odpowiedzi. [Zmiana języka w UI](../../client/src/pages/StudyPage.jsx#L336) · [Zwracany zestaw](../../server/routes/decks.js#L390)
- Limit obrazu w kliencie jest stały, a Express ma konfigurowalny limit z taką samą wartością domyślną. Zmiana konfiguracji może rozdzielić oba limity. [Limit klienta](../../client/src/lib/images.js#L4) · [Limit serwera](../../server/config.js#L34)

## 5. Najważniejsze przepływy danych

| Przepływ | Granice i zachowanie |
|---|---|
| **Logowanie i profil** | Formularz waliduje dane wejściowe i wywołuje SDK. `AuthProvider` pobiera `/auth/me`. Express odczytuje token, weryfikuje go w Identity lub przez krótkotrwały cache, rozwiązuje `identity_id` do `users` i serializuje profil. `401` przełącza klienta do stanu anonimowego, pozostałe błędy odczytu profilu prowadzą do stanu z ponowieniem. [Formularz](../../client/src/pages/AuthPage.jsx#L57) · [Odczyt profilu](../../client/src/lib/auth.jsx#L60) · [Weryfikacja i mapowanie](../../server/auth.js#L23) |
| **Tworzenie zestawu** | `DeckFormDialog` wysyła JSON. `parseDeck` normalizuje pola, router sprawdza limit, zapisuje z `req.user.id` i zwraca `Deck` do aktualizacji listy. Błędy walidacji trafiają do formularza jako `fields`. [Formularz zestawu](../../client/src/components/DeckFormDialog.jsx#L42) · [Zapis](../../server/routes/decks.js#L202) |
| **Tworzenie i edycja fiszki** | Formularz wysyła JSON albo multipart. Serwer sprawdza własność, treść, URL i stronę obrazu. W transakcji zapisuje kartę i czas modyfikacji zestawu. UI używa odpowiedzi do aktualizacji listy, a po zamianie pliku usuwa poprzedni wpis cache. [Formularz fiszki](../../client/src/components/CardFormDialog.jsx#L172) · [Tworzenie](../../server/routes/decks.js#L422) · [Edycja](../../server/routes/cards.js#L48) |
| **Import zestawu** | Import na konto waliduje wersję i format, normalizuje metadane i tworzy nowy zestaw z nowymi ID. Import w widoku zestawu dopisuje karty do istniejącego zestawu. Parser normalizuje treść i wykrywa duplikaty, a drugi odczyt w transakcji konfrontuje plik z kartami w bazie. `insertBackupCards` mapuje nowe pozycje na ID oraz odtwarza postęp i historię. Brak daty następnej powtórki oznacza termin ustawiony na moment importu. [Import na konto](../../server/routes/data.js#L23) · [Sprawdzenie duplikatów](../../server/routes/decks.js#L483) · [Odtworzenie danych](../../server/data-transfer.js#L22) |
| **Start nauki i lekcji** | Klasyczna nauka pobiera karty zestawu i inicjuje stan nawigacji lokalnie. Lekcja pobiera dane kalendarza, a na polecenie startu równolegle pobiera należne powtórki wybranych zestawów i interwały. Brak powtórek ma osobny stan widoku. [Klasyczna nauka](../../client/src/pages/StudyPage.jsx#L330) · [Start lekcji](../../client/src/pages/LessonPage.jsx#L475) |
| **Ocena i postęp** | Po odsłonięciu odpowiedzi UI wysyła ocenę z `review_direction`. Serwer sprawdza zakres, własność i dostępność oceny, wylicza termin oraz transakcyjnie zapisuje postęp i historię. Dopiero po sukcesie UI aktualizuje liczniki, usuwa powtórkę i uzgadnia kolejkę. Błąd odczytu po zapisie dostaje osobny komunikat. [Obsługa oceny w UI](../../client/src/pages/LessonPage.jsx#L288) · [Zapis oceny](../../server/routes/decks.js#L302) |
| **Statystyki i ustawienia** | Statystyki normalizują strefę, grupują zdarzenia według lokalnej daty i agregują bieżący postęp. Formularz ustawień przelicza jednostki na minuty, backend waliduje sześć liczb, a ocena korzysta z interwałów odczytanych w swojej transakcji. Zapis ustawień nie przelicza istniejących terminów. [Odczyt statystyk](../../server/routes/statistics.js#L8) · [Formularz ustawień](../../client/src/pages/StudySettingsPage.jsx#L129) · [Odczyt interwałów przy ocenie](../../server/routes/decks.js#L347) |
| **Życie obrazu** | Klient dekoduje i przygotowuje plik. Multer przyjmuje go do pamięci, `uploads` sprawdza sygnaturę i zapisuje pod losowym kluczem. Baza przechowuje referencję. Odczyt weryfikuje własność karty, a klient tworzy URL `blob:` i czyści cache przy zakończeniu sesji. Usuwanie pliku po zapisie lub usunięciu rekordu jest osobną operacją magazynu. [Przygotowanie pliku](../../client/src/lib/images.js#L41) · [Zapis i sprzątanie](../../server/uploads.js#L26) · [Czyszczenie sesji](../../client/src/lib/auth.jsx#L54) |

## 6. Granice przebudowy

Klasyfikacja dotyczy odpowiedzialności. Duże pliki widoków obejmują więcej niż jedną z tych odpowiedzialności.

| Kategoria | Zakres |
|---|---|
| **A · Prezentacja po zatwierdzeniu Figma** | Style i tokeny `index.css`, układ `Layout`, wizualne elementy `ui.jsx`, powłoki widoków, wygląd kart, formularzy, wykresów i stanów pustych. W komponentach interaktywnych zachować znaczenie fokusu, gestów, klawiatury, odsłonięcia oraz sygnałów stanu. [Kryteria projektu](../../docs/DESIGN.md#L11) |
| **B · Zachowanie i kontrakty** | Trasy React i wejścia z linków, kontrakty REST, `api.js`, serializery, `useFetch`, formaty importu i eksportu, wykrywanie języków, synteza, zachowanie klasycznej sesji, semantyka kalendarza i statystyk. [Trasy](../../client/src/App.jsx#L53) · [Serializery](../../server/serializers.js#L4) |
| **C · Integralność danych, bezpieczeństwo i nauka** | `server/auth.js`, warunki własności w routerach, `db.js`, zapis oceny i historii, `leitner.js`, zapis interwałów, odtwarzanie postępu z kopii, usuwanie kont i plików oraz adapter Blobs. [Granica tożsamości](../../server/auth.js#L64) · [Granica transakcji oceny](../../server/routes/decks.js#L315) |
| **D · Analiza przed decyzją** | Dwa warianty odczytu lekcji, diagnostyka `database-counts`, zakres i nazewnictwo kopii, zgodność reguł Netlify z trasami SPA, starsze testy API i funkcje dawnego modelu kont. Decyzja o zmianie wymaga ustalenia klientów lub oczekiwanej zgodności. [Odczyt sesji w UI](../../client/src/pages/LessonPage.jsx#L496) · [Diagnostyka](../../server/app.js#L105) |

Najsilniejsze sprzężenie jest w `LessonSession`, gdzie renderowanie, dostępność ocen, zapis, liczniki i uzgadnianie kolejki są w jednym komponencie. `StudySession` łączy nawigację z ruchem, fokusem, wejściem dotykowym i mową. `CardFormDialog` łączy wygląd formularza z przygotowaniem pliku i semantyką podmiany obrazu. Przebudowa tych ekranów wymaga najpierw ustalenia obserwowalnych zachowań dla obecnej wersji. [LessonSession](../../client/src/pages/LessonPage.jsx#L249) · [StudySession](../../client/src/pages/StudyPage.jsx#L83) · [CardFormDialog](../../client/src/components/CardFormDialog.jsx#L172)

## 7. Problemy i ryzyka według istotności

| Istotność | Status | Ustalenie |
|---|---|---|
| Wysoka | Potwierdzone w kodzie | **Import konta pomija ustawienia nauki z kopii.** Eksport odczytuje interwały, importer wymaga ich poprawności, ale zapis obejmuje zestawy, karty, postęp i historię. Kopia pomija też URL-e i pliki obrazów oraz ich ustawienie strony. Wymaga to ustalenia oczekiwanego zakresu odtwarzania danych. [Format kopii](../../shared/data-transfer.js#L5) · [Transakcja importu](../../server/routes/data.js#L165) |
| Wysoka | Potwierdzony przebieg, skutki częściowej awarii do weryfikacji | **Usuwanie konta obejmuje trzy systemy.** Baza jest modyfikowana przed sprzątaniem obrazów i wywołaniem Identity. `204` może zostać zwrócone po nieudanym usunięciu tożsamości. Błędy kasowania plików są logowane w `uploads.remove`. [Usunięcie konta](../../server/routes/auth.js#L13) · [Sprzątanie plików](../../server/uploads.js#L54) |
| Wysoka | Luka w weryfikacji | **Pięć testów API jest poza `npm test`.** Część scenariuszy używa dawnego modelu kont albo SQL dla PostgreSQL, a testy odczytu lekcji prowadzą także przez ścieżkę pomijaną przez React. Aktualny kontrakt zapisu i odczytu postępu wymaga testów na izolowanym środowisku. [Skrypt testowy](../../package.json#L15) · [Starszy test kont](../../tests/api.test.js#L82) · [Przykład SQL testu](../../tests/statistics-api.test.js#L146) |
| Średnia | Potwierdzona rozbieżność konfiguracji, efekt wdrożeniowy otwarty | `client/public/_redirects` nie obejmuje `/calendar`, `/statistics` ani `/study-settings`. Nawigacja wewnątrz React i bezpośrednie wejście lub odświeżenie mogą zachowywać się inaczej. Lokalny fallback Express ma szerszy zakres. [Redirecty](../../client/public/_redirects#L1) · [Trasy React](../../client/src/App.jsx#L67) · [Fallback Express](../../server/app.js#L144) |
| Średnia | Potwierdzone w kodzie | Odczyt terminów obu kierunków jest rozłożony między SQL kalendarza, SQL kolejki i JS dedykowanej lekcji. Router `decks.js` skupia też zestawy, tworzenie kart, eksport i import. Powtarzające się reguły tworzą ryzyko rozjazdu przy zmianie jednej ścieżki. [Odczyt kolejki](../../server/routes/decks.js#L140) · [Odczyt pojedynczej lekcji](../../server/routes/decks.js#L257) |
| Średnia | Potwierdzony zakres danych, wpływ wymaga pomiaru | Statystyki pobierają całą historię użytkownika, choć wykres pokazuje 30 dni. Po każdej zapisanej ocenie klient ponownie pobiera listę należnych powtórek wybranych zestawów. Eksport odczytuje historię także przy `includeDates=false`. Nie ustalono kosztu czasowego, rozmiaru odpowiedzi ani wpływu na limity. [Odczyt historii](../../server/routes/statistics.js#L10) · [Odświeżenie kolejki](../../client/src/pages/LessonPage.jsx#L314) · [Eksport historii](../../server/routes/data.js#L131) |
| Średnia | Hipoteza do testów współbieżności | Limity zestawów i ręcznego dodawania kart są sprawdzane przed właściwym zapisem. Należy ustalić zachowanie równoległych operacji przy granicy limitu. Dla ocen kod nie pokazuje klucza idempotencji, więc trzeba też ustalić wynik ponowienia po utracie odpowiedzi. [Limit zestawów](../../server/routes/decks.js#L42) · [Limit kart](../../server/routes/decks.js#L422) · [Zapis historii](../../server/routes/decks.js#L371) |
| Do przeglądu bezpieczeństwa | Potwierdzone punkty wymagające oceny | Publiczna diagnostyka zwraca liczniki całej instancji. Weryfikacja Identity korzysta z konfigurowanego adresu lub nagłówków hosta i protokołu, a nieudana odpowiedź Identity jest mapowana na brak ważnego tokenu. Znaczenie tych zachowań zależy od granicy proxy i konfiguracji wdrożenia. [Diagnostyka](../../server/app.js#L105) · [Adres i obsługa Identity](../../server/auth.js#L12) |
| Niska | Potwierdzone w kodzie | README dokumentuje lokalne endpointy rejestracji, logowania i zmiany hasła, bcrypt i obowiązkowy Bearer. Aktywny router konta rejestruje `/me` i `/account`, resztę przejmuje SDK. [README](../../README.md#L145) · [Router konta](../../server/routes/auth.js#L5) |

## 8. Nierozstrzygnięte kwestie

- Faktyczny schemat bazy, indeksy, klucze obce i działanie kaskad przy usunięciu konta, zestawu lub karty. Repozytorium i kod wskazują oczekiwania aplikacji. Stan produkcyjny nie był źródłem audytu. [Usunięcie zestawu](../../server/routes/decks.js#L408) · [Opis schematu](../../README.md#L129)
- Izolacja lokalnej bazy, Identity i Blobs oraz zachowanie cookie, bezpośrednich wejść do SPA i usuwania konta w rzeczywistym środowisku Netlify. Poprzedni pomiar lokalny wskazywał Node `26.12.1`, konfiguracja buildu nadal deklaruje `22`. W tym kroku nie sprawdzano środowiska uruchomieniowego. [Konfiguracja Netlify](../../netlify.toml#L5)
- Zewnętrzni konsumenci diagnostyki lub dedykowanego `GET .../lesson`, oczekiwane odtwarzanie ustawień i obrazów z kopii oraz wyniki testów i pomiarów wydajności.

## 9. Zabezpieczenie przed regresją

1. **Ustalić punkt odniesienia na aktywnych ścieżkach.** Po potwierdzeniu izolacji sprawdzić pełny przebieg od loginu do widoku zestawu, klasycznej nauki i lekcji. Dla REST utrwalić statusy, kształty odpowiedzi, błędy pól, granice między dwoma kontami i prywatny odczyt obrazu.
2. **Sprawdzać zapis i odczyt postępu razem.** Użyć `calendar/reviews → rate → calendar/reviews`, a następnie ponownego wejścia, kalendarza i statystyk. Uwzględnić zamieniony kierunek pytania, błąd odświeżenia po udanym zapisie oraz ponowienie po niejednoznacznym wyniku zapisu. Osobno pokryć zarejestrowane `GET .../lesson`. [Aktywny przebieg](../../client/src/pages/LessonPage.jsx#L288)
3. **Zachować przypadki zgodności danych.** Przygotować syntetyczne kopie konta i zestawu z datami i bez nich, starszy format, pusty zestaw, duplikaty i karty z dwoma kierunkami postępu. Porównać wynik eksportu i importu w zakresie uzgodnionego kontraktu.
4. **Przed zmianami UI sprawdzić wejścia i obsługę sesji.** Ująć bezpośrednie linki i odświeżenie, dotyk, klawiaturę, fokus, dłuższe treści i ograniczony ruch. Oprzeć testy wdrożeniowe o ustaloną wersję Node i izolowane zasoby. [Kryteria odbioru](../../docs/PRODUCT.md#L29)

## 10. Ustalenia wstępnego rozpoznania

Źródło: sekcja 3 pakietu. Raport wstępny powstał na gałęzi `features` w rewizji `1be7e61fabb78d3359ae1448a88ae472ca802639`. Późniejsze zabezpieczenie konfiguracji zapisano na gałęzi `codex/myfiszki-2` w rewizji `49a05ca91f606a05f57a22f704b6bc04056a0ada`. Brak pomiaru uruchomieniowego testów oraz brak potwierdzonego DDL produkcji. Log późniejszego Deploy Preview omówiono w [rejestrze decyzji](../decisions.md).

| Obszar | Wynik odczytu statycznego |
|---|---|
| **Zakres `npm test`** | Skrypt wskazuje **10 z 15** plików. Pomija `api.test.js`, `card-import-api.test.js`, `statistics-api.test.js`, `study-api.test.js` oraz `study-settings-api.test.js`. Wyników wykonania nie sprawdzano. [package.json, wiersz 15](../../package.json#L15) |
| **Starsze testy API** | `api.test.js` importuje `jsonwebtoken` i zakłada logowanie nazwą użytkownika oraz hasłem. Testy importu i statystyk zawierają funkcje `plpgsql`. Aktywny backend korzysta z libSQL i weryfikuje token przez Netlify Identity. Rozbieżność jest potwierdzona w kodzie. To, które testy obecnie przechodzą, kończą się błędem lub pomijają scenariusze, wymaga późniejszego uruchomienia. [Test kont, wiersz 82](../../tests/api.test.js#L82) · [Test importu, wiersz 132](../../tests/card-import-api.test.js#L132) · [Test statystyk, wiersz 146](../../tests/statistics-api.test.js#L146) · [Adapter bazy, wiersz 33](../../server/db.js#L33) · [Weryfikacja tokenu, wiersz 26](../../server/auth.js#L26) |
| **Node.js** | Lokalnie `node --version` zwraca `v26.12.1`. Repozytorium deklaruje Node `22` dla buildu Netlify, a `package.json` dopuszcza `>=22.13`. Różnica jest statycznie widoczna. W chwili wstępnego rozpoznania zdalne wersje pozostawały do sprawdzenia. Późniejszy log potwierdził wersję buildu Deploy Preview. [netlify.toml, wiersz 6](../../netlify.toml#L6) · [package.json, wiersz 8](../../package.json#L8) |
| **README** | Dokumentacja opisuje własne konta bez e-maila, bcrypt i `JWT_SECRET`. Aktualny frontend loguje przez Netlify Identity przy użyciu adresu e-mail i hasła, a serwer wiąże konto aplikacji z `identity_id`. [README, wiersze 14](../../README.md#L14) · [README, wiersz 55](../../README.md#L55) · [Logowanie, wiersz 122](../../client/src/lib/auth.jsx#L122) · [Powiązanie konta, wiersz 43](../../server/auth.js#L43) |
| **Izolacja** | Lokalny start Express może ładować `.env`, adapter bazy pobiera konfigurację Turso ze środowiska, a Netlify Dev ma osobne ustawienie punktu wejścia Identity. Starsze testy odwołują się do `DATABASE_URL`, a część zawiera operacje usuwania danych lub obiektów bazy. To uzasadnia sprawdzenie izolacji przed ich uruchomieniem. Nie ustalono, do jakich zasobów wskazują faktyczne wartości konfiguracji. [Start serwera, wiersz 5](../../server/index.js#L5) · [Adapter bazy, wiersz 33](../../server/db.js#L33) · [netlify.toml, wiersz 8](../../netlify.toml#L8) · [Sprzątanie w teście, wiersz 26](../../tests/statistics-api.test.js#L26) |
