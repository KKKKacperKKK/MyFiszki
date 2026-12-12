# Weryfikacja granic danych

## Własność i przepływ

Dla zmienionej operacji prześledź żądanie od klienta przez tożsamość w Netlify Identity i właściwą obsługę Express do zasobu w Turso lub Netlify Blobs. Ustal faktyczne źródło tożsamości i miejsce sprawdzenia właściciela w kodzie. Dostęp do bazy pozostaje po stronie backendu. Korzystaj z testów API lub magazynu plików właściwych dla danej ścieżki. Na danych syntetycznych sprawdź dostęp właściciela oraz odmowę dostępu dla innego użytkownika i żądania bez wymaganej tożsamości. Zachowuj kontrakt odpowiedzi i ostrożnie obchodź się z identyfikatorami, treścią fiszek i danymi uwierzytelniającymi w logach.

## Izolacja

Testy korzystają wyłącznie z lokalnych zamienników albo oddzielnych usług testowych, kont, magazynów i danych syntetycznych. Przed uruchomieniem potwierdź przeznaczenie zależności na podstawie jawnej konfiguracji lub opisu środowiska, bez odczytu wartości sekretów. Jeżeli cel zależności jest niejasny, użyj lokalnych testów bez takiego połączenia i opisz zakres weryfikacji. Połączenia testowe z produkcyjnym Turso, produkcyjną tożsamością lub magazynem produkcyjnym są wykluczone.

## Darmowe limity

Dla zmian wpływających na usługi ustal aktualne limity darmowych planów Turso i Netlify z dokumentacji dostawców. Porównaj je z autoryzowanymi odczytami agregatów zużycia lub zestawieniami od właściciela. Uwzględnij odpowiednie miary planu, między innymi operacje i pamięć bazy, wykorzystanie magazynu oraz ruch i uruchomienia. Określ, jak śledzić wykorzystanie i gdzie zgłosić ryzyko przekroczenia budżetu 0 zł miesięcznie.

## Migracje

Przeanalizuj wpływ na istniejące dane i zgodność wersji. Zaplanuj kopię zapasową, sprawdzenie odtworzenia, testy migracji na odizolowanym środowisku i wycofanie zmiany. Przed migracją przedstaw wyniki testów i stan kopii oraz uzyskaj osobną akceptację.
