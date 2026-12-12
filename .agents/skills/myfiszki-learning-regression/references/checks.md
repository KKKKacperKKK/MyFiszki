# Kontrole ścieżek nauki

## Ustal punkt odniesienia

Zacznij od właściwego ekranu w `client/src/pages/`, powiązanego kontraktu API i testów. `tests/leitner.test.js`, `tests/study-api.test.js` i testy ustawień nauki dokumentują aktualne zachowanie w swoich zakresach. Przy rozbieżnościach z opisem w README ustal kontrakt na podstawie wykorzystywanej implementacji i testów. Jeżeli one również się rozchodzą, odnotuj rozbieżność przed zmianą zachowania.

## Wybierz scenariusze

- **Przebieg sesji** — rozpoczęcie nauki z zestawu, przejście między kartami, odsłonięcie odpowiedzi i zakończenie sesji. Sprawdź wejścia, których dotyka zmiana, w tym dotyk, klawiaturę i przyciski na ekranie. Gdy zmiana dotyczy prezentacji, uwzględnij długi tekst i ograniczony ruch.
- **Powtórki** — ustal, jak aktualna wersja wybiera karty, rozróżnia kierunek pytania od kierunku zapisywanej powtórki i aktualizuje kolejkę po ocenie. Dobierz przypadki graniczne z istniejących testów, jeśli zmiana dotyka terminów lub wyboru kolejnej karty.
- **Postęp** — sprawdź zapis oceny i ponowny odczyt tego samego postępu. Gdy zmiana dotyka zapisu lub odświeżania danych, zweryfikuj zachowanie po błędzie, ponowieniu lub ponownym wejściu. Uwzględnij wcześniej zapisane rekordy i przypisanie do właściwego użytkownika.
- **Dane pochodne** — sprawdź kalendarz i statystyki, gdy zmiana wpływa na zdarzenia nauki, daty lub sposób agregacji.

## Zweryfikuj zmianę

Dobierz istniejące testy logiki i API do zmienionej ścieżki. Dla zmiany interfejsu uzupełnij je przejściem przez rzeczywisty ekran na tablecie i laptopie w odizolowanym środowisku testowym. Wskaż, które scenariusze potwierdzono oraz jakie zachowanie pozostało nierozstrzygnięte. Jeśli oczekiwany wynik wymaga zmiany reguł nauki, przedstaw jej wpływ i poczekaj na osobną akceptację.
