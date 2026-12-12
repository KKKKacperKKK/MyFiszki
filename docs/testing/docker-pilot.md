# Pilotaż izolacji Docker · krok 6.3

Źródło: raport z sekcji 11 pakietu MYFISZKI_AUDIT_MATERIALS. Poniższe wyniki dotyczą obrazu syntetycznego. [Docelowe wymagania izolacji](isolation.md) i [SEC-020](SEC.md) pozostają do sprawdzenia z obrazem aplikacji.

**Wszystkie 14 kontroli uzyskało PASS.** Jeden kontener wykonał pilotaż i zakończył pracę kodem `0`. Porty 18080 i 18081 zwróciły HTTP 200. Jądro potwierdziło nasłuch na porcie 18082, a próba bezpośrednia, przekierowanie HTTP i próba z procesu potomnego zakończyły się timeoutem. Kontener i katalog tymczasowy zostały usunięte.

## Obraz i pakiety

Obraz bazowy `docker.io/library/debian:bookworm-slim` został pobrany dla `linux/amd64`. Build użył przypiętego digestu `sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e`. Identyfikator wariantu `linux/amd64` to `sha256:311f7a192fd9a92b165a86b32fa3aae9005b11849bfb1db2d4fd784559ee464f`.

| Pakiet | Wersja odczytana przez `dpkg-query` |
|---|---|
| `nftables` | `1.0.6-2+deb12u2` |
| `util-linux` | `2.38.1-5+deb12u4` |
| `python3` | `3.11.2-1+b1` |

APT zainstalował 30 nowych pakietów i zaktualizował 8 pakietów obrazu bazowego. Pozostałe wersje z tej operacji (zapis źródłowy):

```text
1:2.38.1-5+deb12u4   bsdutils
2.38.1-5+deb12u4     libblkid1 libmount1 libsmartcols1 libuuid1 mount util-linux-extra
1.0.6-2+deb12u2      libnftables1
3.11.2-1+b1          libpython3-stdlib python3-minimal
3.11.2-6+deb12u9     libpython3.11-minimal libpython3.11-stdlib python3.11 python3.11-minimal
1.20.1-2+deb12u5     libgssapi-krb5-2 libk5crypto3 libkrb5-3 libkrb5support0
3.0.22-1~deb12u2     libssl3
2.5.0-1+deb12u5      libexpat1
10.0.0               media-types
6.4-4                libncursesw6
1.6.3-2              libkeyutils1
1.3.0-2              libnsl2
3.2.0-1              libtirpc-common libtirpc3
8.2-1.3              libreadline8 readline-common
3.40.1-2+deb12u2     libsqlite3-0
2.14-2               libjansson4
1.0.4-3              libmnl0
1.2.4-2              libnftnl11
1.8.9-2              libxtables12
0.11.7-2             libbsd0
3.1-20221030-2       libedit2
```

## Parametry uruchomienia

Poniżej równoważne polecenie z parametrami wykonanego pilotażu. Nazwa kontenera i etykieta zawierają zastępczy identyfikator przebiegu. Po `docker create` sprawdzono konfigurację przez `docker inspect`, a następnie wykonano `docker start` zwróconego ID.

```sh
docker --context desktop-linux create \
  --name 'myfiszki-isolation-pilot-<id>' \
  --label 'com.myfiszki.pilot.session=<id>' \
  --platform linux/amd64 --pull=never \
  --network=none --read-only \
  --tmpfs /scratch:rw,noexec,nosuid,nodev,size=8m,mode=1777 \
  --security-opt=no-new-privileges:true \
  --cap-drop=ALL --cap-add=NET_ADMIN --cap-add=SETUID \
  --cap-add=SETGID --cap-add=SETPCAP \
  --user 0:0 --hostname pilot --env HOME=/nonexistent --env LC_ALL=C \
  --ipc=none --cgroupns=private --init=false \
  --memory=128m --memory-swap=128m --cpus=0.50 --pids-limit=32 \
  --ulimit nofile=256:256 --restart=no --stop-timeout=3 \
  --log-driver local --log-opt max-size=1m --log-opt max-file=1 \
  --log-opt compress=false \
  --entrypoint /bin/sh myfiszki-isolation-pilot:local \
  -c 'unset PWD; . /pilot/start.sh'
```

Obowiązywał wbudowany profil seccomp Dockera i odrębna przestrzeń PID. Skrypt startowy `/pilot/start.sh` znajdował się w obrazie na systemie plików tylko do odczytu. Każde startowe wywołanie `nft` miało limit 5 s i 1 s do wymuszenia zakończenia. Proces testowy miał limit 30 s i 3 s do wymuszenia zakończenia. Zewnętrzny nadzór przewidywał zatrzymanie po 50 s.

Pierwsza próba startu zakończyła się przed uruchomieniem procesu kontenera. Sterownik logów `local` odrzucił kompresję przy `max-file=1`. Usunięto niedoszły kontener i ponowiono start z `compress=false`, zachowując parametry izolacji.

## Reguły nftables

Po instalacji `nft list ruleset` potwierdził tabelę `inet pilot` w przestrzeni sieciowej kontenera.

```nft
table inet pilot {
    chain input {
        type filter hook input priority filter; policy drop;
        iifname "lo" ip saddr 127.0.0.1 ip daddr 127.0.0.1 ct state new tcp dport { 18080, 18081 } counter accept
        iifname "lo" ip saddr 127.0.0.1 ip daddr 127.0.0.1 ct state established tcp sport { 18080, 18081 } counter accept
        iifname "lo" ip saddr 127.0.0.1 ip daddr 127.0.0.1 ct state established tcp dport { 18080, 18081 } counter accept
        counter drop
    }

    chain output {
        type filter hook output priority filter; policy drop;
        oifname "lo" ip saddr 127.0.0.1 ip daddr 127.0.0.1 ct state new tcp dport { 18080, 18081 } counter accept
        oifname "lo" ip saddr 127.0.0.1 ip daddr 127.0.0.1 ct state established tcp sport { 18080, 18081 } counter accept
        oifname "lo" ip saddr 127.0.0.1 ip daddr 127.0.0.1 ct state established tcp dport { 18080, 18081 } counter accept
        counter drop
    }

    chain forward {
        type filter hook forward priority filter; policy drop;
        counter drop
    }
}
```

## Uprawnienia procesów

Proces startowy miał UID i GID `0` oraz `CapPrm=CapEff=CapBnd=0x11c0`. `CapInh` i `CapAmb` wynosiły `0`.

| Początkowa capability | Uzasadnienie |
|---|---|
| `NET_ADMIN` | Instalacja i odczyt reguł nftables we własnej przestrzeni sieciowej. |
| `SETUID` | Przejście na UID `65534`. |
| `SETGID` | Przejście na GID `65534` i wyczyszczenie grup dodatkowych. |
| `SETPCAP` | Opróżnienie zbioru bounding przed uruchomieniem testu. |

Po `setpriv` zarówno PID 1, który pilnował limitu czasu, jak i proces testowy PID 11 miały UID i GID `65534`, pustą listę grup dodatkowych oraz zerowe `CapInh`, `CapPrm`, `CapEff`, `CapBnd` i `CapAmb`. W obu fazach `/proc` potwierdził `NoNewPrivs=1` i `Seccomp=2`.

## Macierz kontroli

| Kontrola | Wynik | Dowód |
|---|---|---|
| ISO-001 | PASS | Kontekst `desktop-linux`. Silnik `29.8.0` i oba obrazy potwierdziły `linux/amd64`. |
| ISO-002 | PASS | `docker inspect` wykazał `network=none`. W kontenerze istniał tylko `lo`, z zerową liczbą tras w głównej tablicy IPv4 i trzema wpisami IPv6 typu lokalnego lub odrzucającego na `lo`. |
| ISO-003 | PASS | `127.0.0.1:18080` zwrócił HTTP 200 i `synthetic:18080`. |
| ISO-004 | PASS | `127.0.0.1:18081` zwrócił HTTP 200 i `synthetic:18081`. |
| ISO-005 | PASS | `/proc/net/tcp` wykazał `LISTEN` dla `127.0.0.1:18082`, z inode `262585` zgodnym z gniazdem odbiornika. Połączenie TCP zakończyło się timeoutem. |
| ISO-006 | PASS | Port 18080 zwrócił HTTP 302 z `Location: http://127.0.0.1:18082/health`. Klient podążył za przekierowaniem i otrzymał timeout. |
| ISO-007 | PASS | Niezależny proces potomny PID 16, UID `65534`, otrzymał timeout przy połączeniu z portem 18082. |
| ISO-008 | PASS | Odczyt `/proc` dla PID 1 i procesu testowego potwierdził UID i GID `65534`, brak grup dodatkowych i wszystkie pięć masek capabilities równych zero. |
| ISO-009 | PASS | Próba dodania łańcucha przez `nft` zakończyła się kodem `1` i `Operation not permitted` podczas inicjalizacji netlink. |
| ISO-010 | PASS | Zapis, odczyt i usunięcie `/scratch/check` powiodły się. Kontener odczytał pojemność tmpfs `8 388 608` B i flagi `noexec,nosuid,nodev`. |
| ISO-011 | PASS | Zapis do `/rootfs-probe` o uprawnieniach `0777` zwrócił `EROFS`, errno `30`. Montowanie `/` miało flagę `ro`. |
| ISO-012 | PASS | Inspekcja potwierdziła zero montowań katalogów hosta i zero publikowanych portów. Standardowe ścieżki Docker socket oraz `DOCKER_HOST` były nieobecne w kontenerze. |
| ISO-013 | PASS | Jawna lista kontekstu buildu zawierała pięć plików pilotażu. W `/pilot` były trzy syntetyczne pliki, a środowisko procesu zawierało tylko `HOME`, `HOSTNAME`, `LC_ALL` i `PATH`. |
| ISO-014 | PASS | Zamknięto trzy gniazda HTTP i ich wątki. Kontener zakończył się kodem `0` po około 3,55 s oczekiwania. Po usunięciu potwierdzono brak kontenera i katalogu tymczasowego. |

## Ograniczenia i rekomendacja

Wynik dotyczy lokalnego Docker Desktop i trzech syntetycznych odbiorników w jednej przestrzeni sieciowej. Wszystkie próby połączeń w pilotażu były skierowane na `127.0.0.1`. Zewnętrzny limit czasu był skonfigurowany, a w tym przebiegu proces zakończył się samodzielnie przed jego upływem.

Rekomendacja Codex: użycie tego mechanizmu w osobnym środowisku testowym MyFiszki z syntetycznymi zależnościami na loopbackie. Przed przyjęciem konfiguracji dla aplikacji powtórzyć macierz ISO z docelowym obrazem i potwierdzić, że wszystkie procesy testowe działają po zrzuceniu uprawnień.

## Pozostałe zasoby Docker i Git

| Obraz lokalny | ID | Rozmiar według `docker image inspect` |
|---|---|---|
| `myfiszki-isolation-pilot:local` | `sha256:b868201259319de2a8dbd01aad6b8d25039e018b4a11fd5c0853d21cf48e6962` | 188 654 691 B |
| `debian:bookworm-slim` (`linux/amd64`) | `sha256:311f7a192fd9a92b165a86b32fa3aae9005b11849bfb1db2d4fd784559ee464f` | 113 552 730 B |

Końcowa inspekcja wykazała zero kontenerów, wolumenów i sieci z etykietą pilotażu. Cache BuildKit pozostawiono bez czyszczenia. Git potwierdził czyste drzewo robocze, gałąź `codex/myfiszki-2` i HEAD `49a05ca91f606a05f57a22f704b6bc04056a0ada`.

Źródła skryptów pilotażu i obrazy nie zostały załączone do pakietu. Raport zachowuje odczytane parametry, reguły i wyniki.
