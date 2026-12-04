# Sofaspill

Sofaspill gjør TV-en til spillbrett og mobilene til spillkontrollere. Spillerne går inn med QR-kode eller romkode, spiller quiz eller Tegn og gjett, og følger poengene på TV-en.

## Kom i gang

Krever Node.js 18 eller nyere.

1. Åpne PowerShell i denne mappa.
2. Kjør `npm install` første gang.
3. Start appen med `npm start`.
4. Åpne adressen som skrives ut i terminalen, i nettleseren på TV-en. Den ser for eksempel slik ut: `http://192.168.1.12:4173`.
5. Skann QR-koden på TV-en med mobilene. Hvis skanning ikke fungerer, åpne samme adresse på mobilen og skriv inn romkoden.

TV og mobiler må være på samme lokale nett, og TV-en må ha en nettleser. Serveren skriver ikke data til disk; rom og poeng forsvinner når prosessen stoppes. Avslutt med `Ctrl+C`.

Hvis Windows spør om nettverkstilgang, tillat privat nettverk slik at mobilene kan nå spillserveren. Ikke åpne serveren mot internett.

## Slik spiller dere

- Velg Quizduell eller Tegn og gjett, og spill 5, 8 eller 10 runder. Tegn og gjett trenger minst to spillere.
- I Quizduell velger alle svar på mobilen. Hvert riktig svar gir 100 poeng.
- I Tegn og gjett får én spiller et hemmelig ord på mobilen og tegner med fingeren. De andre sender gjetninger; raske riktige svar gir flere poeng.
- Vertskapet viser fasiten eller avslører ordet når gruppa er klar for neste runde.
- Etter siste runde vises resultatlisten og vinnerpallen. Start en ny runde uten å koble spillerne fra.

## Teknologi

- Node.js-server med innebygd HTTP-bibliotek.
- Nettbasert TV-visning og mobilkontroller, uten appinstallasjon eller eksterne skrift-/spilltjenester.
- QR-kode genereres lokalt med `qrcode-generator`.
- Spørsmålene ligger lokalt i `questions.js`.
