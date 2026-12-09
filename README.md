# Simple Fight Sim 3D (F-15 Strike Eagle)

Prohlížečový 3D bojový letecký simulátor kombinující:
- **Přesnější 6-DoF letový model a on-the-fly streaming reálného světa** z [prague-flight-sim](https://github.com/ondpe/prague-flight-sim) (Three.js + TypeScript + Vite, AWS Mapzen Terrarium DEM, OpenFreeMap MVT, 3D OSM budovy, reálná letiště se skutečnou orientací drah, starty vždy ze země nebo letadlové lodi).
- **Zjednodušenou, svižnou bojovou mechaniku, mise a kampaň** inspirovanou **F-15 Strike Eagle II** (reference: [neuviemeporte/f15se2-ex](https://github.com/neuviemeporte/f15se2-ex), MIT licence — bez původních proprietárních assetů).

## Letouny (6-DoF) a 9 bojišť

- **4 hratelné bojové letouny** (vybíratelné pro všechna bojiště od roku zavedení daného letounu dále):
  - `F-15E Strike Eagle` (1972) — víceúčelová stíhačka pro všechna bojiště.
  - `Lockheed F-117A Nighthawk` (1983) — podzvukový stealth bombardér pro tajné údery (RCS −70 % proti SAM radarům, interní pumovnice `Stealth Nighthawk (LGB)`).
  - `Saab JAS-39C Gripen` (1997) — STOL, vysoká obratnost.
  - `Lockheed Martin F-35A Lightning II` (2016) — víceúčelová 5. generace, stealth RCS −55 %.
- **9 předpočítaných bojišť** (přepínatelných v Briefingu, okolní svět streamován on-the-fly z AWS DEM + OpenFreeMap OSM):
  - *Historická:* **Vietnam (1972)**, **Libye (1986)**, **Střední Evropa — Fulda Gap (1988)**, **Perský záliv (1991)**, **Srbsko & Balkán — Operation Allied Force (1999)**.
  - *Současná & hypotetická (2026):* **Perský záliv / Írán (US Strike)**, **Obrana Ukrajiny (ruské rafinérie v týlu)**, **Obrana NATO (CZ/PL vs. RU/SK/HU)**, **Obrana Tchaj-wanu (jih & východ + CVN-76 vs. invaze ČLR)**.

## Architektura v kostce

1. **Předpočítaná data pro každé bojiště (`public/data/theaters/<id>/`)**:
   - Hrubý výškopis celého operačního prostoru (~500 × 500 km, `elevation.bin` + `metadata.json`).
   - Reálná vojenská i civilní letiště (OurAirports + OSM pojezdové dráhy/stojánky, zploštění terénu pod drahami) + volitelná letadlová loď (CVN) pro námořní bojiště.
   - Realisticky vymodelované a předpočítané **vojenské cíle a komplexy** (`targets.json`: SAM baterie, radarové stanice, odpalovací rampy Scud, velitelské bunkry, rafinerie, mosty, muniční sklady, vojenské hangáry HAS, válečné lodě) usazené na reálné GPS souřadnice.
2. **On-the-fly doplňování okolního světa**:
   - Stejný streaming jako v `prague-flight-sim`: AWS Terrarium DEM (`z=12`, ~24 m) + OpenFreeMap MVT (`z=12` landcover splat, silnice, železnice, vodní plochy, popisky; `z=14` instancované 3D OSM budovy) s automatickou exkluzí v zónách předpočítaných letišť a cílů.
   - Biomy podle bojiště (poušť, mírné pásmo, arktická tundra, tropy).
3. **Bojová mechanika (F-15 SE2)**:
   - F-15E Strike Eagle (6-DoF model s přídavným spalováním, Mach/transonickým odporem, G-limity, palivem a poškozením systémů).
   - Zbraňový arzenál (AIM-9M, AIM-120/AIM-7, AGM-88 HARM, AGM-65D Maverick, GBU-12 Paveway, Mk-82, CBU/Rockeye, Durandal, 20mm M61 Vulcan, průzkumná kamera, přídavné nádrže).
   - Protivzdušná obrana (SA-2, SA-5, SA-8B, SA-10, SA-11, SA-13, Hawk, AAA) + nepřátelští stíhači (MiG-23, MiG-25, MiG-29, Su-27, Mirage F-1 aj.) + RWR, chaff/flares, ECM a krytí terénem (LOS).
   - Generátor misí (primární + sekundární cíl, briefing, výběr výzbroje, debriefing, hodnosti a medaile).

## Bojové ovládání (F-15E)

| Klávesa | Akce |
| :--- | :--- |
| `V` | Přepnout Master Mode (`NAV` / `A-A` / `A-G`) |
| `T` / `Shift+T` | Další / předchozí vojenský cíl (TD Box + TGP) |
| `U` | Přepnout zbraň (`Mk-82`, `GBU-12`, `AGM-65D`, `AGM-88A` / `AIM-120`, `AIM-9M`) |
| `Enter` / `LMB` | Odpálit zvolenou raketu nebo shodit bombu |
| `K` (držet) | Střelba z 20mm kanónu M61A1 Vulcan |
| `X` / `Q` / `E` | Chaff (proti radaru) / Flares (proti IR) / ECM rušička |
| `[` / `]` | Změna dosahu levého taktického radaru HSD (20–160 NM) |
| `1`–`8` / `9` | Tah motorů (volnoběh–MIL) / `9` = **Afterburner** |

## Plán prací

Detailní rozvržení fází najdeš v [`ROADMAP.md`](./ROADMAP.md).

## Vývoj

```bash
npm install
npm run data:gulf   # Předpočítání Perského zálivu (DEM, letiště, CV-61, cíle)
npm run dev
npm run build
```
