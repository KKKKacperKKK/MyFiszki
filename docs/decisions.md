# Rejestr decyzji MyFiszki 2.0

Stan po pilotażu 6.3 i utrwaleniu dokumentacji 6.4. Źródła to zatwierdzony zakres użytkownika, [zasady projektu](../AGENTS.md), sekcja 1 pakietu MYFISZKI_AUDIT_MATERIALS i raporty wskazane przy ustaleniach.

## Zatwierdzone

| Decyzja | Zakres |
|---|---|
| Ciągłość nauki | Zachować istniejące mechanizmy obu trybów, API i zgodność zapisanych danych. Zmiana algorytmu lub kontraktu wymaga osobnej akceptacji. [Kontrakt nauki](learning-contract.md) |
| Integralność danych | Ma pierwszeństwo, wspólnie z ciągłością nauki, nad wyglądem i grywalizacją. |
| Redesign | Rozwój istniejącej aplikacji poprzez redesign. Większy refaktoring wymaga osobnej akceptacji. [Zakres produktu](PRODUCT.md) |
| Figma przed implementacją zmian wizualnych | Zatwierdzony projekt rozstrzyga decyzje wizualne i zakres implementacji. [Kierunek projektowy](DESIGN.md) |
| Główne urządzenia | Tablet i laptop. Podstawowe funkcje dostępne przy ograniczonym ruchu i efektach. |
| Koszt | Dodatkowy budżet infrastruktury 0 zł miesięcznie. |
| Gałąź | `codex/myfiszki-2`. |
| Platforma testowa | Docker Desktop na WSL2, Linux amd64. VirtualBox jako wariant rezerwowy do osobnej decyzji o użyciu. |
| Wielowarstwowa izolacja | Izolacja systemowa, procesowa i aplikacyjna, z syntetycznymi zależnościami i obowiązkową kontrolą SEC-020. Zatwierdzony pilotaż dał 14/14 PASS na obrazie syntetycznym. [Wymagania](testing/isolation.md), [pilotaż](testing/docker-pilot.md) |
| Uprawnienia do zmian | Przed istotną zmianą plan do akceptacji. Implementacja środowiska, commit, push, migracja i wdrożenie wymagają osobnej wyraźnej zgody. |

## Oczekujące na decyzję lub potwierdzenie

| Kwestia | Dostępny dowód lub propozycja |
|---|---|
| Docelowa wersja Node.js | Netlify konfiguruje linię 22 dla buildu, a log Deploy Preview potwierdza Node 22.23.5 i npm 10.9.9. Runtime produkcyjny i rewizja tego buildu pozostają niepotwierdzone. W planie kandydatem był Node 22.x, później wskazano także Node 24 dla środowiska docelowego. Wybór i zgodność nadal otwarte. |
| Rzeczywisty schemat produkcyjny Turso | Brak potwierdzonego DDL, indeksów i kaskad. Planowany libSQL wykorzysta syntetyczny schemat kontraktowy. |
| Pochodzenie `data/fiszki.db` | Śledzona ścieżka. Brak ustaleń o pochodzeniu i zawartości. Wykluczona z testów. [R-12](audits/findings.md#rejestr-r) |
| R-01 i Identity | Zgłoszony brak `IDENTITY_URL` w sprawdzonych ustawieniach i transkrypcja konfiguracji endpointu. Brak potwierdzenia zmiany ustawień, osiągalności na produkcji lub wdrożenia poprawki. Proponowany stały, zaufany cel HTTPS z odmową przy braku konfiguracji i walidacją odpowiedzi. [Audyt](audits/security.md) |
| Idempotencja | Proponowana jedna zmiana postępu i jedno zdarzenie na intencję oceny, z atomowym ponowieniem. Otwarte zasady konfliktów równoległych sesji. |
| Ocenianie przed terminem | Proponowana odmowa dla nowej oceny nienależnego kierunku z uwzględnieniem bezpiecznego ponowienia przyjętej operacji. |
| Polityka powrotu po ocenie 1 | Propozycja zachowania przy interwale 0 powrotu przy kolejnym starcie lekcji. |
| Zmiana interwałów podczas sesji | Proponowane aktualne ustawienia serwera i spójna z nimi etykieta w UI. |
| Wznowienie sesji | Proponowany nowy odczyt należnych powtórek. Dokładne odtwarzanie pozycji, kolejki i odsłonięcia pozostaje nierozstrzygnięte. |
| Definicja passy | Proponowane neutralne dni bez wymaganych powtórek i zapis rzeczywistego terminu dla nowych zdarzeń. Interpretacja niepełnej historii wymaga ustalenia. |
| Strefy czasu | Proponowana jednolita `Europe/Warsaw` i zdefiniowanie „7 dni” jako lokalnych dni kalendarzowych. Strefa, znaczenie okna i zgodność starszych dat pozostają otwarte. |
| Retencja historii | Proponowane zachowanie historycznych osiągnięć po usunięciu zestawu. Osobno rozstrzygnąć retencję i usuwanie danych po zamknięciu konta. |
| Import i eksport | Zakres przenoszenia historii i dat, walidacja postępu, duplikaty, odtwarzanie ustawień i obrazów. Proponowane utrzymanie przenoszenia historii bez automatycznych przyszłych nagród. |
| Grywalizacja | Szczegółowe reguły XP, pass, celów i nagród pozostają otwarte. Oparcie ich o historię wymaga zasad importu, retencji i idempotencji. |
| Kalendarz i etykiety statystyk | Proponowane rozróżnienie planu dzisiaj od powtórek należnych teraz, start tylko z niepustą kolejką i precyzyjne jednostki miar. |
| Polityki kont i obrazów | Propozycje rejestracji na zaproszenie, rozliczania częściowego usunięcia konta, ponownego potwierdzenia tożsamości oraz zasad cache, hostów obrazów i metadanych. [Audyt bezpieczeństwa](audits/security.md) |
| Implementacja i odbiór środowiska | Krok 6.4 obejmuje dokumentację. Docelowy obraz, kontrola izolacji i właściwe testy oczekują na osobny etap. |

Zależności produktowe i oczekiwania testów opisują [kontrakt nauki](learning-contract.md), [macierz SC](testing/SC.md) i [rejestr AUD/R](audits/findings.md).
