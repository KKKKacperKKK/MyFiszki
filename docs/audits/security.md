# Audyt bezpieczeństwa i granic danych

Źródło: raport z sekcji 7 pakietu MYFISZKI_AUDIT_MATERIALS, stan źródeł z etapu 02. Numery linii dotyczą rewizji analizowanej w raporcie. Ustalenia pochodzą z odczytu statycznego.

Powiązane dokumenty: [rejestr AUD i R](findings.md), [macierz SEC](../testing/SEC.md) i [izolacja środowiska](../testing/isolation.md).

## 1. Podsumowanie bezpieczeństwa

**Najpilniejsze ustalenie · P0 · weryfikacja tożsamości może zależeć od niezaufanego adresu.** Gdy `IDENTITY_URL` jest puste, backend wyznacza adres Identity z `X-Forwarded-Host`, `Host` i `X-Forwarded-Proto`, wysyła tam token sesji, a otrzymane `id` wykorzystuje do wyboru konta. Kod potwierdza tę ścieżkę. Jeżeli publiczne wdrożenie pozwala klientowi wpłynąć na docelowy adres, zagrożone są poufność tokenu i wiarygodność tożsamości używanej przez wszystkie 24 chronione operacje. Osiągalność tego wariantu na produkcji pozostaje nieustalona. Najbezpieczniejszy następny krok to potwierdzenie u właściciela wdrożenia, czy produkcja ma jawnie ustawiony zaufany adres Identity, a następnie zaplanowanie poprawki wymagającej stałego adresu HTTPS i odrzucającej brak konfiguracji. [server/auth.js, linie 12–40 i 63–71](../../server/auth.js#L12)

- **Izolacja kont w SQL.** Przy poprawnie zweryfikowanej tożsamości w 24 chronionych operacjach nie znalazłem bezpośredniego IDOR/BOLA. Ocena powtórki sprawdza jednocześnie konto, zestaw i fiszkę. Eksport jest ograniczony do danych właściciela, a import nadaje nowe identyfikatory.
- **Potwierdzone problemy.** Publiczna diagnostyka ujawnia globalne liczniki. Usunięcie konta może zwrócić sukces mimo błędu Identity lub magazynu obrazów. Import przyjmuje postęp i historię bez sprawdzenia ich zgodności z regułami zwykłej sesji nauki, a kilka limitów liczby zasobów sprawdza poza transakcją.
- **Zakres dowodów.** Audyt objął kod, konfigurację, lockfile i źródła testów. Wyniki dotyczą analizowanej rewizji. Zachowanie proxy i cookie, efektywne ograniczenia usług oraz schemat produkcyjny pozostały poza weryfikacją. Raport powstał w trybie odczytu, bez uruchamiania aplikacji, testów, buildu lub połączeń z usługami.

W raporcie **S** oznacza ustalenie potwierdzone statycznie, **T** prawdopodobny skutek wymagający testu, **W** zależność od wdrożenia, a **?** brak wystarczających dowodów. **P0** oznacza pilną weryfikację, **P1** priorytet przed rozszerzeniem prac nad aplikacją, **P2** następną kolejność.

## 2. Model zagrożeń

```mermaid
flowchart LR
  subgraph U["Przeglądarki i niezaufane wejście"]
    N["Anonimowy użytkownik"]
    A["Konto rodzinne A"]
    B["Konto rodzinne B"]
    F["JSON, pliki, identyfikatory, URL i nagłówki"]
  end
  subgraph E["Infrastruktura aplikacji"]
    P["Netlify lub lokalne proxy"]
    X["Express i middleware uwierzytelniania"]
  end
  subgraph S["Usługi z odrębnymi uprawnieniami"]
    I["Netlify Identity"]
    D["Turso / libSQL"]
    M["Netlify Blobs lub lokalny magazyn"]
  end
  Z["Host obrazu zewnętrznego"]

  N --> P
  A --> P
  B --> P
  F --> P
  P -->|"API, cookie lub Bearer"| X
  P -->|"Logowanie, odzyskiwanie i sesja"| I
  X <-->|"Weryfikacja tokenu i wynik Identity"| I
  X -->|"Usunięcie tożsamości przez SDK admin"| I
  X <-->|"SQL i dane konta"| D
  X <-->|"Klucz i zawartość pliku"| M
  A -->|"Żądanie obrazu z przeglądarki"| Z
  B -->|"Żądanie obrazu z przeglądarki"| Z
```

| Granica | Zasoby, role i punkty wejścia | Skutek naruszenia |
|---|---|---|
| Przeglądarka → Express | Anonim ma dostęp do dwóch tras `/health`. Konto A i konto B mają ten sam zestaw uprawnień, każde do własnych danych. Wejścia obejmują URL, nagłówki, tokeny, JSON, tekst importu i multipart. Brak roli administratora udostępnionej przez REST. | Dostęp do danych innego konta, nieautoryzowany zapis lub usunięcie, zużycie pamięci i limitów. |
| Express ↔ Identity | JWT, identyfikator tożsamości, e-mail i metadane. Serwer wywołuje weryfikację sesji oraz osobną operację administracyjną przy usuwaniu konta. | Ujawnienie tokenu, błędne powiązanie konta lub pozostawienie aktywnej tożsamości po usunięciu danych. |
| Express ↔ Turso | Dane rodziny, fiszki, postęp, historia, ustawienia i poświadczenia serwerowe. Granicę własności egzekwują zapytania aplikacji. | Odczyt lub zmiana cudzych wierszy, utrata postępu, błędne kaskady i zużycie limitów bazy. |
| Express ↔ magazyn | Zdjęcia i klucze z `cards.image_file`. Dostęp do magazynu ma backend, a autoryzacja obrazu wynika z własności fiszki. | Odczyt lub utrata prywatnych obrazów, osierocone pliki i dodatkowe zużycie magazynu. |
| Przeglądarka ↔ pliki i hosty zewnętrzne | Pobrane kopie JSON, cache prywatnych obrazów i zewnętrzne adresy zdjęć. Dwa konta mogą korzystać z jednego profilu przeglądarki. | Lokalna dostępność kopii po wylogowaniu, użycie starszego obrazu z cache lub ujawnienie hostowi obrazu danych o połączeniu. |

Punkty montowania API i rozdzielenie frontendu od serwera wynikają z konfiguracji Express i Netlify Server. [server/app.js, linie 93–126](../../server/app.js#L93), [netlify/server/index.mjs, linie 1–12](../../netlify/server/index.mjs#L1)

## 3. Uwierzytelnianie i sesje

| Obszar | Wynik |
|---|---|
| Bearer i cookie | Poprawnie sformatowany nagłówek Bearer ma pierwszeństwo. W jego braku middleware odczytuje i dekoduje `nf_jwt`. Błędne kodowanie procentowe może rzucić wyjątek i przejść do odpowiedzi 500. Frontend używa względnych adresów API, `credentials: 'same-origin'` i próbuje odświeżyć sesję przed żądaniem. [server/auth.js, linie 5–9](../../server/auth.js#L5), [client/src/lib/api.js, linie 23–48](../../client/src/lib/api.js#L23) |
| Źródło zaufania | `IDENTITY_URL` ma pierwszeństwo. Wariant zapasowy odczytuje nagłówki bezpośrednio, więc ustawienie Express `trust proxy` samo go nie zabezpiecza. Kod nie wymusza HTTPS ani listy dozwolonych adresów, nie ustawia własnego limitu czasu weryfikacji ani jawnej polityki przekierowań. `netlify.toml` deklaruje `IDENTITY_URL` w kontekście `dev`. Vite kieruje lokalne `/api` do backendu i może przekazywać `/.netlify/identity` do skonfigurowanego hosta. [server/auth.js, linie 12–39](../../server/auth.js#L12), [server/app.js, linia 88](../../server/app.js#L88), [netlify.toml, linie 8–16](../../netlify.toml#L8), [vite.config.js, linie 6–18](../../vite.config.js#L6) |
| Odpowiedź Identity | Backend deleguje weryfikację JWT do `/user`. Przy sukcesie odczytuje JSON i zapisuje go w cache przed sprawdzeniem, czy `id` jest prawdziwe w sensie JavaScript. Brakuje walidacji typu i formatu `id` oraz pól używanych przy zakładaniu konta. Błąd sieci daje 503, odpowiedź spoza 2xx zwykle prowadzi do 401, a błędny JSON w odpowiedzi 2xx może dać 500. Awaria dostawcy zwracająca status HTTP może więc wyglądać klientowi jak wygaśnięcie sesji. [server/auth.js, linie 26–54 i 64–71](../../server/auth.js#L26), [client/src/lib/api.js, linie 51–70](../../client/src/lib/api.js#L51) |
| Mapowanie i pierwsze logowanie | Powiązanie używa `users.identity_id`. E-mail i nazwa są danymi profilu. `ON CONFLICT (identity_id) … RETURNING` ma zbiec równoległe pierwsze żądania do jednego konta, jeśli baza ma właściwy klucz unikalny. Mapowanie może utworzyć konto przy dowolnej chronionej trasie, w tym przy `GET /auth/me`. [server/auth.js, linie 43–54 i 63–71](../../server/auth.js#L43) |
| Cache i unieważnianie | Każda instancja aplikacji ma cache indeksowany pełnym tokenem. Trafienie omija Identity przez maksymalnie 60 s od zapisania wpisu, bez powiązania TTL z `exp`. Po przekroczeniu progu 1000 wpisów kolejna udana weryfikacja czyści mapę. Wylogowanie klienta wywołuje SDK i czyści stan interfejsu. Usunięcie konta usuwa z cache tylko token bieżącego żądania w tej instancji. Inny nadal akceptowany token może uruchomić ponowne utworzenie wiersza `users`. Osiągalność zależy od stanu Identity, instancji i czasu. [server/auth.js, linie 3 i 23–70](../../server/auth.js#L23), [server/routes/auth.js, linie 25–32](../../server/routes/auth.js#L25), [client/src/lib/auth.jsx, linie 140–168](../../client/src/lib/auth.jsx#L140) |
| CSRF i granica wdrożenia | Express nie sprawdza `Origin` ani tokenu CSRF dla mutacji z cookie. Część operacji `POST` obsługuje zwykły tekst lub multipart, a przykładowy zestaw nie wymaga treści. Brak CORS ogranicza odczyt odpowiedzi przez inne pochodzenie. Skuteczność ochrony przed samym zapisem zależy m.in. od `SameSite`, `Secure`, `HttpOnly`, domeny cookie, relacji między pochodzeniami oraz warstwy Netlify. Dla usunięcia konta ryzyko przejętej sesji zwiększa brak ponownego uwierzytelnienia na serwerze. [server/app.js, linie 93–124](../../server/app.js#L93), [server/routes/decks.js, linie 212, 422 i 466](../../server/routes/decks.js#L212), [server/routes/data.js, linie 152–159](../../server/routes/data.js#L152), [server/routes/auth.js, linie 13–32](../../server/routes/auth.js#L13) |

## 4. Macierz autoryzacji wszystkich operacji REST

Ścieżki mają wspólny prefiks `/api`. **U** oznacza wymagane uwierzytelnienie i `req.user.id` wyznaczone przez middleware. **D** oznacza zestaw wyszukany po `id` i właścicielu. **C** oznacza fiszkę wyszukaną po `id` przez zestaw właściciela. Wspólny test **SEC-005** obejmuje wszystkie chronione operacje bez sesji. Punkty własności są w `decks.js:31–39` i `cards.js:6–22`. Źródła w ostatniej kolumnie są względne do repozytorium.

| # | Operacja | Sesja i dane kontrolowane przez klienta | Własność, zakres i wynik dla konta B | Ryzyko i test · źródło |
|---:|---|---|---|---|
| 1 | `GET /health` | Publiczna, brak ID | Stała odpowiedź, bez odczytu danych konta w handlerze | SEC-004 · `server/app.js:105` |
| 2 | `GET /health/database-counts` | Publiczna, brak ID | Trzy globalne odczyty, widoczne też liczniki zasobów B | AUD-10, SEC-004 · `server/app.js:106–117` |
| 3 | `GET /auth/me` | U, brak ID w żądaniu | Profil uwierzytelnionego konta, możliwe pierwsze utworzenie jego wiersza | Cache i mapowanie, SEC-002/003 · `server/routes/auth.js:8–10`, `server/serializers.js:4–10` |
| 4 | `DELETE /auth/account` | U, brak docelowego ID z klienta | Usuwa U w SQL, jego pliki i `req.identityUser.id` w Identity. Brak parametru wskazującego B | AUD-03, SEC-003/015/016 · `server/routes/auth.js:13–32` |
| 5 | `GET /data/export` | U, `includeDates` | Zestawy, karty, historia, postęp i ustawienia U. Własność historii i postępu sprawdzana też przez zestaw | AUD-02, koszt i spójność migawki, SEC-009/013 · `server/routes/data.js:112–149` |
| 6 | `POST /data/import` | U, treść kopii | Nowe zestawy i fiszki U. ID z pliku nie wskazują istniejących danych B | AUD-01, integralność historii i limity, SEC-010–013 · `server/routes/data.js:152–191` |
| 7 | `GET /decks/:deckId/export` | U, `deckId`, `includeDates` | D oraz postęp i historia U w D. D należący do B zwraca 404 | AUD-02, SEC-006/009 · `server/routes/decks.js:49–72` |
| 8 | `GET /decks` | U, brak ID konta | Tylko zestawy U z licznikami fiszek | SEC-006 · `server/routes/decks.js:90–93` |
| 9 | `GET /decks/calendar` | U, `month`, opcjonalny `deckId` | Kalendarz U. Zestaw B zwraca 404, błędny parametr 422 | AUD-18, SEC-008/011 · `server/routes/decks.js:95–137` |
| 10 | `GET /decks/calendar/reviews` | U, lista `deckIds` | Kolejka i zestawy U. ID B są pomijane jak nieistniejące, błędna lista daje 422 | Rozmiar odpowiedzi, SEC-008/013 · `server/routes/decks.js:140–199` |
| 11 | `POST /decks` | U, pola zestawu | Tworzy zestaw U, właściciel z body jest ignorowany | Limit poza zapisem, SEC-006/013 · `server/routes/decks.js:42–46,75–86,202–208` |
| 12 | `POST /decks/sample` | U, brak ID i danych zestawu | Tworzy zestaw U, fiszki i pliki przykładowe | CSRF, wyścig limitu, częściowe awarie, SEC-005/013/016 · `server/routes/decks.js:212–248` |
| 13 | `GET /decks/:deckId` | U, `deckId` | D i wszystkie jego fiszki. Zestaw B zwraca 404 | SEC-006 · `server/routes/decks.js:251–255` |
| 14 | `GET /decks/:deckId/lesson` | U, `deckId` | D i kolejka oparta o postęp U. Zestaw B zwraca 404 | AUD-18, SEC-006/008 · `server/routes/decks.js:257–299` |
| 15 | `POST /decks/:deckId/lesson/:cardId/rate` | U, `deckId`, `cardId`, ocena, kierunek | W transakcji sprawdza razem C, D i U. Poprawne żądanie z fiszką spoza wskazanego zestawu daje 404, także gdy oba zestawy należą do U | AUD-09/13/14, SEC-007/012 · `server/routes/decks.js:302–387` |
| 16 | `PATCH /decks/:deckId` | U, `deckId`, nazwa, opis, języki | D, a `UPDATE` ponownie filtruje po U. Zestaw B zwraca 404. Brak zapisu właściciela z body | Równoległe częściowe edycje mogą nadpisać pola starszą wartością, SEC-006/014 · `server/routes/decks.js:390–405` |
| 17 | `DELETE /decks/:deckId` | U, `deckId` | D, zapis SQL ograniczony do U. Zestaw B zwraca 404. Po zapisie sprzątanie plików | Kaskady i awarie magazynu, SEC-006/015/016 · `server/routes/decks.js:408–418` |
| 18 | `POST /decks/:deckId/cards` | U, `deckId`, pola fiszki i opcjonalny plik | D i ponowne sprawdzenie własności w transakcji. Poprawne żądanie do zestawu B daje 404, bez zapisu pliku | Multipart przed sprawdzeniem D, limit fiszek poza transakcją, SEC-006/013/017 · `server/routes/decks.js:422–462` |
| 19 | `POST /decks/:deckId/cards/import` | U, `deckId`, `skipDuplicates`, tekst JSON | D i ponowne sprawdzenie własności w transakcji. Poprawne żądanie do B daje 404, bez dopisania fiszek | Parser przed kontrolą D, koszt historii i transakcji, SEC-006/010/011/013 · `server/routes/decks.js:466–535` |
| 20 | `GET /cards/:cardId/image` | U, `cardId`. `v` pełni funkcję cache | C przed dostępem do magazynu. Fiszka B zwraca 404 przy żądaniu obsłużonym przez Express | Prywatny cache rozróżnia Bearer, brak `Vary: Cookie`, SEC-006/018 · `server/routes/cards.js:27–40` |
| 21 | `PATCH /cards/:cardId` | U, `cardId`, tekst, obraz, strona obrazu, usunięcie obrazu | C sprawdzona ponownie w transakcji. Poprawne żądanie do B daje 404, brak zmiany `deck_id` | Sprzątanie plików i równoległa edycja, SEC-006/014/016/017 · `server/routes/cards.js:48–97` |
| 22 | `DELETE /cards/:cardId` | U, `cardId` | C przed transakcją. Usuwa fiszkę i aktualizuje zestaw, następnie usuwa wcześniej odczytany plik. Fiszka B zwraca 404 | Wyścig z podmianą obrazu, SEC-006/014–016 · `server/routes/cards.js:100–109` |
| 23 | `GET /stats` | U, `timeZone` | Historia po `review_log.user_id`, fiszki i ich kierunki po właścicielu zestawu. Brak docelowego ID konta | AUD-17/18/19/22, SEC-008/011/013 · `server/routes/statistics.js:8–46` |
| 24 | `GET /study/settings` | U, brak ID konta | Interwały U lub wartości domyślne | SEC-008 · `server/routes/study-settings.js:12–14` |
| 25 | `PUT /study/settings` | U, sześć interwałów | Walidowany zapis tylko dla U, `user_id` z middleware | SEC-008/014 · `server/routes/study-settings.js:16–34` |
| 26 | `DELETE /study/settings` | U, brak ID konta | Usuwa ustawienia U, zwraca domyślne | SEC-008 · `server/routes/study-settings.js:36–39` |

**AUD-10.** README opisuje liczniki jako tymczasową kontrolę wdrożenia. Publiczne udostępnienie pozwala obserwować rozmiar i zmiany w prywatnej bazie, a każde wywołanie wykonuje trzy agregaty. Zwykłe `/health` wystarcza do sprawdzenia odpowiedzi procesu. Jeśli potrzebna jest gotowość bazy, odpowiedź może podawać wyłącznie status. [README.md, linie 171–172](../../README.md#L171), [server/app.js, linie 105–117](../../server/app.js#L105)

## 5. Schemat i integralność danych

**Dowody z repozytorium.** Nie ma śledzonego DDL ani migracji aplikacji. README opisuje istniejącą bazę Turso i zawiera starsze pola uwierzytelniania. W repozytorium jest śledzony `data/fiszki.db`. Jego zawartość i pochodzenie pozostają nieustalone, a adapter go jawnie nie wskazuje. Poniżej są wymagania wyprowadzone z zapytań i proponowane zabezpieczenia schematu. [README.md, linie 127–136](../../README.md#L127), [server/db.js, linie 32–42](../../server/db.js#L32)

| Tabela | Kolumny używane przez kod | Oczekiwane ograniczenia i indeksy do sprawdzenia |
|---|---|---|
| `users` | `id`, `identity_id`, `username`, `username_key`, `created_at` | PK `id`. Unikalność `identity_id` potrzebna dla `ON CONFLICT`. Sprawdzić obowiązkowość mapowania w nowych wierszach, unikalność `username_key` oraz zgodność starszych rekordów i domyślnych wartości kolumn. |
| `decks` | `id`, `user_id`, `name`, `description`, `front_lang`, `back_lang`, `created_at`, `updated_at` | PK `id`, wymagany FK do `users` z kaskadą. Indeks `(user_id, updated_at, id)` dla listy i eksportu. |
| `cards` | `id`, `deck_id`, `front`, `back`, `image_file`, `image_url`, `image_side`, `position`, `created_at`, `updated_at` | PK `id`, wymagany FK do `decks` z kaskadą. Indeks `(deck_id, position, id)`. Zweryfikować obowiązkowość tekstu, nieujemną pozycję, dopuszczalne strony obrazu i wykluczenie równoczesnego pliku i URL. Unikalność pozycji wymaga sprawdzenia danych historycznych. |
| `learning_progress` | `user_id`, `card_id`, `direction`, `rating`, `unlocked_rating`, `next_review_at`, `updated_at` | `UNIQUE` lub PK `(user_id, card_id, direction)` potrzebne dla zapisu oceny. FK do `users` i `cards` z kaskadami. Indeks zaczynający się od `card_id` przy kaskadzie fiszki. Zweryfikować zakres ocen, kierunki, obowiązkowość pól i format dat. |
| `review_log` | `id`, `user_id`, `card_id`, `direction`, `rating`, `reviewed_at` | Oczekiwany PK `id`, FK do użytkownika i fiszki oraz kaskady. Indeksy `(user_id, reviewed_at, id)` i zaczynający się od `card_id`. Zweryfikować `NOT NULL`, kierunek, zakres oceny i datę. |
| `study_settings` | `user_id`, `interval_1`–`interval_6` | PK lub `UNIQUE (user_id)` dla aktualizacji, FK do `users` z kaskadą. Całkowite minuty i `CHECK` zgodny z regułą aplikacji, od 0 dla pierwszej oceny, od 1 dla pozostałych, do 525 600. |

Konkretne zależności DDL wynikają z zapisu tożsamości, oceny i ustawień oraz z usuwania. Zwykłe FK do `users` i `cards` nie gwarantują, że oba rekordy wskazują to samo konto. Ten warunek egzekwuje kod przy zapisie. W przyszłej weryfikacji schematu trzeba sprawdzić także istniejące niespójne wiersze. [server/auth.js, linie 43–54](../../server/auth.js#L43), [server/routes/decks.js, linie 315–378](../../server/routes/decks.js#L315), [server/routes/study-settings.js, linie 16–38](../../server/routes/study-settings.js#L16)

- **SQL.** W przejrzanych zapytaniach wartości wejściowe są parametrami. Dynamiczne fragmenty to stałe wyrażenia, liczba placeholderów lub nazwy z kodu. `parseId` dopuszcza jednak część liczb spoza bezpiecznego zakresu JS, a adapter konwertuje `bigint` na `Number`. Przy takich ID możliwe jest zlanie różnych identyfikatorów. Warunki właściciela ograniczają skutek w normalnej ścieżce. [server/validation.js, linie 187–191](../../server/validation.js#L187), [server/db.js, linie 3–19](../../server/db.js#L3), [server/routes/decks.js, linie 146–165](../../server/routes/decks.js#L146)
- **Transakcje.** Ocena i dziennik, oba importy, wieloetapowe zapisy fiszek i usuwanie w SQL mają transakcje zapisu. Adapter włącza `PRAGMA foreign_keys = ON`, wykonuje commit lub próbuje rollbacku i zamyka transakcję. Skuteczność FK trzeba potwierdzić dla lokalnego testowego klienta oraz trybu połączenia i transakcji używanego przy wdrożeniu. Eksport i statystyki składają wynik z oddzielnych odczytów, więc równoległa zmiana może rozdzielić ich migawkę. [server/db.js, linie 40–63](../../server/db.js#L40), [server/routes/data.js, linie 112–149](../../server/routes/data.js#L112), [server/routes/statistics.js, linie 8–46](../../server/routes/statistics.js#L8)
- **Limity.** Sprawdzenie liczby zestawów przy tworzeniu, próbce i imporcie konta oraz liczby fiszek przy zwykłym dodaniu wyprzedza właściwy zapis. Dwa żądania przy progu mogą oba przejść kontrolę. Import do istniejącego zestawu sprawdza liczbę i duplikaty wewnątrz transakcji. [server/routes/decks.js, linie 42–46, 202–224, 422–441 i 484–515](../../server/routes/decks.js#L422), [server/routes/data.js, linie 160–171](../../server/routes/data.js#L160)
- **AUD-09.** Bezpieczna idempotencja wymaga klucza operacji ograniczonego do konta i powiązanego z konkretną oceną, fiszką oraz kierunkiem. Sprawdzenie własności, trwała rejestracja klucza, zapis historii i postępu oraz utrwalenie wyniku powinny być atomowe. Powtórzenie tej samej operacji oddaje poprzedni wynik, a ten sam klucz z inną treścią daje konflikt. Odrębne oceny, w tym dozwolone ponowienie po ocenie 1, muszą pozostać możliwe. Konflikt dwóch różnych sesji wymaga osobnego kontraktu współbieżności, zgodnego z AUD-13/14. Przed zmianą trzeba potwierdzić schemat, zgodność starszych klientów i zasady retencji kluczy. [server/routes/decks.js, linie 302–387](../../server/routes/decks.js#L302), [server/leitner.js, linie 77–105](../../server/leitner.js#L77)

## 6. Bezpieczeństwo plików, importu i eksportu

### Obrazy

- **Zapis.** Multer buforuje jeden plik w pamięci, domyślnie do 5 MiB, i dopuszcza 20 pól po 64 KiB. Serwer rozpoznaje prefiksy JPG, PNG, GIF, WebP i AVIF. SVG jest wykluczony. Prefiks nie dowodzi poprawności całego obrazu. Brakuje kontroli wymiarów, liczby klatek i łącznej puli magazynu na konto. Przetwarzanie w przeglądarce bywa pomijane, więc usunięcie EXIF nie jest gwarantowane. [server/uploads.js, linie 8–51](../../server/uploads.js#L8), [client/src/lib/images.js, linie 41–89](../../client/src/lib/images.js#L41)
- **Klucze i dostęp.** Klucz ma 128 bitów losowości i rozszerzenie z listy formatów. Klient podaje ID fiszki, a klucz odczytu pochodzi z jej autoryzowanego wiersza. Lokalny adapter dodatkowo odrzuca separatory ścieżek i specjalne klucze `.` oraz `..`. Zapis lokalny ma granice katalogu i uprawnień systemu plików. Netlify Blobs korzysta z kontekstu platformy, współdzielonego magazynu i żądanej silnej spójności. Również tam konto oddziela SQL, więc odrębne konta nie mają odrębnej przestrzeni kluczy. [server/uploads.js, linie 19–32 i 49–74](../../server/uploads.js#L19), [server/blob-store.js, linie 6–51](../../server/blob-store.js#L6)
- **Prywatny cache.** Poprawna odpowiedź obrazu zastępuje `no-store` rocznym `private, immutable`, z `Vary: Authorization`. Cookie jest podstawowym mechanizmem klienta. Czyszczenie `blob:` w React nie czyści cache HTTP, a rozpoczęte wcześniej pobranie może utworzyć adres `blob:` po wyczyszczeniu mapy. Potrzebny jest test dwóch sesji w jednym profilu przeglądarki z tym samym URL obrazu oraz test zmiany konta przy opóźnionym pobraniu. [server/routes/cards.js, linie 27–40](../../server/routes/cards.js#L27), [client/src/lib/images.js, linie 99–138](../../client/src/lib/images.js#L99), [client/src/lib/auth.jsx, linie 54–70](../../client/src/lib/auth.jsx#L54)
- **Zewnętrzne adresy.** Walidacja przyjmuje `http` i `https`. Żądanie wykonuje przeglądarka jako obraz, więc obejmuje prywatność połączenia i potencjalny dostęp przeglądarki do adresów lokalnych. W tej ścieżce Express zapisuje adres i go nie pobiera. `no-referrer` ogranicza przekazywane informacje, a zasady mixed content i dostęp do sieci prywatnej zależą od przeglądarki. [server/validation.js, linie 136–143](../../server/validation.js#L136), [client/src/components/CardImage.jsx, linie 32–40](../../client/src/components/CardImage.jsx#L32), [client/src/lib/images.js, linie 141–150](../../client/src/lib/images.js#L141)

### Import i eksport

- **Format i limity.** Kopie konta i zestawu używają wersji 1. Obsługiwany jest też starszy format fiszek. Import tekstu ma limit 25 MiB, a parser zwykłej listy dopuszcza 2 MiB. Kopia konta ma limit 500 zestawów i 2000 fiszek w zestawie. Parser importu do istniejącego zestawu dopuszcza do 5000 pozycji wejściowych, po czym obowiązuje limit 2000 fiszek zapisanych w zestawie. Import postępu dopuszcza dwa unikalne kierunki na fiszkę. Historia nie ma oddzielnego limitu liczby wpisów ani przedziału dat. [shared/constants.js, linie 1–13](../../shared/constants.js#L1), [shared/card-import.js, linie 26–85 i 88–158](../../shared/card-import.js#L26), [server/routes/decks.js, linie 466–515](../../server/routes/decks.js#L466)
- **Własność i duplikaty.** Import nadaje nowe ID. Postęp i historia mapują się po pozycjach nowo wstawionych fiszek i są zapisywane z U. Posiadacz kopii może skopiować zawarte w niej dane na własne konto. Format nie uwierzytelnia źródła kopii i nie pobiera danych z obcego konta. Import do zestawu wykrywa duplikaty po tekście i stosuje `skipDuplicates`. Import konta odrzuca błędy walidacji, ale nie odrzuca wykrytych duplikatów tekstu. Ponowienie tego importu może dodać drugi zestaw wraz z historią. [server/data-transfer.js, linie 22–76](../../server/data-transfer.js#L22), [server/routes/data.js, linie 77–104 i 165–191](../../server/routes/data.js#L77), [server/routes/decks.js, linie 483–531](../../server/routes/decks.js#L483)
- **Postęp i daty.** Import sprawdza zakres ocen i kierunki. Akceptuje niezależne `rating` i `unlockedRating` oraz daty rozpoznawane przez `Date.parse`, które następnie zapisuje w oryginalnym formacie. Można w ten sposób odtworzyć własny postęp z pominięciem przejść i ograniczeń sesji nauki oraz wpłynąć na własne statystyki. Jest to również mechanizm przenoszenia postępu między kopiami. Trzeba ustalić granice pożądanego zachowania. Daty z offsetami i formaty niestandardowe mogą różnie działać w porównaniach tekstowych SQL i w JavaScript. Statystyki filtrują przyszłe zdarzenia w części rekonstrukcji serii, ale ich agregaty dzienne powstają wcześniej, a licznik wszystkich ocen korzysta z tych agregatów. [shared/card-import.js, linie 26–85](../../shared/card-import.js#L26), [server/data-transfer.js, linie 56–76](../../server/data-transfer.js#L56), [server/routes/statistics.js, linie 10–32](../../server/routes/statistics.js#L10), [server/statistics.js, linie 243–296](../../server/statistics.js#L243)
- **Atomowość i koszt.** Zapis jednego importu jest transakcyjny, z partiami do 100 wierszy. Parsowanie, serializacja części kopii i walidacja mogą tworzyć kilka reprezentacji w pamięci. Import do istniejącego zestawu ponownie parsuje dokument pod transakcją zapisu. Eksport i statystyki mogą pobierać całą historię bez stronicowania. Rzeczywiste pułapy trzeba zmierzyć lokalnie przed ustaleniem limitów. [server/data-transfer.js, linie 3–19](../../server/data-transfer.js#L3), [server/routes/data.js, linie 88–101 i 112–189](../../server/routes/data.js#L88), [server/routes/decks.js, linie 466–499](../../server/routes/decks.js#L466)
- **Renderowanie i kompletność.** Przejrzane widoki renderują tekst fiszek i opisów przez interpolację React. Nie znalazłem ścieżki surowego HTML dla tych pól. Eksport tworzy zwykły plik JSON zawierający prywatne dane. AUD-01 i AUD-02 są potwierdzone statycznie. Eksport zawiera interwały, import je waliduje, ale nie zapisuje. Kopia pomija obrazy, a import tworzy fiszki z pustymi polami obrazu. [client/src/pages/DeckPage.jsx, linie 74–77 i 223](../../client/src/pages/DeckPage.jsx#L74), [client/src/components/DataTransferDialogs.jsx, linie 39–50](../../client/src/components/DataTransferDialogs.jsx#L39), [shared/data-transfer.js, linie 5–26 i 69–78](../../shared/data-transfer.js#L5), [server/routes/data.js, linie 73–104 i 166–188](../../server/routes/data.js#L73), [server/data-transfer.js, linie 28–40](../../server/data-transfer.js#L28)

## 7. Usuwanie danych i częściowe awarie

Konto przechodzi przez **commit SQL → usuwanie obrazów → usuwanie Identity → lokalne zapomnienie tokenu → 204**. Zestaw i fiszka przechodzą przez **commit SQL → usuwanie obrazów → 204**. SQL zakłada właściwe kaskady. Usuwanie z magazynu i Identity nie ma trwałego stanu ponowienia.

| Zdarzenie | Skutek dla konta | Skutek dla zestawu lub fiszki | Co może zobaczyć klient |
|---|---|---|---|
| libSQL odrzuca zapis przed commit | Rollback danych konta, bez przejścia dalej | Rollback, bez usuwania plików | Błąd. Przy problemie komunikacyjnym w trakcie commitu wynik może być niejednoznaczny. |
| Kaskady nie działają lub są niepełne | Możliwe pozostałe zestawy, postęp, historia lub ustawienia. Polityka FK może też odrzucić usunięcie | Możliwe pozostałe zależne wiersze lub odrzucony zapis | Błąd albo 204, zależnie od rzeczywistego DDL i trybu połączenia. |
| Jeden lub więcej plików nie daje się usunąć | SQL pozostaje usunięty, operacja przechodzi do Identity | SQL pozostaje usunięty, plik może zostać w magazynie | **204 mimo pozostałych plików.** Błąd jest logowany, nie zgłaszany wyżej. |
| Identity zgłasza błąd | Dane aplikacji mogą być już usunięte. Tożsamość może pozostać aktywna | Brak wywołania Identity | **204 mimo niepełnego usunięcia konta.** UI pokazuje sukces. |
| Żądanie przerwane po commicie lub proces kończy się między krokami | Możliwe usunięcie SQL bez plików lub Identity. Brak zapisanego etapu sprzątania | Możliwe pozostawienie plików | Brak odpowiedzi albo błąd transportu. Samo przerwanie po stronie klienta nie gwarantuje przerwania handlera. |
| Ponowienie po częściowym sukcesie | Przy nadal akceptowanej sesji middleware może utworzyć nowy pusty rekord. Utracony wykaz kluczy plików utrudnia ponowne sprzątanie | Usunięty identyfikator zwykle zwróci 404. Nie ma ponowienia sprzątania po kluczu | Wynik kolejnego żądania nie potwierdza kompletności pierwszego. |
| Wyścig podmiany i usunięcia obrazu | Konto lub zestaw zbiera klucze w transakcji. Sprzątanie nadal zależy od wyniku magazynu | Usunięcie fiszki używa klucza odczytanego przed własną transakcją. Równoległa podmiana może zostawić nowszy plik | Możliwy 204 przy osieroconym pliku. |

**AUD-03 jest potwierdzony statycznie.** Do projektu poprawki potrzebny jest trwały stan usuwania, ponowienie niezależnych kroków i sposób raportowania kompletności. Osobno trzeba rozstrzygnąć, kiedy zablokować dostęp oraz automatyczne odtwarzanie konta i jaki stan pokazać po częściowym wykonaniu. Przy dodawaniu fiszki i próbki istnieje odwrotne ryzyko. Blok sprzątania obejmuje fragment po commicie, więc błąd późniejszego odczytu lub budowy odpowiedzi może usunąć plik wskazywany przez już zapisany wiersz. [server/routes/auth.js, linie 13–32](../../server/routes/auth.js#L13), [server/routes/decks.js, linie 212–248 i 408–462](../../server/routes/decks.js#L212), [server/routes/cards.js, linie 48–109](../../server/routes/cards.js#L48), [server/uploads.js, linie 54–64](../../server/uploads.js#L54)

## 8. Konfiguracja, zależności i sekrety

| Obszar | Wynik |
|---|---|
| Zmienne środowiskowe | Adapter wymaga `TURSO_DATABASE_URL` i `TURSO_AUTH_TOKEN`. Uwierzytelnianie czyta `IDENTITY_URL`. Ustawienia aplikacji to m.in. `HOST`, `PORT`, `API_PORT`, `TRUST_PROXY`, `ALLOW_EMBEDDING`, `MAX_UPLOAD_MB`. Magazyn wybiera tryb na podstawie `NETLIFY` lub `NETLIFY_BLOBS_CONTEXT`. `FISZKI_DEV` steruje komunikatem startowym. `JWT_SECRET`, `BCRYPT_ROUNDS`, `SQLITE_DRIVER` i `DATA_DIR` pojawiają się w starszej dokumentacji lub testach. Aktualny kod uwierzytelniania i adapter ich nie używają. [server/config.js, linie 23–44](../../server/config.js#L23), [server/db.js, linie 33–40](../../server/db.js#L33), [server/blob-store.js, linie 6–10](../../server/blob-store.js#L6) |
| Automatyczne źródła konfiguracji | Start lokalny automatycznie ładuje `.env` z katalogu repozytorium. Vite wywołuje `loadEnv` z pustym prefiksem po stronie konfiguracji i korzysta z portu oraz adresu Identity. W przejrzanym źródle klienta nie znalazłem przekazywania sekretów Turso do frontendu. Adapter wraca do `process.env` nawet przy przekazanym obiekcie konfiguracji bez wartości. `netlify dev` ma skonfigurowany adres Identity powiązanej witryny. [server/index.js, linie 5–16](../../server/index.js#L5), [vite.config.js, linie 6–18](../../vite.config.js#L6), [server/db.js, linie 33–37](../../server/db.js#L33), [netlify.toml, linie 8–16](../../netlify.toml#L8) |
| Pliki i logi | `.gitignore` obejmuje `.env*`, z wyjątkiem `.env.example`, oraz `.local-data/` i `.netlify`. Repozytorium śledzi `data/fiszki.db` i `dist/`. Ustalenie dotyczy obecności ścieżek. Wartości rzeczywistych sekretów, zawartość bazy, historia Git i zawartość wygenerowanego pakietu nie zostały zweryfikowane. Nieobsłużone błędy są logowane w całości, a błędy dostawców i magazynu także przez `message`. Nie potwierdziłem, że te komunikaty zawierają dane wrażliwe. [ .gitignore, linie 1–8](../../.gitignore#L1), [server/app.js, linie 69–72](../../server/app.js#L69), [server/uploads.js, linie 55–62](../../server/uploads.js#L55) |
| Nagłówki, CORS i częstotliwość | Express i deklaracja Netlify ustawiają CSP, `nosniff`, `no-referrer` i ograniczenia osadzania. CSP dopuszcza obrazy z `http:`, `https:`, `data:` i `blob:`. W Express brak middleware CORS i aktywnego limitera żądań. `rate-limit.js` i limity rejestracji/logowania z konfiguracji nie są podłączone do tras. Limity Identity i edge, HSTS oraz faktyczne nagłówki odpowiedzi wymagają dowodu z wdrożenia. [server/app.js, linie 17–41 i 80–126](../../server/app.js#L17), [netlify.toml, linie 18–25](../../netlify.toml#L18), [server/rate-limit.js, linie 8–47](../../server/rate-limit.js#L8) |
| Lockfile i Node | Lockfile v3 przypina m.in. libSQL 0.18.0, Identity 2.0.1, Blobs 11.1.12, Netlify Server 0.1.6, Express 5.3.0, Multer 2.5.0 i Vite 8.3.8. Projekt wymaga Node ≥22.13, Vite na linii 22 wymaga ≥22.12, a Netlify deklaruje linię `22` dla buildu. Do potwierdzenia pozostają dokładne wersje buildu, runtime i środowiska testowego. Różnice mogą wpływać m.in. na `fetch`, obsługę dat i natywny adapter lokalnego libSQL. Ustalenie wersji nie stanowi oceny podatności zależności. [package.json, linie 7–37](../../package.json#L7), [package-lock.json, wpis Vite](../../package-lock.json#L15695), [netlify.toml, linie 1–6](../../netlify.toml#L1) |

## 9. Rejestr i macierz testów

Priorytety, dowody i powiązania R-01–R-12 są w [rejestrze ustaleń](findings.md#rejestr-r). Scenariusze SEC i zależności LR/SC są w [macierzy SEC](../testing/SEC.md).

## 10. Ustalenia oznaczone jako pilne

1. **R-01 · P0.** Ustalić na podstawie autoryzowanego dowodu konfiguracyjnego, czy produkcja używa stałego adresu Identity i jakie ma gwarancje na granicy proxy. Poprawka powinna uniezależnić cel weryfikacji od nagłówków żądania.
2. **AUD-03 i R-02/R-05 · P1.** Zaprojektować usuwanie jako proces z obsługą częściowego wykonania i blokadą ponownego utworzenia usuwanego konta. Zabezpieczyć sprzątanie obrazów niezależne od dostarczenia odpowiedzi klientowi.
3. **AUD-10 · P1.** Wycofać publiczne globalne liczniki albo ograniczyć diagnostykę do zatwierdzonego dostępu.
4. **R-08 · P1.** Potwierdzić izolację według SEC-020 przed uruchomieniem testów API. Po uzyskaniu izolacji zacząć od granicy Identity, rozdzielenia kont i usuwania.

## 11. Stan potwierdzenia wdrożeniowego

Transkrypcja konfiguracji Netlify w sekcji 10 pakietu potwierdza istnienie publicznego endpointu Identity. Właściciel zgłosił brak `IDENTITY_URL` w sprawdzonych ustawieniach. Brakuje dowodu późniejszego ustawienia zmiennej, redeployu i osiągalności R-01 na produkcji. Z transkrypcji wynika też rejestracja publiczna z potwierdzaniem e-maila i włączonym logowaniem Google. Zmiana rejestracji, poprawki bezpieczeństwa i kontrakt częściowego usuwania pozostają w [rejestrze decyzji](../decisions.md).
