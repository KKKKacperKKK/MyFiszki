# Audyt mechanizmów nauki i zapisu postępu

Źródło: raport z sekcji 5 pakietu MYFISZKI_AUDIT_MATERIALS, stan źródeł z etapu 02. Numery linii dotyczą rewizji analizowanej w raporcie. Ustalenia pochodzą z odczytu statycznego.

Punkt odniesienia do zmian: [kontrakt nauki](../learning-contract.md), [macierz LR](../testing/LR.md) i [rejestr ustaleń](findings.md).

## 1. Najważniejsze ustalenia

- **Klasyczna nauka i lekcja mają różne zasady trwałości.** Klasyczna nauka zaczyna od awersu pierwszej fiszki i przechowuje przebieg w pamięci widoku. Lekcja zapisuje każdą przyjętą ocenę w bazie. Po odświeżeniu obie sesje tracą lokalną kolejkę i pozycję, a kolejna lekcja pobiera aktualny stan zapisanych powtórek. [Klasyczna sesja](../../client/src/pages/StudyPage.jsx#L83) · [Sesja lekcji](../../client/src/pages/LessonPage.jsx#L249) · [Zapis oceny](../../server/routes/decks.js#L315)
- **Jednostką postępu jest fiszka w konkretnym kierunku.** Nowa fiszka daje dwie należne powtórki z pełnym wyborem ocen. Zapis `6` odwraca kierunek pytania przy kolejnej powtórce tego samego kierunku. Zapis `1` resetuje odblokowanie, ale nawet przy zerowym interwale oceniony kierunek jest wykluczony do końca bieżącej sesji. [Kierunki i oceny](../../server/leitner.js#L84) · [Wykluczenie z kolejki](../../server/leitner.js#L173)
- **AUD-09 jest potwierdzony na poziomie kontraktu.** Każde przyjęte żądanie zapisuje postęp i dopisuje historię. API nie rozpoznaje ponowienia tej samej operacji i nie wymaga, aby termin powtórki już nadszedł. Po utracie odpowiedzi ponowienie może więc dodać drugie zdarzenie i ponownie wyznaczyć termin. Częstotliwość i zachowanie współbieżnych zapisów wymagają testów. [Walidacja i zapis](../../server/routes/decks.js#L302)

## 2. Kontrakt klasycznej nauki

| Obszar | Zachowanie w aktualnym kodzie |
|---|---|
| Wejście i kierunek | `/decks/:deckId/study` pobiera zestaw i karty w kolejności `position,id`. Sesja zaczyna od pozycji `0`, bez losowania, z widocznym awersem. Każde przejście na kartę zwraca ją do awersu. W klasycznej nauce nie ma osobnego przełącznika kierunku pytania. Wybór języka służy syntezie mowy, a odsłonięcie pokazuje rewers. [Odczyt kart](../../server/routes/decks.js#L251) · [Inicjalizacja](../../client/src/pages/StudyPage.jsx#L83) |
| Odsłonięcie i fokus | Kliknięcie karty odwraca ją w obie strony. Niewidoczna strona jest `inert`. Jeśli fokus znajdował się wewnątrz karty, po obrocie przechodzi na przycisk nowo widocznej strony. Głośnik zatrzymuje propagację kliknięcia. [FlipCard](../../client/src/components/FlipCard.jsx#L39) · [Przenoszenie fokusu](../../client/src/components/FlipCard.jsx#L104) · [Głośnik](../../client/src/components/SpeakButton.jsx#L74) |
| Nawigacja | „Poprzednia” zatrzymuje się na pierwszej karcie. „Następna” na ostatniej otwiera podsumowanie, nawet jeśli rewers był zasłonięty. Cofnięcie z podsumowania pokazuje ostatnią kartę od awersu. Strzałki działają jak przyciski. Spacja lub Enter odwraca kartę z uwzględnieniem fokusu, formularzy, otwartego dialogu i powtarzania klawisza. [Przejścia](../../client/src/pages/StudyPage.jsx#L105) · [Klawiatura](../../client/src/pages/StudyPage.jsx#L157) |
| Gesty | Dla wskaźnika innego niż mysz ruch w lewo przechodzi dalej, w prawo wstecz. Wymaga co najmniej 56 px w poziomie i składowej poziomej co najmniej 1,5 raza większej od pionowej. Anulowanie gestu czyści punkt startowy. [Próg](../../client/src/pages/StudyPage.jsx#L16) · [Obsługa gestu](../../client/src/pages/StudyPage.jsx#L202) |
| Losowanie i restart | Tasowanie bieżącej listy rozpoczyna sesję od pierwszej karty. Kod dodatkowo ponawia losowanie do 10 razy, jeśli dla więcej niż jednej fiszki wylosowano ten sam porządek. „Przywróć pierwotną kolejność” używa kolejności z API i restartuje sesję. Restart z podsumowania zachowuje bieżący porządek. [Losowanie i restart](../../client/src/pages/StudyPage.jsx#L133) · [Akcje podsumowania](../../client/src/pages/StudyPage.jsx#L257) |
| Synteza i trwałość | Tekst strony odczytuje Web Speech. Język strony jest rozwiązany z ustawienia zestawu i detekcji tekstu. Zmiana języka wykonuje PATCH zestawu z optymistyczną aktualizacją i cofnięciem po błędzie. Tempo mowy trafia do `localStorage`. Pozycja, porządek, odsłonięcie i ukończenie pozostają w React. Klasyczna sesja nie zapisuje `learning_progress` ani `review_log`. [Język i odczyt](../../client/src/pages/StudyPage.jsx#L281) · [PATCH i cofnięcie](../../client/src/pages/StudyPage.jsx#L330) · [Tempo mowy](../../client/src/lib/speech.js#L16) |
| Wyjście, odświeżenie i odczyt | Powrót prowadzi do zestawu. Po opuszczeniu widoku lub odświeżeniu sesja zaczyna od nowa po odczycie danych. Pusty zestaw pokazuje osobny stan z powrotem do zestawu. `404` kieruje do listy, a inny błąd odczytu udostępnia ponowienie. [Powrót](../../client/src/pages/StudyPage.jsx#L30) · [Błędy i pusty zestaw](../../client/src/pages/StudyPage.jsx#L347) |

## 3. Dokładne reguły Leitnera w MyFiszki

Postęp jest zapisany pod kluczem `(user_id, card_id, direction)`. `rating` to ostatnia ocena, z której serwer wyznacza termin. `unlockedRating` to zapamiętany poziom odblokowania. Zwykle można wybrać poziom o jeden wyżej. Do obliczeń kod bierze `U = max(unlockedRating, rating)`, z wartościami zastępczymi dla brakujących pól. **Bieżąca ocena i odblokowanie mogą się różnić.** [Wybór ocen](../../server/leitner.js#L89) · [Klucz i UPSERT](../../server/routes/decks.js#L327)

### Dostępność według aktualnego stanu

| Aktualny stan kierunku | Dostępne oceny |
|---|---|
| Brak rekordu nowej fiszki w danym kierunku | `1–6`. Odczyt reprezentuje ją jako `rating=1`, `unlockedRating=1`, `nextReviewAt=null`. |
| Istniejący rekord bez terminu | `1–6`, niezależnie od dotychczasowego poziomu. |
| `rating=1` i istniejący termin | Tylko `1` i `2`. W UI „Nie wiem” i „Umiem”. Reguła dostępności nie porównuje terminu z zegarem. |
| Termin istnieje, `rating≠1` | `1…min(6,U+1)`. Dla `U=2` daje `1–3`, dla `U=3` daje `1–4`, dla `U=4` daje `1–5`, dla `U=5` lub `6` daje `1–6`. |

Źródła reguł i wartości dla nowego kierunku. [Dostępność](../../server/leitner.js#L84) · [Odczyt kierunku](../../server/leitner.js#L115) · [Etykiety ponowienia](../../client/src/pages/LessonPage.jsx#L72)

### Przejścia po przyjęciu oceny

We wszystkich wierszach `rating` przyjmuje wybraną wartość. `nextReviewAt` jest wyliczane od czasu nowej oceny według przypisanego jej interwału. Tabela pokazuje domyślne interwały i skutki w **ocenianym kierunku**.

| Ocena | Znaczenie w UI | Kiedy jest dozwolona | Domyślny interwał | Nowe odblokowanie i kolejne pytanie |
|---|---|---|---:|---|
| `1` | Nie wiem | Zawsze wśród dostępnych opcji | `0 min` | `unlockedRating=1`. Pytanie zgodne z kierunkiem postępu. Po zapisie termin istnieje, więc następny odczyt daje opcje `1,2`. |
| `2` | Ledwo, przy ponowieniu „Umiem” | Zawsze wśród dostępnych opcji | `1 440 min` · 1 dzień | `max(U,2)`. Pytanie zgodne z kierunkiem postępu. |
| `3` | Trudne | Brak terminu albo zwykła powtórka z `U≥2` | `2 880 min` · 2 dni | `max(U,3)`. Pytanie zgodne z kierunkiem postępu. |
| `4` | Dobrze | Brak terminu albo zwykła powtórka z `U≥3` | `10 080 min` · 7 dni | `max(U,4)`. Pytanie zgodne z kierunkiem postępu. |
| `5` | Łatwe | Brak terminu albo zwykła powtórka z `U≥4` | `20 160 min` · 14 dni | `max(U,5)`. Pytanie zgodne z kierunkiem postępu. |
| `6` | Perfekcyjnie | Brak terminu albo zwykła powtórka z `U≥5` | `43 200 min` · 30 dni | `unlockedRating=6`. Przy następnym odczycie pytanie jest odwrócone. |

„Zwykła powtórka” w tabeli oznacza rekord z terminem i oceną inną niż `1`. Obniżenie, np. z `6` do `3`, zmienia termin i późniejsze pytanie, a zachowuje odblokowanie `6`. Dopiero `1` kasuje wypracowany poziom. Podwyższenie zwiększa odblokowanie do wybranej oceny, gdy przekracza ona wcześniejsze `U`. Dostępne oceny zależą od stanu kierunku. Sam POST nie sprawdza jego należności. [Znaczenia ocen](../../client/src/pages/LessonPage.jsx#L33) · [Domyślne interwały](../../shared/study-settings.js#L1) · [Przejścia](../../server/leitner.js#L89) · [Walidacja POST](../../server/routes/decks.js#L340)

**Zegar i interwały.** Serwer dodaje `interwał × 60 000 ms` do czasu oceny, a następnie zaokrągla wynik w dół. `0` zachowuje dokładny czas oceny. Dodatnia wielokrotność dnia lub roku trafia na początek wynikowego dnia w `Europe/Warsaw`, wielokrotność godziny na początek lokalnej godziny, a pozostałe wartości na początek minuty. Zapis jest w ISO UTC. Jednostka wynika z liczby minut, więc np. wpisane `24 godz.` i `1 dzień` dają tę samą regułę granicy. Dzień oznacza `1440` minut, rok `525600`, a dodanie czasu następuje przed wyrównaniem do lokalnej granicy. Ma to znaczenie przy zmianie czasu. [Wyliczenie terminu](../../server/leitner.js#L47) · [Jednostki](../../shared/study-settings.js#L5) · [Granice czasu lokalnego](../../shared/calendar-time.js#L53)

**Indywidualne i starsze dane.** `study_settings` przechowuje sześć całkowitych liczb minut. Dla oceny `1` dozwolone jest `0–525600`, dla pozostałych `1–525600`. Walidator nie wymaga rosnących interwałów. Brak rekordu ustawień daje domyślne wartości, a istniejący rekord jest konwertowany pole po polu na liczby. Nie ma scalania częściowego rekordu z wartościami domyślnymi. Brak oceny w odczycie kierunku daje `1`, brak odblokowania używa oceny, a brak terminu oznacza należność od razu. Niepoprawne daty i wartości poza zakresem mogą przerwać ścieżkę JS. Starszy JSON fiszek nie tworzy postępu. Kopia zawierająca postęp bez daty wpisuje termin równy czasowi importu. [Walidator interwałów](../../shared/study-settings.js#L72) · [Odczyt ustawień](../../server/study-settings.js#L12) · [Dane kopii](../../shared/card-import.js#L176) · [Termin po imporcie](../../server/data-transfer.js#L56)

## 4. Kierunki nauki

- **`reviewDirection`** identyfikuje postęp i pozycję w kolejce. `pl_en` oznacza powtórkę polski → angielski, `en_pl` odwrotną. Klucz kolejki to `cardId:reviewDirection`.
- **`questionDirection`** wskazuje kierunek wyświetlanego pytania. Przy zapisanych ocenach `1–5` pokrywa się z `reviewDirection`. Przy zapisanej `6` jest przeciwny. `LessonSession` wybiera stronę fiszki na podstawie tego pola oraz tego, czy język awersu, ustawiony lub wykryty, to polski. Przy braku rozpoznania przyjmuje polski awers. Reguła działa na dwóch stałych kierunkach również w zestawach z innymi etykietami języka.
- **`review_direction`** to pole w JSON wysyłanym przez POST. Klient przekazuje w nim `reviewDirection`. Serwer używa tej wartości zarówno przy UPSERT postępu, jak i przy wpisie do historii. [Oba kierunki i klucz](../../server/leitner.js#L108) · [Wybór strony fiszki](../../client/src/pages/LessonPage.jsx#L377) · [Payload oceny](../../client/src/pages/LessonPage.jsx#L296)

**Przykład.** Nowa karta daje kierunki `pl_en` i `en_pl`, oba bez terminu i z pełną skalą. Po ocenie `6` dla `pl_en` drugi kierunek jest nadal nowy. Gdy `pl_en` znów stanie się należny, pytanie będzie w `en_pl`, lecz ocena nadal trafi do `pl_en`. Jeżeli oba kierunki są wtedy należne, mogą pokazać tę samą stronę pytania, zachowując odrębne klucze i odrębny zapis. Ocena `3` dla powtórki `pl_en` przywróci zgodny kierunek pytania w jej następnym odczycie i zachowa odblokowanie `6`. [Wyznaczanie powtórek](../../server/leitner.js#L102) · [Zapis jednego kierunku](../../server/routes/decks.js#L354)

## 5. Reguły kolejki

### Dwa odczyty powtórek

| Cecha | `GET /api/decks/calendar/reviews` | `GET /api/decks/:deckId/lesson` |
|---|---|---|
| Użycie i wybór | Aktywne wejście React przy starcie i po ocenie. Przyjmuje listę unikalnych `deckIds` lub wszystkie własne zestawy. Niedostępne poprawne ID wypadają z wyniku. | Zarejestrowany endpoint jednego zestawu, obecny w testach. Aktualny React go nie wywołuje. Niedostępny zestaw daje `404`. |
| Należność | SQL tworzy dwa kierunki przez `CROSS JOIN`, dołącza postęp i wybiera `NULL` lub `next_review_at <= teraz`. | Pobiera karty z postępem, grupuje je i w JS dopełnia oba kierunki. `isDue` parsuje datę i sprawdza brak terminu lub `<= teraz`. |
| Kolejność odpowiedzi | Nazwa zestawu, pozycja karty, ID karty, nazwa kierunku. Dla pary kierunków `en_pl` jest przed `pl_en`. | Pozycja i ID karty, następnie kolejność stałej `REVIEW_DIRECTIONS`, czyli `pl_en` przed `en_pl`. |
| Zgodność i dane odstające | Dla poprawnych, porównywalnych zapisów ISO UTC i tego samego zegara zwraca ten sam zbiór należnych kierunków danego zestawu. SQL porównuje zapis terminu bez parsowania w JS. | Porównuje rzeczywiste wartości dat. Odrzuca błędną datę i zduplikowany kierunek podczas grupowania. Starsze lub niespójne dane mogą dać inną selekcję lub błąd. |

Źródła porównania. [Odczyt SQL](../../server/routes/decks.js#L140) · [Odczyt pojedynczej lekcji](../../server/routes/decks.js#L257) · [Porównanie dat w JS](../../server/leitner.js#L77)

### Od kalendarza do zakończenia sesji

1. **Start.** Kalendarz udostępnia przyciski lekcji dla wybranego dnia „dzisiaj”. W widoku globalnym pozwala także rozpocząć wszystkie pokazane zestawy, gdy jest ich więcej niż jeden. `LessonPage` deduplikuje ID, po czym równolegle pobiera kolejkę i interwały. Lista zestawów pochodzi z kalendarza, a faktyczna należność z odczytu API w chwili startu. Może więc wyjść pusta kolejka, np. gdy widoczne dziś terminy jeszcze nie nadeszły. [Akcje kalendarza](../../client/src/components/StudyCalendar.jsx#L212) · [Start i pusty wynik](../../client/src/pages/LessonPage.jsx#L496)
2. **Kolejność lokalna.** Sesja tasuje kopię rekordów algorytmem Fishera–Yatesa. Następna powtórka preferuje kartę spoza pięciu ostatnio zapamiętanych różnych ID, niezależnie od kierunku, a gdy wszystkie są świeżo widziane, wybiera początek kolejki. Pamięć aktualizuje się przy pierwszym pokazaniu danego klucza `karta:kierunek`. Drugi kierunek tej samej karty pozostaje osobnym elementem. [Inicjalizacja i ostatnio widziane](../../client/src/pages/LessonPage.jsx#L258) · [Tasowanie i wybór](../../server/leitner.js#L146)
3. **Po ocenie.** Po przyjęciu odpowiedzi klient lokalnie usuwa oceniony klucz, wybiera następną pozycję i odpytuje serwer o te same zestawy. Uzgodnienie zachowuje względną kolejność nadal należnych kluczy, podmienia ich dane na świeże, usuwa przeterminowane w sensie kolejki pozycje, które przestały być należne, i dopisuje przetasowane nowe. Jeżeli aktywny klucz nadal istnieje, pozostaje aktywny. Klucze już ocenione są pomijane przez resztę sesji, również po ocenie `1` z interwałem `0`. Przyszłe powtórki mogą wejść do sesji przy kolejnym uzgodnieniu, gdy nadejdzie ich termin. Sama kolejka nie ma cyklicznego odpytywania. [Aktualizacja po ocenie](../../client/src/pages/LessonPage.jsx#L300) · [Uzgodnienie](../../server/leitner.js#L160)
4. **Zakończenie i wznowienie.** Brak pozycji aktywnej otwiera podsumowanie liczby ocenionych kierunków, rozkładu ocen i najwcześniejszego terminu spośród odpowiedzi na oceny w tej sesji. W globalnym widoku powrót czyści sesję i odświeża kalendarz, w widoku pojedynczego zestawu prowadzi do zestawu. Odświeżenie URL wraca do planu lekcji i traci stan odpowiedzi, liczniki oraz pamięć kolejki. W następnym starcie oceniony wcześniej kierunek może wrócić, jeśli jest należny. [Podsumowanie](../../client/src/pages/LessonPage.jsx#L339) · [Powrót i inicjalizacja planu](../../client/src/pages/LessonPage.jsx#L458)

## 6. Diagram sekwencji zapisu oceny

```mermaid
sequenceDiagram
    actor U as Użytkownik
    participant L as LessonSession
    participant A as Express i requireAuth
    participant D as Turso / libSQL

    U->>L: Odsłoń odpowiedź i wybierz ocenę
    L->>L: Sprawdź aktywną pozycję, odsłonięcie i saving
    L->>A: POST rate z rating i review_direction
    A->>A: Zweryfikuj sesję, zestaw, ID, ocenę i kierunek
    A->>D: Rozpocznij transakcję zapisu
    A->>D: Potwierdź własność fiszki i odczytaj postęp kierunku
    A->>A: Sprawdź dostępność oceny
    A->>D: Odczytaj aktualne interwały użytkownika
    A->>A: Wylicz unlockedRating i nextReviewAt
    A->>D: UPSERT learning_progress i INSERT review_log
    alt Zapis przyjęty
        A->>D: COMMIT
        A-->>L: 200 z nowym stanem kierunku
        L->>L: Zwiększ liczniki, usuń oceniony klucz
        L->>A: GET calendar/reviews dla zestawów sesji
        alt Odczyt udany
            A-->>L: Należne powtórki
            L->>L: Uzgodnij kolejkę
        else Odczyt nieudany
            L->>L: Zachowaj lokalnie przyjętą ocenę i ustaw komunikat
        end
    else Błąd w transakcji
        A->>D: ROLLBACK
        A-->>L: Odpowiedź błędu
        L->>L: Zachowaj pozycję i odsłoniętą odpowiedź
    end
```

Router sprawdza właściciela zestawu przed transakcją, a w transakcji ponownie wiąże fiszkę z zestawem i właścicielem. Waliduje całkowitą ocenę `1–6`, jeden z dwóch kierunków oraz dostępność oceny według aktualnego rekordu. `db.transaction` wykonuje commit albo próbuje rollback. Atomowość postępu i historii wynika ze wspólnej transakcji bazodanowej. Odpowiedź HTTP następuje po jej zamknięciu. [Walidacja i transakcja](../../server/routes/decks.js#L302) · [Adapter transakcji](../../server/db.js#L48)

## 7. Problemy i ryzyka

| Ustalenie | Co wynika z kodu i co wymaga testu |
|---|---|
| **AUD-09 · brak idempotencji** | **Potwierdzone:** żądanie nie ma klucza operacji ani wersji postępu. Każde przyjęcie wykonuje UPSERT i osobny INSERT historii. Przykład statyczny: nowy `pl_en` dostaje `2`, commit się udaje, odpowiedź ginie. UI nie uznaje oceny za zapisaną. Ponowne `2` mieści się w dostępnej skali `1–3`, a przyszły termin nie blokuje POST. Drugi zapis dokłada wpis historii i ponownie liczy termin. Termin może pozostać taki sam po wyrównaniu do tej samej granicy. **Do testu:** utrata odpowiedzi po commit i różnica między tym przypadkiem a faktycznym rollbackiem. [Klient po błędzie](../../client/src/pages/LessonPage.jsx#L288) · [Ponowna walidacja i zapis](../../server/routes/decks.js#L327) |
| **Blokada UI i równoległe sesje** | **Potwierdzone:** handler sprawdza `saving`, a przyciski są wyłączane po aktualizacji stanu. Blokada dotyczy jednej instancji komponentu. Serwer odczytuje aktualny stan przy każdej transakcji, więc druga sesja może otrzymać `422`, jeżeli jej opcja przestała być dozwolona. Gdy opcja nadal jest dozwolona, ścieżka może przyjąć oba żądania. **Do testu:** szybkie podwójne wywołanie przed renderem, dwie karty przeglądarki, kolejność commitów, blokady i ewentualne błędy transakcji libSQL. [Blokada handlera](../../client/src/pages/LessonPage.jsx#L288) · [Wyłączenie przycisków](../../client/src/pages/LessonPage.jsx#L415) |
| **Nieudany odczyt po udanej ocenie** | **Potwierdzone:** licznik i usunięcie pozycji pozostają, a kod ustawia komunikat o nieudanym odświeżeniu. Gdy była to ostatnia pozycja, widok podsumowania nie renderuje `rateError`, więc informacja o błędzie może być niewidoczna. W czasie oczekiwania na ostatni GET podsumowanie może także pojawić się przed końcem uzgadniania. [Obsługa błędu i podsumowanie](../../client/src/pages/LessonPage.jsx#L314) · [Renderowanie komunikatu](../../client/src/pages/LessonPage.jsx#L452) |
| **Zmiana interwałów w sesji** | **Potwierdzone:** etykiety ocen korzystają z interwałów pobranych przy starcie, a serwer używa ustawień odczytanych w transakcji oceny. Zmiana ustawień z drugiej karty może rozdzielić zapowiadaną i zapisaną datę. Tekst pomocy dla `1` mówi „od razu” także wtedy, gdy własny interwał jest dodatni. Zapis ustawień nie przelicza terminów już zapisanych. [Etykiety i opis](../../client/src/pages/LessonPage.jsx#L33) · [Odczyt przy starcie](../../client/src/pages/LessonPage.jsx#L496) · [Odczyt w transakcji](../../server/routes/decks.js#L351) |
| **Należność zapisu i komunikat o powrocie** | **Potwierdzone:** należność ogranicza odczyt kolejki, a POST sprawdza dostępność oceny. Przy interwale `0` termin oznacza należność od razu, lecz lokalna sesja wyklucza już oceniony kierunek. Należy uzgodnić oczekiwany moment powrotu karty i zakres, w którym API ma przyjmować oceny spoza aktualnej kolejki. [Należność w odczycie](../../server/routes/decks.js#L167) · [Wykluczenie z sesji](../../server/leitner.js#L173) |
| **Niepełne dane i dwie implementacje odczytu** | **Potwierdzone:** SQL i JS mają różne sposoby porównywania dat oraz odmienną kolejność kierunków. **Do testu:** zgodność zbioru wyników dla syntetycznych starszych danych, w tym braków i poprawnych dat z innym zapisem strefy. [Odczyt SQL](../../server/routes/decks.js#L167) · [Odczyt JS](../../server/leitner.js#L115) |

## 8. Kontrakt, regresja i granice redesignu

Zachowania, wymagania i propozycje opisuje [kontrakt nauki](../learning-contract.md). Pełne scenariusze zawiera [macierz LR](../testing/LR.md), a stan rozstrzygnięć [rejestr decyzji](../decisions.md).

| Komponent | Prezentacja | Zachowanie do zabezpieczenia przed reorganizacją |
|---|---|---|
| `StudyPage` | Powłoka, wskaźniki ładowania, wygląd stanów pustych i błędów | Odczyt zestawu, rozróżnienie `404` i błędów odczytu, ponowienie, optymistyczna zmiana języka i cofnięcie. Ewentualne wydzielenie przepływu danych wymaga LR-004. [StudyPage](../../client/src/pages/StudyPage.jsx#L330) |
| `StudySession` | Układ karty, licznika, sterowania i podsumowania, styl animacji | Porządek, losowanie, restart, pozycja, odsłonięcie, wejścia dotykowe i klawiatura, fokus oraz synteza. Stan sesji i reguły przejść są kandydatem do wydzielenia po testach LR-001–003. [StudySession](../../client/src/pages/StudyPage.jsx#L83) |
| `LessonPage` | Powłoka planu i wygląd kalendarza | Wybór daty i zestawów, parametry odczytu, dwa równoległe żądania przy starcie, pusta kolejka, powrót i ponowny odczyt. LR-005, LR-021 i LR-022 zabezpieczają przejścia między planem a sesją. [LessonPage](../../client/src/pages/LessonPage.jsx#L458) |
| `LessonSession` | Układ pytania, odpowiedzi, przycisków i podsumowania | Wybór strony, dozwolone oceny, kolejka i jej uzgadnianie, zapis z blokadą, wynik niejednoznaczny i rozróżnienie błędów. To główny kandydat do wydzielenia logiki przed zmianą widoku. Najpierw zabezpieczyć LR-006–018. [LessonSession](../../client/src/pages/LessonPage.jsx#L249) |
