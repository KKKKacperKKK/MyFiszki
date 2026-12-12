# MyFiszki 2.0 — produkt

MyFiszki to prywatna aplikacja rodzinna do nauki z fiszek. Główny przypadek użycia to nauka języków obcych. Użytkownik zarządza własnymi zestawami, wraca do fiszek i kontynuuje naukę na podstawie swojego postępu. Prywatność danych poszczególnych członków rodziny jest częścią podstawowego działania aplikacji.

## Zatwierdzone wymagania 2.0

### Nauka i ciągłość użycia

- Przeprojektuj cały frontend, zachowując istniejące tryby nauki, zapis postępu oraz możliwość pracy z dotychczasowymi zestawami. Aktualne zachowanie ustalaj na podstawie kodu i testów.
- Użytkownik powinien móc szybko otworzyć zestaw, rozpocząć lub kontynuować naukę i przejść przez sesję. Działania potrzebne do nauki pozostają dostępne przy ograniczonych efektach i ruchu.
- Większy refaktoring, zmiany algorytmu nauki oraz migracje wymagają osobnej akceptacji. Wykryte potrzeby opisz z ich wpływem na użytkownika i zapisane dane.

### Urządzenia, projekt i grywalizacja

- Projektuj przede wszystkim na tablet i laptop. Interfejs ma dopasowywać się do dostępnego miejsca i obsługiwać dotyk, klawiaturę oraz wskaźnik odpowiednio do urządzenia.
- Projektuj w Figma przed implementacją. Własna identyfikacja łączy Premium Education, Playful Design i Soft 3D. Szczegóły kierunku i status decyzji prowadź w [DESIGN.md](DESIGN.md).
- Uwzględnij animowaną maskotkę zwierzęcą, awatary i grywalizację. Maskotka i nagrody mogą wspierać orientację, informację zwrotną lub motywację. Rozpoczęcie, przebieg i zakończenie sesji nauki pozostają możliwe bez angażowania się w te elementy.
- Oceń każdy element grywalizacji według tego, czy pomaga podjąć lub kontynuować naukę. Umieszczaj go tam, gdzie użytkownik może zwrócić na niego uwagę bez przerywania pracy z fiszką.

### Utrzymanie

- Budżet utrzymania wynosi **0 zł miesięcznie**. Rozwój planuj w ramach darmowych limitów Turso i Netlify. Zmiany zwiększające wykorzystanie infrastruktury oceń na podstawie bieżącego zużycia i aktualnych warunków planu.
- Rozwijaj rozwiązanie w istniejącym stosie React 19, Vite, Tailwind CSS 4, Express 5, Turso/libSQL, Netlify Identity, Netlify Blobs i Netlify. Poprawiaj wydajność i bezpieczeństwo w zakresie uzgodnionych prac.

## Przyszłe kierunki rozwoju

Szczegóły rozwoju maskotki, personalizacji awatarów i mechanik nagród można doprecyzować po sprawdzeniu podstawowej wersji. Kandydatów oceniaj przez obserwację tego, jak wpływają na rozpoczęcie i ukończenie nauki, oraz przez koszt utrzymania. Szersze zmiany w logice nauki lub infrastrukturze mogą wejść do planu po osobnej akceptacji.

## Kryteria odbioru

Sprawdź na tablecie i laptopie, czy można otworzyć zestaw, przejść przez istniejący tryb nauki i wrócić do zapisanego postępu. Zweryfikuj dostępność ścieżki przy ograniczonych efektach, czytelność stanu nauki oraz zgodność ekranów z zatwierdzonymi projektami Figma. Przy zmianach wpływających na usługi zewnętrzne sprawdź ich zgodność z budżetem utrzymania.
