# Audyt UI i wydajności · MyFiszki 2.0

Stan na 12 grudnia 2026 r. Przegląd statyczny frontendu, obliczenia kontrastu dla tokenów i pomiar plików z wcześniejszego buildu.

## Layout, nawigacja i komponenty

| Obszar | Stan zastany |
|---|---|
| Nawigacja | Po zalogowaniu wspólny layout obejmuje zestawy, statystyki, ustawienia nauki i konto. Stały nagłówek zawiera powrót do listy, motyw i menu konta. Kalendarz, klasyczna nauka i lekcja mają osobne układy. Router przywraca cel po logowaniu i montuje widoki od nowa po zmianie konta. [Trasy](../../client/src/App.jsx#L16) · [Layout](../../client/src/components/Layout.jsx#L49). |
| Elementy współdzielone | `ui.jsx` zawiera przyciski, linki, pola i stany. `Dialog`, `Menu` i `Toast` obsługują interakcje oraz komunikaty. `CardImage`, `FlipCard`, `SpeakButton` i `StudyCalendar` są punktami odniesienia dla komponentów nauki. [Elementy UI](../../client/src/components/ui.jsx) · [Dialog](../../client/src/components/Dialog.jsx) · [Fiszka](../../client/src/components/FlipCard.jsx). |
| Logika i prezentacja | Reguły terminów, ocen i agregacji są w logice serwera i modułach współdzielonych. Strony sesji łączą w jednym miejscu stan kolejki, wywołania API, obsługę wejścia i renderowanie. W lekcji klient wylicza etykiety interwału, a zapis używa ustawień odczytanych na serwerze. W redesignie zachować wejścia i wyniki tych operacji oraz odrębność trybów. [Lekcja](../../client/src/pages/LessonPage.jsx#L246) · [Klasyczna nauka](../../client/src/pages/StudyPage.jsx#L82) · [Algorytm](../../server/leitner.js) · [AUD-12/16](findings.md). |

## Responsywność i dostępność

| Kontekst | Dowód statyczny i zakres sprawdzenia w przeglądarce |
|---|---|
| Telefon | Lista zestawów startuje od jednej kolumny. Oceny są w dwóch kolumnach, kalendarz ma zawsze siedem. Na małej szerokości szczegóły dni przenoszą się do panelu pod siatką. Sprawdzić najwęższy widok, długie treści, powiększenie, klawiaturę ekranową i widoczność akcji. [Zestawy](../../client/src/pages/DecksPage.jsx#L174) · [Kalendarz](../../client/src/components/StudyCalendar.jsx#L133) · [Oceny](../../client/src/pages/LessonPage.jsx#L415). |
| Tablet | Siatka zestawów przechodzi w dwie, następnie trzy kolumny. Zapytanie kontenerowe przenosi obraz obok tekstu w niskiej, szerokiej fiszce. Klasyczna nauka używa `100dvh` i obszaru bezpiecznego u dołu. Sprawdzić obie orientacje, ryzyko przycięcia przez `overflow-hidden` i pola dotykowe w gęstych widokach. [Zapytanie kontenerowe](../../client/src/index.css#L287) · [Klasyczna nauka](../../client/src/pages/StudyPage.jsx#L32). |
| Laptop | Główny layout ogranicza szerokość i ma odsyłacz do treści. Klasyczna nauka obsługuje klawisze i widoczne przyciski oraz gest zmiany karty. Natywny dialog i menu obsługują fokus oraz Escape. Sprawdzić rzeczywistą kolejność i przywracanie fokusu, jego widoczność pod stałym nagłówkiem oraz komunikaty czytnika ekranu. [Layout](../../client/src/components/Layout.jsx#L52) · [Skróty i gest](../../client/src/pages/StudyPage.jsx#L157) · [Menu](../../client/src/components/Menu.jsx#L52) · [Dialog](../../client/src/components/Dialog.jsx#L20). |

- `client/src/components/CardImage.jsx:34` — `img` ma tekst alternatywny, asynchroniczne dekodowanie i opcjonalne lazy loading, lecz nie podaje wymiarów wewnętrznych. Część układów rezerwuje miejsce przez otoczenie. Stabilność po podstawieniu obrazu wymaga pomiaru.
- `client/src/components/ui.jsx:68` — typowe przyciski ikon mają etykiety i klasy rozmiaru 40–44 px przy domyślnej skali Tailwind. Sprawdzić odstępy między sąsiednimi akcjami, zwłaszcza w wierszach fiszek.
- `client/src/index.css:331` — jest wariant ograniczonego ruchu. Zachować czytelny awers i rewers, zmianę stanu i informację zwrotną także przy wyłączonej animacji. Komunikaty zachowują role `status` albo `alert`. [Toast](../../client/src/components/Toast.jsx#L42).

### Istniejące tokeny

Tailwind mapuje zmienne semantyczne dwóch motywów na powierzchnie, tekst, obramowania, akcent, stany powodzenia i błędu oraz strony fiszki. Osobne tokeny obejmują cień karty i okna. Fonty to Figtree Variable i Fraunces Variable. Promienie, odstępy i rozmiary są częściowo współdzielone przez prymitywy, częściowo zapisane w klasach ekranów. [Tokeny](../../client/src/index.css#L7) · [Przyciski](../../client/src/components/ui.jsx#L21).

Kontrast obliczony z nieprzezroczystych wartości sRGB, podany jako jasny / ciemny. Tekst podstawowy na tle 16,06 / 16,57, tekst pomocniczy 5,82 / 7,29, tekst na akcentowym przycisku 5,18 / 7,77. Jasne obramowanie na powierzchni ma 1,33 / 1,25, mocne 4,03 / 3,26. Jeżeli obramowanie jest jedynym wyróżnikiem kontrolki lub stanu, użyć odpowiednio mocnego sygnału w projekcie. Wynik dotyczy wskazanych par, bez mieszania warstw, przezroczystości i pozostałych stanów. [Wartości kolorów](../../client/src/index.css#L54).

## Punkt odniesienia wydajności

Pliki wskazane przez śledzony `dist/index.html` i zapisane w commicie `1be7e61f` z 5 grudnia 2026 r. W badanym zakresie `client/`, `shared/`, konfiguracja Vite, manifest i lockfile odpowiadają tej rewizji. Bieżący pomiar dotyczy zapisanych artefaktów. Wersja runtime i parametry historycznego buildu pozostają niepotwierdzone. Kolumna gzip to lokalna kompresja samych plików przez Node z poziomem 9, bez pomiaru HTTP.

| Plik | Rozmiar w bajtach | Gzip w bajtach |
|---|---:|---:|
| `index-BygB4nMR.js` | 439 468 | 136 460 |
| `index-CStNBefY.css` | 51 353 | 10 324 |
| **JS + CSS** | **490 821** | **146 784** |

Pięć plików WOFF2 zajmuje łącznie 176 828 bajtów. Rzeczywiste pobrania fontów zależą od zakresów znaków i użytych krojów. Główne zależności z lockfile to React i React DOM 19.3.1, React Router 7.18.5, Lucide 1.72.0, Netlify Identity 2.0.1 oraz dwa kroje Fontsource 5.3.0. Toolchain obejmuje Vite 8.3.8, Tailwind 4.3.5 i plugin React 6.3.0. [Lockfile](../../package-lock.json) · [Wejście SPA](../../client/src/main.jsx) · [Konfiguracja Vite](../../vite.config.js).

| Potencjalny koszt | Dowód i priorytet pomiaru |
|---|---|
| Start SPA | Wszystkie strony są importowane statycznie, a historyczny HTML wskazuje jeden pakiet wejściowy JS. Zmierzyć parsowanie i wykonanie przed decyzją o dzieleniu po trasach. [Importy](../../client/src/App.jsx#L1). |
| Duże zestawy i grafika | Filtrowanie przebiega po kartach przy zmianie zapytania. Lista renderuje wszystkie dopasowania. Ładowanie miniaturek poza widokiem jest odroczone, a przygotowanie uploadu może skalować obraz na canvas. Zmierzyć wpisywanie w wyszukiwarkę, przewijanie, dekodowanie i pamięć na tablecie. [Lista](../../client/src/pages/DeckPage.jsx#L125) · [Obrazy](../../client/src/lib/images.js#L58). |
| Ocena, kalendarz i statystyki | Zapis oceny powoduje odczyt kolejki, a widok zbiorczy wykrywa język po przefiltrowaniu kart dla poszczególnych zestawów. Statystyki agregują pełną historię po stronie serwera. Opóźnienia zależą od ilości danych i kosztu żądań. Zmierzyć ocenę do następnej fiszki i odczyt statystyk na większej syntetycznej historii. [Lekcja](../../client/src/pages/LessonPage.jsx#L250) · [Statystyki API](../../server/routes/statistics.js#L8) · [AUD-07/08](findings.md). |
| Koszt efektów | Obrót 3D, cienie i rozmycie nagłówka mogą zwiększyć koszt kompozycji, szczególnie na tablecie. Porównać wariant podstawowy i ograniczony ruch z długą kartą i obrazem. [Style fiszki](../../client/src/index.css#L221) · [Nagłówek](../../client/src/components/Layout.jsx#L60). |

Zweryfikowany obraz regresyjny instaluje zależności z `--omit=dev` i zawiera tylko źródła z listy dla testów. Vite i jego pluginy nie są dostępne w tym obrazie. W pakiecie D użyto historycznego `dist`; świeży build, waterfall, LCP, INP, CLS, płynność animacji i przeglądarkowy audyt urządzeń pozostają odroczone. [Dockerfile](../../tests/isolation/Dockerfile) · [Lista wejść](../../tests/isolation/run.ps1).
