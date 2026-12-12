# Kontrakt nauki MyFiszki

Punkt odniesienia do redesignu z kroku 6.4. Dowody i linie źródłowe zawiera [audyt nauki](audits/learning.md). Ochronę przepływów planuje [macierz LR](testing/LR.md), a skutki zmian w danych pochodnych pokrywają [SC](testing/SC.md) i [SEC](testing/SEC.md).

## Zatwierdzone wymagania produktowe

- Zachować oba tryby nauki, kierunkowy postęp, kontrakty API i zgodność z dotychczasowymi zestawami oraz zapisanym postępem. Ciągłość nauki i integralność danych mają pierwszeństwo.
- Zatwierdzony projekt Figma wyznacza zakres zmian wizualnych. Podstawowe działania muszą pozostać dostępne na tablecie i laptopie przy obsłudze dotykiem oraz klawiaturą i przy ograniczonym ruchu. Grywalizacja pozostaje opcjonalna dla podstawowego przebiegu nauki.
- Zmiany algorytmu, większy refaktoring, zmiany kontraktów i migracje wymagają osobnej akceptacji. [Zakres produktu](PRODUCT.md), [decyzje](decisions.md).

## Zachowanie w analizowanej wersji

### Klasyczna nauka

Wejście `/decks/:deckId/study` pobiera karty w kolejności zestawu i pokazuje awers pierwszej. Zmiana pozycji resetuje odsłonięcie. Na pierwszej karcie cofanie zatrzymuje na początku, przejście dalej z ostatniej otwiera podsumowanie, a cofnięcie z niego pokazuje awers ostatniej karty. Użytkownik może odwracać kartę, nawigować przyciskami, klawiaturą i gestami oraz używać głośnika bez odwracania karty. Fokus przenosi się na widoczną stronę, jeśli znajdował się wewnątrz karty.

Tasowanie restartuje sesję w nowym porządku, przywrócenie porządku używa kolejności z API, a restart z podsumowania zachowuje bieżącą kolejność. Odświeżenie lub wyjście kończy lokalny przebieg. Sesja nie tworzy postępu ani historii. Ustawienie języka syntezy zapisuje metadane zestawu, a tempo jest preferencją lokalną. Pusty zestaw ma osobny stan, niedostępny kieruje do listy, błąd odczytu pozwala ponowić próbę, a nieudana zmiana języka cofa optymistyczną aktualizację. [StudyPage](../client/src/pages/StudyPage.jsx#L83), [błędy i język](../client/src/pages/StudyPage.jsx#L330), [FlipCard](../client/src/components/FlipCard.jsx#L104).

### Lekcje i kierunki

Lekcję jednego lub wielu zestawów rozpoczyna się z planu. React pobiera jednocześnie interwały i należne powtórki przez `GET /api/decks/calendar/reviews`. Trasa `GET /api/decks/:deckId/lesson` pozostaje dostępna jako osobny kontrakt. Termin musi być pusty albo `<= teraz`. Plan może pokazać pozycje zaplanowane później tego samego dnia, więc start może dać pustą kolejkę. [Odczyty REST](audits/architecture.md#4-inwentaryzacja-kontraktów-rest-api), [plan](audits/statistics.md#5-kalendarz-powtórek).

Fiszka ma dwa niezależne postępy `pl_en` i `en_pl`. Klucz pozycji kolejki łączy ID fiszki i `reviewDirection` jako `cardId:reviewDirection`. Klient przekazuje kierunek jako `review_direction` w żądaniu oceny. Razem z ID użytkownika i fiszki identyfikuje rekord postępu oraz kierunek zdarzenia historii. `questionDirection` wybiera wyświetlaną stronę pytania z uwzględnieniem języka awersu. Przy zapisanej ocenie 6 jest przeciwne do `reviewDirection`, przy ocenach 1–5 zgodne. Samo odwrócenie pytania nie wpływa na zapis drugiego kierunku. [Reguły powtórek](../server/leitner.js#L84), [strona pytania](../client/src/pages/LessonPage.jsx#L377).

### Oceny, odblokowanie i terminy

Nowy kierunek ma zastępcze `rating=1`, `unlockedRating=1`, `nextReviewAt=null`. Brak terminu daje pełną skalę 1–6. Z terminem i ostatnią oceną 1 dostępne są 1 i 2. Z terminem i ostatnią oceną 2–6 dostępne są oceny od 1 do `min(6, U+1)`, gdzie `U=max(rating, unlockedRating)` z uwzględnieniem wartości zastępczych. Zapis 1 resetuje odblokowanie do 1. Zapis 2–6 zachowuje `max(U, nowa ocena)`, także przy obniżeniu oceny.

| Ocena | Etykieta | Domyślny interwał w minutach |
|---|---|---:|
| 1 | Nie wiem | 0 |
| 2 | Ledwo, przy ponowieniu Umiem | 1 440 |
| 3 | Trudne | 2 880 |
| 4 | Dobrze | 10 080 |
| 5 | Łatwe | 20 160 |
| 6 | Perfekcyjnie | 43 200 |

Serwer odczytuje sześć interwałów przy ocenie. Pierwszy dopuszcza 0–525 600 minut, pozostałe 1–525 600. Wartości są całkowite i mogą być nierosnące. Brak ustawień daje domyślne. Zapis ustawień nie przelicza istniejących terminów. Serwer dodaje minuty do chwili oceny i wyrównuje dodatni wynik w dół do granicy dnia dla wielokrotności dnia, godziny dla wielokrotności godziny, w pozostałych przypadkach minuty. Strefa granic to `Europe/Warsaw`, w tym przy zmianie czasu. Interwał 0 zachowuje dokładną chwilę. Zapis używa ISO UTC. [Wyliczenie terminu](../server/leitner.js#L47), [ustawienia](../shared/study-settings.js#L1), [odczyt ustawień](../server/study-settings.js#L12).

### Kolejka, zapis i błędy

- Sesja tasuje należne kierunki i preferuje fiszkę spoza pięciu ostatnio widzianych różnych ID. Gdy nie ma takiej pozycji, wybiera początek kolejki. Po ocenie usuwa oceniony klucz i odpytuje serwer o te same zestawy. Uzgodnienie zachowuje względną kolejność nadal należnych pozycji i aktywny klucz, jeśli nadal istnieje. Podmienia dane, usuwa nienależne i dopisuje przetasowane nowe. Ten sam kierunek jest wykluczony do końca sesji także po ocenie 1 z interwałem 0. Drugi kierunek pozostaje niezależny.
- `POST /api/decks/:deckId/lesson/:cardId/rate` sprawdza właściciela, powiązanie fiszki z zestawem, kierunek, całkowitą ocenę 1–6 i jej dostępność według aktualnego rekordu. W jednej transakcji aktualizuje `learning_progress` i dopisuje `review_log`. Sukces następuje po commicie. Błąd dopisania historii powinien wycofać oba zapisy. [Router zapisu](../server/routes/decks.js#L302), [adapter transakcji](../server/db.js#L48).
- Przy nieudanym POST klient zachowuje pozycję i odsłonięcie, nie zwiększa licznika i pozwala ponowić. Jeżeli odpowiedź zginęła po commicie, wynik zapisu jest dla klienta niejednoznaczny. Przy udanym POST i nieudanym odczycie kolejki utrzymuje lokalny wynik oceny i ustawia osobny komunikat. Aktualne ograniczenia są opisane poniżej. [Obsługa sesji](../client/src/pages/LessonPage.jsx#L288).
- Podsumowanie liczy ocenione kierunki, rozkład ocen i najwcześniejszy zwrócony termin. Powrót z globalnej lekcji odświeża plan, a z lekcji pojedynczej wraca do zestawu. Odświeżenie strony traci lokalny stan sesji, następny start odczytuje należne kierunki według aktualnego zapisu. [Kolejka](../server/leitner.js#L146), [plan i sesja](../client/src/pages/LessonPage.jsx#L458).

### Zgodność starszych danych

Brak oceny oznacza 1, brak odblokowania używa oceny, a brak terminu oznacza należność od razu. Starszy JSON fiszek nie tworzy postępu. Kopia z postępem bez daty wpisuje termin równy chwili importu, a historii bez dat nie odtwarza. Odczyty SQL i JS mogą różnić się przy starszych zapisach dat, w tym przy równoważnych chwilach zapisanych z offsetem. Niepoprawne wartości mogą przerwać ścieżkę JS, a częściowy rekord ustawień nie jest uzupełniany wartościami domyślnymi. Reguła obsługi takich danych pozostaje otwarta. [Dane kopii](../shared/card-import.js#L176), [zapis importu](../server/data-transfer.js#L56), [porównanie odczytów](audits/learning.md#5-reguły-kolejki).

## Defekty i propozycje do osobnego rozstrzygnięcia

| Temat | Stan udokumentowany i propozycja |
|---|---|
| AUD-09/13/14 | POST może przyjąć kolejną ocenę tego samego kierunku i ocenę przed terminem. Propozycja obejmuje jeden skutek na intencję, atomowe ponowienie i odmowę nowych ocen przed terminem. Wyniki współbieżności pozostają do sprawdzenia. |
| AUD-15 | Podsumowanie może ukryć komunikat błędu odczytu kolejki. Proponowana poprawka utrzymuje informację o błędzie przy zachowaniu wyniku zapisu. |
| AUD-16 | Etykiety używają ustawień z chwili rozpoczęcia, zapis aktualnych ustawień. Propozycja uzgadnia etykiety z aktualnymi ustawieniami serwera. |
| Powrót i wznowienie | Propozycja zachowuje powrót kierunku po ocenie 1 z interwałem 0 przy następnym starcie oraz wznowienie przez nowy odczyt kolejki. |
| Starsze terminy i kalendarz | Zgodność dat i dostępność startu przy pustej kolejce wymagają rozstrzygnięcia przed zmianą zachowania. |

Wyniki opisujące te defekty służą charakterystyce wersji. Oczekiwania po poprawkach wymagają zatwierdzenia. [Rejestr ustaleń](audits/findings.md), [otwarte decyzje](decisions.md#oczekujące-na-decyzję-lub-potwierdzenie).

## Granice redesignu

Zatwierdzony redesign może zmieniać układ, wygląd kart, sterowania, podsumowania i stanów błędów oraz animacje. Odbiór obejmuje oba wejścia do nauki, przejścia i fokus, niezależność kierunków, ocenianie, trwałość postępu oraz obsługę błędu zapisu i błędu odczytu po zapisie. Wydzielenie logiki, zmiana sposobu wznawiania lub reguł kolejki wykraczają poza samą zmianę widoku, jeśli zmieniają zachowanie powyższych przepływów. [Granice komponentów](audits/learning.md#8-kontrakt-regresja-i-granice-redesignu), [macierz LR](testing/LR.md).
