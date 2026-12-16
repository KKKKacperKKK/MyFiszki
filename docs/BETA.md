# Etap 06 — MyFiszki 2.0

## Izolacja i koszt

Projekt [myfiszki-beta](https://app.netlify.com/projects/myfiszki-beta) ma ID
`3b4b3b26-4808-4c3a-b134-a80e8ad6b71b`. Nie używaj lokalnego powiązania
Netlify ani pliku .env. Nie importuj zmiennych, kont, obrazów ani danych rodziny.
Sprawdź Free i pozostałe limity obu usług przed wdrożeniem. Nie włączaj
doładowań ani płatnych dodatków. Wspólny limit zespołu Netlify może wstrzymać
także inne projekty. Przy braku zapasu zatrzymaj wdrożenie.

## Turso

1. Zaloguj się do właściwej organizacji Free. Wybierz Create Database,
   nazwę myfiszki-beta, pustą bazę libSQL i region UE. Alternatywnie użyj
   [CLI](https://docs.turso.tech/cli/db/create) w Bash/WSL z katalogu repozytorium.
   Pomiń create, jeśli baza już istnieje.

   ~~~sh
   turso auth login
   turso db create myfiszki-beta
   turso db show myfiszki-beta --url
   turso db shell myfiszki-beta "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
   ~~~

2. Sprawdź pełną zgodność URL z panelem nowej bazy i brak tabel aplikacji.
   Przy rozbieżności przerwij. Wykonaj [import](https://docs.turso.tech/cli/db/shell)
   w Bash. W razie błędu zamknij sesję bez ręcznego COMMIT i sprawdź stan.

   ~~~sh
   turso db shell myfiszki-beta < sql/schema-v2.sql
   turso db shell myfiszki-beta "PRAGMA integrity_check"
   turso db shell myfiszki-beta "PRAGMA foreign_key_check"
   turso db shell myfiszki-beta "SELECT count(*) FROM users"
   ~~~

3. Oczekuj ok, braku naruszeń oraz zera użytkowników. Porównaj .schema
   z sql/schema-v2.sql (17 tabel aplikacji). W panelu bazy wybierz Generate Token
   z zapisem tylko dla tej bazy lub użyj prywatnego terminala
   `turso db tokens create myfiszki-beta --expiration 30d`.
   Zapisz token bezpośrednio w ustawieniach bety. Odnów przed wygaśnięciem.
   Nie umieszczaj go w Git, czacie, logach ani VITE_*.

## Netlify

1. Projekt już utworzony. Przy odtwarzaniu wybierz Add new project → ręczne
   utworzenie pustego projektu, a po zmianie ID lub domeny zaktualizuj
   zabezpieczenia w netlify/server/index.mjs przed publikacją.
2. W Project configuration → Environment variables ustaw wyłącznie w tym projekcie,
   w kontekście Production (główne wdrożenie **bety**), dostępne w runtime serwera.
   Usuń ewentualne dziedziczenie sekretów innych aplikacji dla bety.

   | Klucz | Wartość |
   |---|---|
   | TURSO_DATABASE_URL | pełny libsql://myfiszki-beta-…turso.io z Turso |
   | TURSO_AUTH_TOKEN | nowy sekret z kroku 3 |
   | IDENTITY_URL | https://myfiszki-beta.netlify.app/.netlify/identity |
   | MYFISZKI_REWARDS | true |

3. W [Identity](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/get-started/)
   wybierz Enable Identity, sprawdź pustą listę i ustaw Registration → Invite only.
   Nie kopiuj ustawień OAuth, webhooków ani kluczy produkcji.
4. W Build & deploy → Continuous deployment → Repository → Link repository
   wybierz GitHub → KKKKacperKKK/MyFiszki → codex/myfiszki-2-implementacja.
   Przed pierwszym buildem sprawdź gałąź, katalog główny repo, Node 22,
   npm run build, dist oraz Netlify Server dla /api/*. Wyłącz branch deploys
   i Deploy Previews. Powiązanie może rozpocząć pierwsze wdrożenie automatycznie.
   Sprawdź SHA w Deploys. Po zmianie zmiennych wykonaj ponowne wdrożenie.
5. Publikuj tylko dist i serwer z netlify/server. Bez tests/demo, lokalnego
   serwera, aliasów Identity i danych logowania. Blobs korzysta automatycznie
   z kontekstu projektu i magazynu card-images przy pierwszym zapisie.
   Nie ustawiaj ręcznie NETLIFY_BLOBS_CONTEXT ani tokenów innego projektu.
6. Sprawdź /api/health (200), /api/auth/me bez sesji (401), brak dostępu
   do /.env, /tests/demo/identity.js i /data/fiszki.db. W Identity → Invite users
   zaproś dwa kontrolowane adresy, otwórz linki na domenie bety, ustaw nowe
   hasła i zaloguj się w dwóch profilach przeglądarki. Sprawdź odświeżenie sesji.
7. Na koncie A dodaj zestaw, fiszkę z obrazem i ocenę w obu kierunkach.
   Po odświeżeniu sprawdź obraz, termin, historię, statystyki, XP, ćwiczenia,
   osiągnięcia, garderobę i zapis awatara. Na B sprawdź odmowę dostępu do
   zestawu i obrazu A. Sprawdź prywatność profilu przed zgodą, po włączeniu
   rankingu i po wycofaniu zgody. Zweryfikuj jednokrotne nagrody po zamknięciu
   okresu. Sprawdź obiekt w Blobs bety i rekordy w Turso bety.

## Próba migracji po odrębnej zgodzie na kopię

Repozytorium nie zawiera wersjonowanego migratora ani potwierdzonego zrzutu
DDL z działającej produkcji. Podstawą jest sześć tabel z kontraktu backendu
1.0 i tests/isolation/schema.sql. Historyczna data/fiszki.db nie opisuje
wersji Identity. Migracja dodaje obiekty i sprawdza kolumny. IF NOT EXISTS
nie naprawi obiektu o tej samej nazwie z innym kluczem lub ograniczeniem.
Zdarzenia zachowują identyfikatory usuniętych kart. Dane profilu i wyposażenia
są przechowywane m.in. w explorers.settings. Historia 1.0 nie generuje wstecz XP.

1. Dopiero po zgodzie zatrzymaj zapisy na czas spójnej kopii. W prywatnym
   katalogu szyfrowanym poza Git wykonaj w Bash `turso db shell "$SOURCE" .dump > v1.sql`
   z uprzednio zweryfikowanym źródłem i dostępem odczytowym. Sprawdź wynik,
   zapisz sumę SHA-256, zabezpiecz oryginał. Osobno zabezpiecz Blobs i mapowanie
   Identity. Zrzut SQL nie obejmuje tych usług. Wznów zapisy po kopii próbnej.
2. Offline załaduj dump do nowego pliku `sqlite3 -bail baseline.db < v1.sql`.
   Sprawdź integralność i liczby wierszy względem źródła. Skopiuj zamknięty plik
   do trial.db. Bez połączeń z usługami i bez publikacji danych porównaj
   sqlite_master, table_info, foreign_key_list, index_list i index_info z bazą
   referencyjną z schema-v2.sql. Przy różnicach w tabelach 1.0 lub kolizji
   nazw przerwij i dostosuj migrację po analizie.
3. Uruchom dwukrotnie `sqlite3 -bail trial.db < sql/migration-v1-to-v2.sql`.
   Po każdym przebiegu sprawdź integrity_check, foreign_key_check i DDL.
   Podłącz baseline.db przez ATTACH jako old. Dla każdej z sześciu tabel
   porównaj count(*) oraz oba kierunki EXCEPT, np.
   `SELECT * FROM old.learning_progress EXCEPT SELECT * FROM main.learning_progress`.
   Wymagaj pustych różnic także dla ocen, terminów, historii i ustawień.
4. Błąd próby oznacza odrzucenie trial.db i odtworzenie z kopii. Przed
   przyszłym przełączeniem wykonaj świeżą kopię przy zatrzymanym zapisie,
   zachowaj starą bazę i poprzedni deploy. Przy błędzie przywróć razem
   poprzedni deploy i połączenie ze starą bazą przed wznowieniem zapisów.
   Jeśli pojawiły się nowe zapisy, zabezpiecz obie wersje i uzgodnij różnice
   przed cofnięciem. Nie kasuj tabel jako sposobu wycofania.
