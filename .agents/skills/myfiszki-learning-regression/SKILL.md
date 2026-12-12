---
name: myfiszki-learning-regression
description: Sprawdź regresje MyFiszki, gdy zmiana dotyczy przebiegu sesji nauki, kolejki lub oceniania powtórek, zapisu postępu albo powiązanych statystyk. Samo odświeżenie wyglądu poza ścieżką nauki jest poza zakresem.
---

# Regresje nauki

Ustal bieżące zachowanie w kodzie i testach ścieżki objętej zmianą. Z [listy kontroli](references/checks.md) wybierz te, których wynik może się zmienić. Zacznij od wejścia używanego przez użytkownika i śledź zapis postępu tylko wtedy, gdy zmiana może na niego wpłynąć.

Zachowaj dotychczasowe zachowanie dla istniejących danych. Wykrytą potrzebę zmiany algorytmu zgłoś do osobnej akceptacji. Gdy trzeba sprawdzić interakcje w uruchomionej aplikacji, na tym etapie użyj frontend-testing-debugging.

W raporcie wskaż zweryfikowane wejścia, testy i ograniczenia.
