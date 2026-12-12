# Zamknięcie etapu 02 · MyFiszki 2.0

12 grudnia 2026 r. Zakończono techniczny audyt, odizolowano regresje API i zapisano punkt odniesienia UI. Etap 03 może rozpocząć Art Direction oraz projektowanie w Figma. Gotowość do wdrożenia wymaga osobnego potwierdzenia po spełnieniu warunków poniżej. [Audyt UI i wydajności](ui-performance.md) · [Handoff do etapu 03](../handoff-03.md).

## Zweryfikowany punkt odniesienia

- **Izolacja** — ISO-001–ISO-014 **14/14 PASS**, SEC-020 **PASS** na docelowym obrazie Docker Desktop, Linux amd64, Node v24.24.0. Testy otrzymały syntetyczne dane, lokalne Identity i magazyn w tmpfs po sprawdzeniu sieci, uprawnień i konfiguracji procesu. [Dowody i uruchomienie](../testing/isolation.md).
- **Testy** — **81 PASS, 0 FAIL, 0 SKIP, 3 diagnostyczne TODO**, z dwoma testami syntetycznymi liczonymi raz. Jest 54 przypadków z `npm test` oraz 25 zaliczonych regresji z pięciu przeniesionych plików API. Pakiet D korzysta z wyników pakietów B i C.
- **LR** — zweryfikowano niezależność kierunku pytania i zapisu, ocenianie, odblokowanie, granice terminów UTC, interwały serwera, atomowy zapis i stary import. Pokrycie UI, wznowienia i równoległych sesji pozostaje otwarte. [Macierz LR](../testing/LR.md).
- **SC** — zweryfikowano jednostki agregacji, domyślną rekonstrukcję passy, granice planu i kolejki, izolację historii oraz rollback. Kaskady i kopie sprawdzono w schemacie syntetycznym. Spójność migawki przy równoległym zapisie i scenariusze przeglądarkowe są niewykonane. [Macierz SC](../testing/SC.md).
- **SEC** — sprawdzono rzeczywiste middleware Express z lokalnym transportem, odmowę dostępu do obcych fiszek i obrazów, awarię weryfikacji, rollback SQL oraz wybrane błędy zapisu obrazów. Pokrycie cyklu sesji, CSRF, pełnej macierzy częściowych awarii i zachowania cache w przeglądarce jest częściowe albo niewykonane. [Macierz SEC](../testing/SEC.md).

Pakiet B udostępnia punkty podmiany zależności w testach. Domyślne ścieżki nadal prowadzą do adaptera Turso, weryfikacji Netlify Identity i dotychczasowego wyboru magazynu. Pakiet C przeniósł testy API i dołożył scenariusze regresji. Pakiet D dodał dokumentację na podstawie statycznego przeglądu oraz pomiaru wcześniejszych artefaktów. Największe obszary do profilowania to pakiet startowy, duże listy z obrazami, odczyt kolejki po ocenie oraz agregacja historii. [Dowody](ui-performance.md#punkt-odniesienia-wydajności).

## Otwarte ustalenia i kolejność prac

| Priorytet | Otwarte sprawy |
|---|---|
| 1. Bezpieczeństwo i prywatność | R-01 (P0) wymaga zaufanego celu produkcyjnego Identity i bezpiecznej odmowy. Przed wydaniem rozstrzygnąć także sesje, CSRF, cache prywatnych obrazów i częściowe usunięcie (R-02–05, R-09, AUD-03), globalne liczniki (AUD-10) oraz pochodzenie śledzonej bazy (R-12). |
| 2. Integralność nauki i historii | Diagnostyka potwierdziła duplikowanie historii po ponowieniu (AUD-09), różnicę odpowiedzi dla dat z równoważnym offsetem (AUD-18) i zawyżanie statystyk przez przyszłe zdarzenia (AUD-19). AUD-17 pozostaje ustaleniem statycznym dotyczącym domyślnych interwałów w rekonstrukcji passy. Ustalić kontrakt kopii i dat oraz kolejność napraw AUD-01/02/06/09/13–24 i R-07 zgodnie z wpływem na zapis i czytelność postępu. |
| 3. Wydanie, wydajność i utrzymanie | Zweryfikować bezpośrednie wejścia w SPA (AUD-05), zmierzyć historię, kolejkę i koszt importu (AUD-07/08, R-06), utrzymać zgodność instrukcji oraz pokrycia testów (AUD-04/11). Oddzielenie logiki od ekranów (AUD-12) ma zakres do osobnej akceptacji. Ocenić R-10/11 wraz z pracami nad danymi i prywatnością. |

Pakiet C potwierdził uruchamialność pięciu przeniesionych plików w izolacji dla zakresu AUD-04. ISO i SEC-020 dostarczają aktualny dowód dla R-08 w zweryfikowanym środowisku testowym. Pozostałe szczegóły i statusy historyczne są w rejestrze. [Rejestr AUD/R](findings.md).

## Ograniczenia i warunki przed wdrożeniem

1. Zamknąć R-01 i ocenić ryzyka bezpieczeństwa z sekcji wyżej w osobno autoryzowanym środowisku przedprodukcyjnym. Potwierdzić zachowanie rzeczywistej Identity, cookie, proxy, magazynu, bezpośrednich wejść do SPA i usuwania konta przy częściowych awariach.
2. Potwierdzić rzeczywiste DDL Turso, indeksy, klucze obce, kaskady i retencję historii. Testy potwierdziły te własności dla syntetycznego schematu `file:` libSQL. Rzeczywisty DDL, duże zbiory, starsze rekordy, współbieżność z usługą zdalną oraz limity dostawców wymagają odrębnych dowodów. Zweryfikować pochodzenie śledzonej bazy bez używania jej w testach. [Schemat](../testing/isolation.md#proponowany-schemat-syntetyczny-i-dane).
3. Uzgodnić wersje Node dla buildu i runtime. W zweryfikowanym środowisku wykonać świeży build i testy przeglądarkowe na tablecie, laptopie i telefonie, z klawiaturą, dotykiem, powiększeniem, dwoma motywami i ograniczonym ruchem. Sprawdzić ścieżkę do zapisanej powtórki, przypadki błędów oraz wejścia krytyczne dla danych. [Decyzje o środowisku](../decisions.md) · [Zakres audytu UI](ui-performance.md).
4. Przed wdrożeniem zaakceptować zakres, otwarte ryzyka i sposób wycofania. Dla ewentualnej migracji wymagana jest osobna akceptacja i potwierdzona możliwość odtworzenia. Potwierdzić utrzymanie kosztu 0 zł miesięcznie. [Wymagania produktu](../PRODUCT.md).
