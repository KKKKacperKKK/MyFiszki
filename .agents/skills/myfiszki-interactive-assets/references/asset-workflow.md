# Dobór i sprawdzenie assetu

## Technika

Nazwij funkcję assetu i wskaż miejsce użycia w zatwierdzonej wersji Figma. Dobierz technikę z uwzględnieniem ilości danych, dekodowania, liczby zależności i kosztu renderowania. Rozważ statyczną ilustrację lub prostą animację istniejącego elementu, gdy pokrywają wymagania. Wrażenie głębi można uzyskać w obrazie lub stylach. Interaktywne 3D stosuj wyłącznie wtedy, gdy manipulacja sceną daje uzasadnioną wartość dla zatwierdzonej interakcji. Sprawdź, czy koszt i wsparcie na docelowych urządzeniach są do przyjęcia.

## Ładowanie i warianty

Ładuj opcjonalne zasoby leniwie, na przykład przy zbliżeniu do widocznego miejsca lub po akcji użytkownika. Zarezerwuj miejsce w układzie, jeśli asset ma się pojawić w widoku, aby ograniczyć przesunięcia. Podczas ładowania, przy błędzie lub ograniczonych efektach zapewnij lżejszy odpowiednik, taki jak statyczna ilustracja lub uproszczona grafika.

Respektuj `prefers-reduced-motion` oraz obowiązujące ustawienia aplikacji. Gdy ruch jest ograniczony, zastąp nieistotne animacje statycznym stanem albo dyskretną zmianą. Zapewnij dostęp do akcji i czytelność informacji zwrotnej w obu wariantach.

## Kryteria i odbiór

Przed implementacją rozbudowanego efektu ustal scenariusz pomiaru, reprezentatywny tablet i laptop, punkt odniesienia oraz mierzalne progi. Dobierz miary do efektu, na przykład dodatkowe bajty transferu, opóźnienie rozpoczęcia nauki lub czas klatki w trakcie interakcji. Porównuj wyniki w tych samych warunkach.

Po implementacji sprawdź ładowanie, główną interakcję, wariant uproszczony i preferencję ograniczonego ruchu. Jeżeli efekt przekracza uzgodniony próg albo zakłóca sesję nauki, uprość go i powtórz pomiar.
