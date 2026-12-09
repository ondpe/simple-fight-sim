# Plán prací (Roadmap) — F-15 Strike Eagle Sim

## Proč nové repo (a ne fork)
- **`neuviemeporte/f15se2-ex`** je C/C++ SDL3 port DOSové hry s 16bit fixed-point matematikou a závislostí na originálních (copyrightovaných) DOS souborech `.WLD`/`.3D3`/`.3DT`/`.3DG`. Slouží nám jako **referenční specifikace herních mechanik** (tabulky zbraní, SAMů, letadel, generátor misí, RWR/ECM, vyhodnocení).
- **`ondpe/prague-flight-sim`** je vlastní repo pod stejným GitHub účtem (GitHub neumožňuje fork vlastního repozitáře pod sebe) a je navázané na ČR/civilní letectví. Nové repo `ondpe/f15-strike-eagle-sim` přebírá jeho čisté jádro (Three.js, DEM/OSM streaming, 6-DoF FDM, SVG HUD, letiště) a zobecňuje ho pro multi-theater bojový simulátor.

---

## Fáze 0 — Příprava repozitáře a přenos jádra (Core Engine)
- [x] Vytvoření repozitáře `ondpe/f15-strike-eagle-sim` a návrh architektury.
- [ ] Přenos znovupoužitelného jádra z `prague-flight-sim`:
  - `src/physics/` (`fdm.ts`, `atmosphere.ts`, `terrainQuery.ts`)
  - `src/world/` (`terrainMesh.ts`, `terrainShader.ts`, `roadStreamer.ts` -> `worldTileStreamer.ts`, `dynamicBuildings.ts`, `airportMesh.ts`, `ribbon.ts`, `weather.ts`, `nightLife.ts`)
  - `src/input/` (`controls.ts`, `mobileControls.ts`)
  - `src/audio/` (`engineSound.ts`)
- [ ] Odstranění ČR-specifických závislostí (vzdušné prostory ČR, české názvy, civilní letadla) a zavedení konceptu **`TheaterConfig`** (`id`, `name`, `originLat`, `originLon`, `halfSizeX`, `halfSizeZ`, `biome`, `defaultAirport`).
- [ ] Zobecnění `terrainShader.ts` o barevné palety biomů (`desert`, `temperate`, `arctic`, `tropical`).

## Fáze 1 — Pipeline pro bojiště + 1. bojiště (MVP mapa)
- [ ] Zobecněný offline build skript `scripts/build-theater.mjs --theater <id>`:
  1. Stažení hrubého AWS Terrarium DEM (`z=8/9`) pro oblast ~400–500 × 400–500 km -> `elevation.bin` + `metadata.json`.
  2. Extrakce reálných vojenských a hlavních civilních letišť z OurAirports + OSM z=14 pojezdových drah/stojánek -> `airports.json`, `taxiways.json`.
  3. Zploštění DEM pod runwayemi a kolem předpočítaných cílových komplexů.
  4. Generování `targets.json` — realistické vojenské cíle na reálných GPS souřadnicích (s přesnou nadmořskou výškou z DEM a poloměrem exkluze pro OSM budovy).
- [ ] **První bojiště** (doporučeno: **Perský záliv / Desert Storm** nebo **Střední Evropa** — dle výběru):
  - 6–10 klíčových spojeneckých a nepřátelských leteckých základen (+ letadlová loď u Perského zálivu).
  - 15–25 předpočítaných vojenských cílových komplexů (SAM baterie, EW radary, velitelské bunkry, rafinerie, mosty, Scud pozice, sklady, hangáry HAS).
- [ ] Procedurální 3D modely cílových komplexů (`src/world/targetModels.ts`) — nízkopolygonové, přehledné, s destroyable/damaged stavem (kouř, oheň, kráter, zřícená struktura) a animovanými radary.
- [ ] Exkluze 3D OSM budov v `dynamicBuildings.ts` kolem předpočítaných cílů a drah.

## Fáze 2 — F-15E Strike Eagle: letový model, kokpit, HUD a MFD
- [ ] Rozšíření `fdm.ts`:
  - Přídavné spalování (**Afterburner**), vyšší tah/hmotnost, transonický/supersonický odpor (Mach 0.8–2.2), omezení násobku G (+9G/-3G) s vizuálním blackout/redout efektem.
  - Palivový systém (vnitřní nádrže + přídavné nádrže, spotřeba v AB).
  - Základní model poškození (ztráta maximálního tahu, poškození radaru/HUD/hydrauliky — podle `f15se2-ex`).
- [ ] Konfigurace `src/aircraft/f15e.json` + zvuk proudových motorů s přídavným spalováním.
- [ ] **Bojový vektorový HUD** (`src/ui/combatHud.ts`):
  - Přepínání módů **NAV / A-A / A-G**.
  - Pitch ladder, FPV, IAS/Mach, výška baro + radarová (AGL), G-metr, AoA, palivo.
  - Target Designation Box (TD box), steering cue k aktivnímu waypointu/cíli.
  - **CCIP** (Continuously Computed Impact Point) pro bomby a kanónový zaměřovač (LCOS).
- [ ] **Dva kokpitové MFD panely** (klasický layout F-15 SE2):
  - **Levý MFD**: Taktická mapa / HSD (waypointy, letiště, SAM kruhy, kontakty) + A/A Radar (RWS/STT).
  - **Pravý MFD**: Živá 3D kamera na zamčený cíl (**LANTIRN TGP / Target View**) + přehled výzbroje (SMS) a poškození.
- [ ] **RWR** (Radar Warning Receiver) — směrová indikace ozáření, zamčení a odpálení rakety + zvuková signalizace.

## Fáze 3 — Zbraňový systém a balistika
- [ ] Katalog výzbroje vycházející z `f15se2-ex/src/egdata.c` (`src/combat/weapons.ts`):
  - **A/A**: AIM-9M Sidewinder (IR), AIM-120 AMRAAM / AIM-7M Sparrow (radar).
  - **A/G**: AGM-88A HARM (anti-radar), AGM-65D Maverick (EO/IR), GBU-12 Paveway (LGB), Mk-82 Slick/Snakeye, Mk-20 Rockeye, Durandal, průzkumná kamera (Recon Photo).
  - **Kanón**: 20mm M61A1 Vulcan (940 ran, stopovky + balistický pokles).
  - **Obrana**: Chaff (klamné cíle proti radaru), Flares (proti IR), ECM rušička.
- [ ] Fyzika projektilů a navádění (`src/combat/projectiles.ts`):
  - Proporcionální navigace, boost/sustain/coast fáze, ztráta energie v hustším vzduchu a při ostrých manévrech.
  - **Terrain masking** — kontrola přímé viditelnosti (LOS) proti `TerrainQuery` (lze se schovat za kopec!).
  - Aspektově závislá účinnost chaff/flares a ECM.
- [ ] Vizuální a zvukové efekty: kouřové stopy raket, exploze, hořící vraky, zásahová indikace.

## Fáze 4 — Nepřátelská PVO a stíhači (AI)
- [ ] Pozemní PVO (`src/combat/samSites.ts`) podle `sams[]` z `f15se2-ex`:
  - `SA-2`, `SA-5`, `SA-8B`, `SA-10`, `SA-11`, `SA-13`, `SA-14`, `Hawk`, `Rapier`, AAA.
  - Stavy: vyhledávání -> sledování (RWR varování) -> odpálení (launch warning).
  - Možnost zničení radaru HARM raketou (SEAD).
- [ ] Nepřátelské letouny (`src/combat/enemyAi.ts`) podle `aircraftTypes[]` z `f15se2-ex`:
  - `MiG-23`, `MiG-25`, `MiG-29`, `Su-27`, `Mirage F-1`, `MiG-17`, `Mi-24`.
  - Start z nepřátelských základen (scramble) nebo CAP hlídka.
  - Základní BVR/WVR manévrování, odpálení AA-2/AA-7/AA-8/AA-10, úhyb před raketou.

## Fáze 5 — Generátor misí, kampaň a uživatelská smyčka F-15 SE2
- [ ] Kompletní herní smyčka (`src/mission/`):
  1. **Výběr pilota** (persistentní profil v `localStorage`: skóre, nalétané mise, hodnost, medaile).
  2. **Výběr obtížnosti** (Rookie / Pilot / Veteran / Ace) a **bojiště**.
  3. **Generátor mise** (podle `stmissn.c` / `stgen.c`): primární cíl + sekundární cíl, typ úkolu (Destroy / Recon Photo / SEAD / Strike), výchozí a přistávací základna, automatická trasa waypointů.
  4. **Briefing obrazovka** (taktická mapa, popis cílů, předpokládaná PVO) + **výběr výzbroje na závěsníky**.
  5. **Let a plnění mise** (včetně přistání na domovské základně / katapultáže).
  6. **Debriefing**: vyhodnocení primárního/sekundárního cíle, sestřelů, zničených PVO, bezpečného návratu, udělení bodů, povýšení a medailí.

## Fáze 6 — Další bojiště a vylepšení
- [ ] Přidání dalších klasických bojišť F-15 SE2 přes `scripts/build-theater.mjs`:
  - **Central Europe** (Německo / Fulda Gap — mírné pásmo)
  - **Libya** (Tripolis / Záliv Velká Syrta — poušť + moře + letadlová loď)
  - **Middle East** (Sýrie / Libanon / Izrael)
  - **Vietnam** (Severní Vietnam — džungle + letadlová loď)
  - **North Cape** (Norsko / Murmansk — arktika)
- [ ] Podpora letadlové lodi (katapult + záchytná lana + IFLOLS).
- [ ] Noční mise s LANTIRN FLIR režimem (zelený/termovizní HUD + TGP).
- [ ] Podpora gamepadu/joysticku (`Gamepad API`) a ladění mobilního ovládání.
