# MyFiszki 2.0

## Zasady projektu

- MyFiszki to prywatna, rodzinna aplikacja do nauki z fiszek, przede wszystkim języków obcych. Chroń ciągłość nauki i zapis postępu. Grywalizacja ma wspierać naukę. Gdy cele się ścierają, pierwszeństwo ma ścieżka nauki.
- Projektuj najpierw w Figma. Zatwierdzony projekt rozstrzyga decyzje wizualne. Tablet i laptop to główne urządzenia projektowe. Utrzymuj dostęp do podstawowych funkcji przy ograniczonym ruchu i efektach.
- Zachowuj istniejące mechanizmy nauki, kontrakty API i zgodność z zapisanymi danymi. Większy refaktoring, zmiana algorytmu nauki lub migracja wymagają osobnej akceptacji. Zgoda na redesign obejmuje zakres zatwierdzonego projektu.
- Utrzymuj koszt infrastruktury na poziomie 0 zł miesięcznie. Chroń prywatność danych rodziny, oddzielaj testy od produkcji i trzymaj dostęp do Turso po stronie serwera. Dostęp do produkcji, publikacja oraz zmiany zewnętrzne wymagają odpowiedniej autoryzacji.
- Przed istotną zmianą przedstaw plan do akceptacji. Po akceptacji realizuj plan autonomicznie w uzgodnionym zakresie. Operacje wykraczające poza plan wymagają odrębnej zgody. Migracje, wdrożenia produkcyjne, commit i push wymagają wyraźnej zgody.

## Kontekst i weryfikacja

- Czytaj tylko potrzebne pliki i zakresy. Wracaj do odczytu, gdy pojawiły się nowe dane albo trzeba rozstrzygnąć konkretną wątpliwość. Otwieraj pojedyncze trafne referencje i ograniczaj nadmiarowe wyniki narzędzi.
- Dobieraj weryfikację do zakresu. Uwzględnij istotne błędy, kontrole bezpieczeństwa i wymagane testy. Raportuj zwięźle wynik, ograniczenia i to, czego nie udało się potwierdzić. Oszczędności tokenów deklaruj wyłącznie na podstawie pomiaru.
- Przed zmianami mechanizmów nauki, statystyk, bezpieczeństwa lub danych korzystaj selektywnie z odpowiednich kontraktów i macierzy testowych w [docs/](docs/).

## Routing skilli

Wybieraj jeden skill prowadzący dla danego celu. Przy zmianie etapu sięgnij po właściwy skill, jeśli wnosi potrzebną specjalizację. Domyślnie pomijaj design-taste-frontend, ui-ux-pro-max i pośrednika design.

- **Impeccable Operate** — kierunek wizualny i krytyka projektu w granicach zatwierdzonych decyzji.
- **Figma** — design system, prototypowanie i implementacja zatwierdzonych ekranów. Wybierz skill Figma właściwy dla działania.
- **frontend-testing-debugging** — testowanie rzeczywistego interfejsu. **react-best-practices** — konkretny problem wydajności React.
- **ImageGen** — generowanie potrzebnych assetów. **Codex Security** — zadania bezpieczeństwa. **Context7** — aktualna dokumentacja techniczna.
- [Learning regression](.agents/skills/myfiszki-learning-regression/SKILL.md) — ryzyko regresji ścieżki nauki lub zapisu postępu.
- [Data boundaries](.agents/skills/myfiszki-data-boundaries/SKILL.md) — zmiana granic dostępu do danych lub izolacji środowisk.
- [Interactive assets](.agents/skills/myfiszki-interactive-assets/SKILL.md) — maskotka, awatary i animowane nagrody.
- [Context efficiency](.agents/skills/myfiszki-context-efficiency/SKILL.md) — rozszerzona procedura wyłącznie po jawnym wywołaniu `$myfiszki-context-efficiency`.

## Dokumentacja

- [Produkt i zakres 2.0](docs/PRODUCT.md)
- [Kierunek projektowy i status decyzji](docs/DESIGN.md)
- [README](README.md) — orientacja w repozytorium i dostępne testy. Zachowanie aplikacji weryfikuj w aktualnym kodzie i testach.
