# Docelowe środowisko testowe MyFiszki

Zatwierdzona platforma to Docker Desktop na WSL2, Linux amd64. VirtualBox pozostaje wariantem rezerwowym do osobnego zatwierdzenia. Budżet dodatkowy wynosi 0 zł miesięcznie. [Decyzje](../decisions.md).

## Uruchomienie pakietów B i C

Z katalogu repozytorium, przy uruchomionym Docker Desktop:

```powershell
pwsh -NoProfile -File tests/isolation/run.ps1
```

Tymczasowy standard testowy to Node **v24.24.0** z oficjalnego obrazu `node:24-bookworm-slim`, przypiętego do `sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8`. Dockerfile sprawdza wersję i instaluje zależności z lockfile dla Linux amd64 przez `npm ci --omit=dev --ignore-scripts`. Skrypt buduje z osobnego katalogu z 53 jawnie wymienionymi plikami oraz anonimową konfiguracją klienta Docker. Wbudowane obrazy przykładowe zastępuje syntetyczny piksel. Punkt startowy serwera, archiwum, sekrety i lokalna baza nie wchodzą do obrazu. [Dockerfile](../../tests/isolation/Dockerfile) · [Lista wejść i uruchomienie](../../tests/isolation/run.ps1).

Skrypt tworzy kontener z `network=none`, rootfs tylko do odczytu, tmpfs `/scratch` 64 MiB i `no-new-privileges`. Sprawdza konfigurację przed startem, następnie skrypt w kontenerze instaluje reguły nftables i oddaje sterowanie procesowi UID/GID 65534 z pustymi grupami i wszystkimi maskami capabilities równymi zero. Reguły przepuszczają TCP na `127.0.0.1:18080` (Express) i `127.0.0.1:18081` (Identity). Port 18082 służy wyłącznie jako aktywny odbiornik testu odmowy. Baza `file:`, obrazy i pliki tymczasowe trafiają do `/scratch`. [Reguły nftables](../../tests/isolation/loopback.nft) · [Bramka](../../tests/isolation/run.js) · [Fixture](../../tests/isolation/fixture.js).

Pierwszy kontener kończy kontrole izolacji i syntetycznego API oraz jest usuwany przed uruchomieniem drugiego kontenera. Drugi powtarza kontrole, wykonuje istniejące `npm test` oraz uruchamia szeregowo pięć testowych plików API. Każdy zestaw API ma świeży plik libSQL i lokalną Identity na tych samych dwóch dozwolonych portach. Błąd kontroli izolacji blokuje start aplikacji i testów. Skrypt usuwa kontenery, katalog kontekstu i znacznik obrazu utworzonego dla przebiegu.

## ISO-001–ISO-014

12 grudnia 2026 r., Docker Engine 29.8.0, `desktop-linux`, obraz `linux/amd64`. Wynik **14/14 PASS**.

| Kontrola | Dowód z docelowego obrazu |
|---|---|
| ISO-001, ISO-002 | Platforma zgodna, `network=none`, tylko `lo`, brak tras zewnętrznych. |
| ISO-003, ISO-004 | HTTP 200 na portach 18080 i 18081. |
| ISO-005–ISO-007 | Nasłuch 18082 potwierdzony przez inode gniazda w `/proc`. Próba TCP, przekierowanie i niezależny proces potomny zakończyły się timeoutem. |
| ISO-008, ISO-009 | UID/GID 65534, puste grupy, zerowe capabilities, `NoNewPrivs=1`, `Seccomp=2`. Próba zmiany nftables odrzucona. |
| ISO-010–ISO-012 | Zapis w tmpfs 64 MiB powiódł się. Bezpośredni zapis poza tmpfs i zapis przez symlink zwróciły `EROFS`. Brak montowań hosta, opublikowanych portów i Docker socket. |
| ISO-013 | Zgodna lista 53 wejść pakietu C i zmiennych procesu. Ścieżki wykluczone z obrazu zwróciły `ENOENT`. |
| ISO-014 | Kod 0, zamknięte nasłuchy i klient bazy, reset fixture po sukcesie oraz błędzie, usunięty kontener i katalog kontekstu. |

## SEC-020

**PASS.** Proces z syntetycznymi wartościami `TURSO_DATABASE_URL` i `IDENTITY_URL` zakończył się kodem 78 przed importem aplikacji. Niedozwolony odbiornik odnotował zero połączeń. Test potwierdził brak plików `.env` i punktu startowego, który je ładuje, oraz odmowę zapisu poza tmpfs.

## Wyniki pakietu C

Syntetyczne API **2/2 PASS** w każdym kontenerze. Potwierdzono FK także w transakcji, odrzucenie osieroconych rekordów, kaskady, odrębne konta A i B, odmowę anonimowego i obcego dostępu do obrazu oraz lokalne usunięcie tożsamości A z zachowaniem konta B.

`npm test` dał **54 PASS**, 0 FAIL, 0 SKIP. Pięć przeniesionych plików API dało **25 PASS**, 0 FAIL, 0 SKIP i **3 TODO** z niezaliczonymi oczekiwaniami diagnostycznymi dla AUD-09, AUD-18 i AUD-19. Kod końcowy przebiegu wyniósł 0. Dwa testy syntetyczne liczone raz dają łącznie 81 PASS. [LR](LR.md) · [SC](SC.md) · [SEC](SEC.md).

Przegląd pakietu B potwierdził dotychczasowe adaptery domyślne, rzeczywiste middleware Express i lokalny transport używany wyłącznie w fixture. Historyczne przypadki rejestracji, haseł, limitów loginu i podpisu JWT dotyczyły wycofanej usługi logowania. Lokalny pakiet C sprawdza przekazanie sesji, przyjęcie lub odmowę przez Identity, brak utworzenia profilu po odmowie lub awarii i zachowanie dostępu po usunięciu konta. Cykl zarządzany przez rzeczywistego dostawcę pozostaje poza tym przebiegiem.

## Diagnoza środowiska

Raporty odnotowały Windows x64, włączoną wirtualizację, Docker Desktop 4.92.0 i WSL 2.7.14. Pierwsza diagnostyka nie potwierdziła gotowości silnika, trybu dystrybucji WSL ani dostępności SLAT. Późniejszy odczyt lokalnego kontekstu `desktop-linux` potwierdził klienta i silnik 29.8.0, API 1.56, Linux amd64 na jądrze `6.18.33.2-microsoft-standard-WSL2`, Compose 5.5.1 i Buildx 0.37.1. Na etapie tej diagnostyki nie sprawdzono egzekwowania filtra ani pracy BuildKit. Wydajność przyszłego przebiegu przeglądarkowego pozostaje do pomiaru. VirtualBox 7.2.22 był dostępny. [Późniejsze wyniki pilotażu syntetycznego](docker-pilot.md).

## Wymagania izolacji

| Obszar | Wymaganie dla docelowego obrazu i przebiegu |
|---|---|
| Sieć | `network=none`, bez publikacji portów. `nftables` z domyślną odmową w przestrzeni sieciowej kontenera. Dopuszczone są tylko zatwierdzone porty TCP na `127.0.0.1` i odpowiedzi na te połączenia. Reguły obowiązują Node, biblioteki natywne, procesy potomne i ewentualną przeglądarkę. |
| Uprawnienia procesów | Zaufany start zakłada i sprawdza filtr przed wykonaniem testu. Błąd kończy start. Test i jego procesy działają bez roota, dodatkowych grup i capabilities. Wymagane `no-new-privileges`. |
| System plików | Obraz i rootfs tylko do odczytu. Wydzielony tmpfs na bazę, obrazy, pliki tymczasowe i ewentualny profil przeglądarki. Brak montowań katalogów hosta i Docker socket. Weryfikacja rzeczywistej ścieżki obejmuje odsyłacze poza katalog przebiegu. |
| Zawartość obrazu | Jawna lista źródeł i zależności. Wykluczone `.env*`, `data/fiszki.db`, `.local-data`, `.netlify`, `.git`, istniejący `dist` i profile przeglądarki. Zależności z lockfile i natywny libSQL dla Linux amd64 przygotowane przed odłączeniem. |
| Konfiguracja | Jawna lista dozwolonych zmiennych i pełny zestaw lokalnych zależności. Brak produkcyjnych sekretów, konfiguracji Turso/Netlify, proxy i dziedziczonych mechanizmów preload. Odrzucić niedozwolone ustawienia przed importem aplikacji lub zainicjalizowaniem klienta usługi. |
| Express i Identity | Uruchomić rzeczywiste middleware i routery Express na loopbackie z lokalną atrapą Identity, obejmując w testach właściwe operacje weryfikacji i usuwania. Transport atrapy ma jawny cel, odrzuca przekierowania i ma ograniczony czas oczekiwania. Bez lokalnego punktu startowego ładującego `.env`, bez Netlify Dev. |
| Baza, magazyn i czas | Syntetyczny, świeży libSQL z adresem `file:` w tmpfs, jawnie wskazany tymczasowy magazyn plików oraz kontrolowany zegar dla terminów, historii i przypadków zmiany dnia. Bez połączenia z produkcją. |

Fixture przekazuje do `createApp` klienta libSQL dla lokalnego pliku, jawny magazyn i transport Identity z ustalonym adresem, odmową przekierowań i limitem czasu. Rzeczywiste middleware Express nadal weryfikuje tożsamość i kontroluje dostęp do zasobów. Czas ustala `node:test` przez mock `Date`. [Express](../../server/app.js#L80) · [Fixture](../../tests/isolation/fixture.js).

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

### Plan danych dla kolejnych scenariuszy i reset

- **Konta i zestawy.** Dwa syntetyczne profile Identity, A i B, z rozłącznymi sesjami, rozpoznawalnymi danymi i niepokrywającymi się ID. A ma dwa zestawy, B co najmniej jeden. Dwa zestawy A pozwalają sprawdzić zarówno izolację między kontami, jak i niezgodność pary zestaw–fiszka w obrębie konta.
- **Fiszki i czas.** Stała chwila odniesienia `2026-03-29T00:30:00.000Z`. Fiszki tekstowe, mały syntetyczny obraz, fiszka bez wiersza postępu, opanowana w obu kierunkach oraz fiszka z różnymi ocenami w obu kierunkach. Osobne terminy tuż przed chwilą odniesienia, dokładnie w niej i tuż po niej. A ma własne interwały, B korzysta z domyślnych i ma odrębne testy zapisu ustawień.
- **Historia i import.** Wpisy po obu stronach północy w Warszawie, przypadki zmiany czasu i granicy miesiąca. Oddzielne zestawy wejść dla przyszłej historii, offsetów, błędnej daty i formatu starszego niż kopia v1. Fixture importu obejmują tablicę `polish`/`english`, kopię zestawu i konta, duplikaty oraz obce pola ID. Te przypadki dokumentują aktualny kontrakt lub znaną rozbieżność, bez zmiany algorytmu.
- **Reset.** Każdy niezależny przypadek dostaje świeżą bazę, podkatalog obrazów, nową aplikację, nowe sesje i zegar. Przypadki współbieżności świadomie dzielą jeden stan. Sprzątanie zamyka klientów, nasłuch, bazę i przeglądarkę przed usunięciem katalogu należącego do danego przebiegu.

## Warunki uruchomienia testów API

1. Zweryfikować konfigurację docelowego obrazu, w tym zawartość, sieć, porty, uprawnienia, montowania i zapis. Powtórzyć na nim właściwe kontrole ISO-001–ISO-014 z procesami i konfiguracją docelową. Zachować dowody wszystkich kontroli. [Raport pilotażu](docker-pilot.md).
2. Wykonać obowiązkową kontrolę SEC-020 przed uruchomieniem API. Użyć syntetycznego znacznika odziedziczonej konfiguracji i niedozwolonego celu. Potwierdzić odmowę przed inicjalizacją klienta, brak odczytu `.env`, brak zapisu poza tmpfs i blokadę niedozwolonego ruchu. Próby egress obejmują działający port poza listą, przekierowanie i niezależny proces potomny. Jakiekolwiek niepowodzenie wstrzymuje właściwe testy. [Macierz SEC](SEC.md).
3. Po potwierdzeniu granicy sprawdzić inicjalizację nowej bazy, FK w zapytaniach i transakcjach, kaskady oraz rozdział dwóch kont przez middleware. Potwierdzić zamknięcie nasłuchu i uchwytów oraz reset po sukcesie i błędzie.
4. Dopiero po tych kontrolach wykonywać scenariusze API z [LR](LR.md), [SC](SC.md) i [SEC](SEC.md). Przed przyszłymi testami UI powtórzyć kontrole dla uruchamianej przeglądarki w tymczasowym profilu pod tymi samymi ograniczeniami.

Atrybuty produkcyjnych cookie, proxy, cykl sesji Netlify, rzeczywisty DDL Turso i przeglądarka pozostają poza weryfikacją tego środowiska.
