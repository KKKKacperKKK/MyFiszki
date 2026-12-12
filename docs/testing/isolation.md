# Docelowe środowisko testowe MyFiszki

Zatwierdzona platforma to Docker Desktop na WSL2, Linux amd64. VirtualBox pozostaje wariantem rezerwowym do osobnego zatwierdzenia. Budżet dodatkowy wynosi 0 zł miesięcznie. Szczegóły zależności i schematu pochodzą z planu historycznego (sekcja 8 pakietu MYFISZKI_AUDIT_MATERIALS), a platforma i warstwy izolacji z decyzji podjętych po diagnostyce (sekcje 1, 9–11). Implementacja wymaga osobnego zatwierdzenia. [Decyzje](../decisions.md).

## Diagnoza środowiska

Raporty odnotowały Windows x64, włączoną wirtualizację, Docker Desktop 4.92.0 i WSL 2.7.14. Pierwsza diagnostyka nie potwierdziła gotowości silnika, trybu dystrybucji WSL ani dostępności SLAT. Późniejszy odczyt lokalnego kontekstu `desktop-linux` potwierdził klienta i silnik 29.8.0, API 1.56, Linux amd64 na jądrze `6.18.33.2-microsoft-standard-WSL2`, Compose 5.5.1 i Buildx 0.37.1. Na etapie tej diagnostyki nie sprawdzono egzekwowania filtra ani pracy BuildKit. Wydajność przyszłego przebiegu przeglądarkowego pozostaje do pomiaru. VirtualBox 7.2.22 był dostępny. [Późniejsze wyniki pilotażu syntetycznego](docker-pilot.md).

## Wymagania izolacji

| Obszar | Wymaganie dla docelowego obrazu i przebiegu |
|---|---|
| Sieć | `network=none`, bez publikacji portów. `nftables` z domyślną odmową w przestrzeni sieciowej kontenera. Dopuszczone są tylko zatwierdzone porty TCP na `127.0.0.1` i odpowiedzi na te połączenia. Reguły obowiązują Node, biblioteki natywne, procesy potomne i ewentualną przeglądarkę. |
| Uprawnienia procesów | Zaufany start zakłada i sprawdza filtr przed wykonaniem testu. Błąd kończy start. Test i jego procesy działają bez roota, dodatkowych grup i capabilities. Wymagane `no-new-privileges`. |
| System plików | Obraz i rootfs tylko do odczytu. Wydzielony tmpfs na bazę, obrazy, pliki tymczasowe i ewentualny profil przeglądarki. Brak montowań katalogów hosta i Docker socket. Weryfikacja rzeczywistej ścieżki obejmuje odsyłacze poza katalog przebiegu. |
| Zawartość obrazu | Jawna lista źródeł i zależności. Wykluczone `.env*`, `data/fiszki.db`, `.local-data`, `.netlify`, `.git`, istniejący `dist` i profile przeglądarki. Zależności z lockfile i natywny libSQL dla Linux amd64 przygotowane przed odłączeniem. Docelowa wersja Node pozostaje otwarta. |
| Konfiguracja | Jawna lista dozwolonych zmiennych i pełny zestaw lokalnych zależności. Brak produkcyjnych sekretów, konfiguracji Turso/Netlify, proxy i dziedziczonych mechanizmów preload. Odrzucić niedozwolone ustawienia przed importem aplikacji lub zainicjalizowaniem klienta usługi. |
| Express i Identity | Uruchomić rzeczywiste middleware i routery Express na loopbackie z lokalną atrapą Identity, obejmując w testach właściwe operacje weryfikacji i usuwania. Transport atrapy ma jawny cel, odrzuca przekierowania i ma ograniczony czas oczekiwania. Bez lokalnego punktu startowego ładującego `.env`, bez Netlify Dev. |
| Baza, magazyn i czas | Syntetyczny, świeży libSQL z adresem `file:` w tmpfs, jawnie wskazany tymczasowy magazyn plików oraz kontrolowany zegar dla terminów, historii i przypadków zmiany dnia. Bez połączenia z produkcją. |

Samo przekazanie obiektu do `loadConfig` nie zapewnia izolacji, ponieważ adapter bazy i wybór magazynu mogą korzystać z konfiguracji procesu. W miejscach składania zależności projekt zakłada jawny wybór bazy, magazynu, klienta Identity i zegara. [Express](../../server/app.js#L80), [punkt wejścia lokalnego](../../server/index.js#L5), [adapter bazy](../../server/db.js#L32), [magazyn](../../server/blob-store.js#L6), [usuwanie tożsamości](../../server/routes/auth.js#L25).

## Proponowany schemat syntetyczny i dane

To **syntetyczny schemat kontraktowy**. Lokalne klucze i wartości domyślne mają odtworzyć zależności używane przez zapytania. Nie ma repozytoryjnego DDL potwierdzającego schemat produkcji. Zawartość `data/fiszki.db` pozostaje poza zakresem. [README.md](../../README.md#L127), [server/db.js](../../server/db.js#L32)

| Tabela | Minimalne kolumny i wymagania zapytań | Proponowane ograniczenia syntetyczne |
|---|---|---|
| `users` | `id INTEGER PRIMARY KEY`, `identity_id TEXT UNIQUE`, `username TEXT`, `username_key TEXT`, `created_at TEXT`. Unikalność `identity_id` jest konieczna dla `ON CONFLICT`. | `NOT NULL` dla pól tworzonych przez bieżący kod. `UNIQUE (username_key)` jako założenie testowe. Profil bez lokalnego hasła. |
| `decks` | `id INTEGER PRIMARY KEY`, `user_id INTEGER`, `name`, `description`, `front_lang`, `back_lang`, `created_at`, `updated_at`. | Wymagany `user_id → users.id ON DELETE CASCADE`. Tekst i znaczniki czasu `NOT NULL`. Domyślne `description = ''` oraz języki `auto` mogą ułatwić przygotowanie danych. Bieżący kod podaje te wartości przy wstawianiu. |
| `cards` | `id INTEGER PRIMARY KEY`, `deck_id INTEGER`, `front`, `back`, `image_file`, `image_url`, `image_side`, `position INTEGER`, `created_at`, `updated_at`. | Wymagany `deck_id → decks.id ON DELETE CASCADE`. Tekst i pozycja wymagane, pozycja nieujemna. Pola obrazu domyślnie `NULL`, `image_side` domyślnie `both`, z listą `front`, `back`, `both`. Co najwyżej jedno źródło obrazu. Pozycja bez ograniczenia unikalności do czasu ustalenia zgodności danych historycznych. |
| `learning_progress` | `user_id`, `card_id`, `direction`, `rating`, `unlocked_rating`, `next_review_at`, `updated_at`. `UNIQUE (user_id, card_id, direction)` lub równoważny PK jest konieczny dla UPSERT. | FK do `users` i `cards` z kaskadami. Kierunek `pl_en` lub `en_pl`, oceny całkowite 1–6. Dopuścić `NULL` w `unlocked_rating` i `next_review_at` dla przypadków zgodności obsługiwanych przez odczyt. Brak domyślnego zapisu postępu. |
| `review_log` | `id INTEGER PRIMARY KEY`, `user_id`, `card_id`, `direction`, `rating`, `reviewed_at`. Baza generuje ID, bo INSERT go nie podaje, a statystyki używają go do sortowania. | Wymagane FK do `users` i `cards` z kaskadami. Kierunki i oceny jak wyżej. Wymagany tekstowy czas zdarzenia. Wiersze historii pozostają rozróżniane przez ID, co pozwala testować AUD-09. |
| `study_settings` | `user_id INTEGER PRIMARY KEY` lub `UNIQUE NOT NULL`, `interval_1`–`interval_6` w minutach. | FK do `users` z kaskadą. Wymagane liczby całkowite, pierwszy interwał od 0, pozostałe od 1, wszystkie do 525 600. Wartości domyślne wynikają z **braku wiersza** i logiki aplikacji. |

**Indeksy testowe.** `decks(user_id, updated_at, id)`, `cards(deck_id, position, id)`, `review_log(user_id, reviewed_at, id)` oraz indeksy zaczynające się od `card_id` w tabelach postępu i historii. PK postępu pokrywa odczyt po użytkowniku, fiszce i kierunku. Dodatkowe indeksy lub ograniczenia wymagają dowodu z konkretnego zapytania albo planu wykonania.

**Daty i kaskady.** Zwykłe fixture używają kanonicznego UTC ISO. Kolumny dat pozostają tekstowe, żeby dało się sprawdzić zachowanie obecnego kodu wobec danych historycznych i niestandardowych dat. Należy sprawdzić FK także po otwarciu transakcji i na wszystkich używanych połączeniach. Jeżeli `PRAGMA foreign_keys` nie obejmuje wymaganej ścieżki, kontrola izolacji ma przerwać testy. Same FK do konta i fiszki nie potwierdzają wspólnego właściciela. Tę właściwość nadal weryfikują routery i testy dwóch kont. [server/auth.js](../../server/auth.js#L43), [server/routes/decks.js](../../server/routes/decks.js#L315), [server/routes/statistics.js](../../server/routes/statistics.js#L10), [server/routes/study-settings.js](../../server/routes/study-settings.js#L16)

### Dane syntetyczne i reset

- **Konta i zestawy.** Dwa syntetyczne profile Identity, A i B, z rozłącznymi sesjami, rozpoznawalnymi danymi i niepokrywającymi się ID. A ma dwa zestawy, B co najmniej jeden. Dwa zestawy A pozwalają sprawdzić zarówno izolację między kontami, jak i niezgodność pary zestaw–fiszka w obrębie konta.
- **Fiszki i czas.** Stała chwila odniesienia `2026-03-29T00:30:00.000Z`. Fiszki tekstowe, mały syntetyczny obraz, fiszka bez wiersza postępu, opanowana w obu kierunkach oraz fiszka z różnymi ocenami w obu kierunkach. Osobne terminy tuż przed chwilą odniesienia, dokładnie w niej i tuż po niej. A ma własne interwały, B korzysta z domyślnych i ma odrębne testy zapisu ustawień.
- **Historia i import.** Wpisy po obu stronach północy w Warszawie, przypadki zmiany czasu i granicy miesiąca. Oddzielne zestawy wejść dla przyszłej historii, offsetów, błędnej daty i formatu starszego niż kopia v1. Fixture importu obejmują tablicę `polish`/`english`, kopię zestawu i konta, duplikaty oraz obce pola ID. Te przypadki dokumentują aktualny kontrakt lub znaną rozbieżność, bez zmiany algorytmu.
- **Reset.** Każdy niezależny przypadek dostaje świeżą bazę, podkatalog obrazów, nową aplikację, nowe sesje i zegar. Przypadki współbieżności świadomie dzielą jeden stan. Sprzątanie zamyka klientów, nasłuch, bazę i przeglądarkę przed usunięciem katalogu należącego do danego przebiegu.

## Warunki uruchomienia testów API

1. Zweryfikować konfigurację docelowego obrazu, w tym zawartość, sieć, porty, uprawnienia, montowania i zapis. Powtórzyć na nim właściwe kontrole ISO-001–ISO-014 z procesami i konfiguracją docelową. Zachować dowody wszystkich kontroli. [Raport pilotażu](docker-pilot.md).
2. Wykonać obowiązkową kontrolę SEC-020 przed uruchomieniem API. Użyć syntetycznego znacznika odziedziczonej konfiguracji i niedozwolonego celu. Potwierdzić odmowę przed inicjalizacją klienta, brak odczytu `.env`, brak zapisu poza tmpfs i blokadę niedozwolonego ruchu. Próby egress obejmują działający port poza listą, przekierowanie i niezależny proces potomny. Jakiekolwiek niepowodzenie wstrzymuje właściwe testy. [Macierz SEC](SEC.md).
3. Po potwierdzeniu granicy sprawdzić inicjalizację nowej bazy, FK w zapytaniach i transakcjach, kaskady oraz rozdział dwóch kont przez middleware. Potwierdzić zamknięcie nasłuchu i uchwytów oraz reset po sukcesie i błędzie.
4. Dopiero po tych kontrolach wykonywać scenariusze API z [LR](LR.md), [SC](SC.md) i [SEC](SEC.md). Przed przyszłymi testami UI powtórzyć kontrole dla uruchamianej przeglądarki w tymczasowym profilu pod tymi samymi ograniczeniami.

Pilotaż potwierdził mechanizmy separacji dla syntetycznych procesów HTTP. Izolacja aplikacji i zachowanie natywnego libSQL, middleware z lokalnymi zależnościami oraz ewentualnej przeglądarki wymagają osobnych dowodów. Atrybuty produkcyjnych cookie, proxy, cykl sesji Netlify i rzeczywisty DDL Turso pozostają poza weryfikacją lokalnej atrapy.
