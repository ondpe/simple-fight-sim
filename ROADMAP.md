# Plán prací (Roadmap) — Simple Fight Sim 3D

## Proč nové repo (a ne fork)
- **`neuviemeporte/f15se2-ex`** je C/C++ SDL3 port DOSové hry s 16bit fixed-point matematikou a závislostí na originálních (copyrightovaných) DOS souborech `.WLD`/`.3D3`/`.3DT`/`.3DG`. Slouží nám jako **referenční specifikace herních mechanik** (tabulky zbraní, SAMů, letadel, generátor misí, RWR/ECM, vyhodnocení).
- **`ondpe/prague-flight-sim`** je vlastní repo pod stejným GitHub účtem (GitHub neumožňuje fork vlastního repozitáře pod sebe) a je navázané na ČR/civilní letectví. Nové repo **`ondpe/simple-fight-sim`** přebírá jeho čisté jádro (Three.js, DEM/OSM streaming, 6-DoF FDM, SVG HUD, letiště) a zobecňuje ho pro multi-theater bojový simulátor.

## Designové zásady
- **Letový model přesnější**: 6-DoF fyzika stíhačky stejně realistická jako v `prague-flight-sim` (přistávání, vzlet, přídavné spalování, aerodynamické brzdy, podvozek, PAPI/ILS).
- **Soubojový model zjednodušený**: svižná, přístupná hratelnost ve stylu originální F-15 Strike Eagle II.
- **Starty vždy ze země nebo letadlové lodi**: žádné spawny ve vzduchu rovnou do akce.
- **Reálná letiště se skutečnou orientací drah**: na rozdíl od originální F-15 SE2 (všechny dráhy S–J) používáme skutečné dráhy z OurAirports + OSM pojezdové dráhy.

---

## Fáze 0 — Příprava repozitáře a přenos jádra (Core Engine)
- [x] Vytvoření a přejmenování repozitáře na `ondpe/simple-fight-sim`.
- [x] Přenos znovupoužitelného jádra z `prague-flight-sim` (`src/physics/`, `src/world/`, `src/input/`, `src/audio/`, `src/nav/`, `src/ui/`).
- [x] Odstranění ČR-specifických závislostí a přepojení na multi-theater architekturu (`public/data/theaters/<id>/`).
- [x] Rozšíření `terrainShader.ts` o pouštní biom (`DESERT_PALETTE`) a mořskou hladinu Perského zálivu.

## Fáze 1 — Pipeline pro bojiště + 1. bojiště: Perský záliv (Desert Storm)
- [x] Zobecněný offline build skript `scripts/build-theater.mjs --theater persian-gulf`:
  1. Stažení hrubého AWS Terrarium DEM (`z=8`, 490 × 530 km) -> `elevation.bin` + `metadata.json`.
  2. Extrakce **23 reálných letišť** z OurAirports se skutečnou orientací drah (`OEDR` Dhahran, `OEDF` King Fahd, `OEJB` Jubail, `OBBI` Bahrain, `OKKK` Kuwait, `OKAS` Ali Al Salem, `ORMM` Basra aj.) + letadlová loď **USS Ranger (`CV61`)**.
  3. Zploštění DEM pod drahami + **141 stojánek a 1 081 pojezdových drah** z OpenFreeMap `z=14`.
  4. Předpočítání **18 realistických vojenských cílových komplexů** (`targets.json`: SAM baterie, EW radary, Scud rampy, C2 bunkry, rafinerie, hangáry HAS, mosty, válečné lodě) + červené SAM zóny v 2D taktické mapě.
- [x] Procedurální 3D modely cílových komplexů a trupu/ostrova letadlové lodi (`src/world/targetModels.ts`) s rotujícími radary a přichycením k `z=12` DEM.
- [x] Základní 6-DoF konfigurace **F-15E Strike Eagle** (`src/aircraft/f15e.json`) a starty výhradně ze země / paluby letadlové lodi.
- [ ] Exkluze 3D OSM budov v `dynamicBuildings.ts` kolem předpočítaných vojenských cílů (letiště už exkluzi mají).

## Fáze 2 — F-15E Strike Eagle: letový model, kokpit, HUD a MFD
- [x] Rozšíření `fdm.ts`:
  - Přídavné spalování (**Afterburner** při `throttle > 85 %` / klávesa `9`), transonický a supersonický odpor, ram-air intake recovery, limity násobku G (`+11.5G/-4.5G` drak, `+6.5G/-2.2G` vizuální **G-LOC blackout/redout**).
  - Palivový systém (9 900 kg paliva, reálná spotřeba MIL vs. AB, zhasnutí motorů při 0 kg).
- [x] Konfigurace `src/aircraft/f15e.json` (F-15E Strike Eagle, podvozek zvládající přistání na letadlové lodi).
- [x] **Bojový vektorový HUD** (`src/ui/hud.ts` + `src/combat/avionics.ts`):
  - Přepínání módů **NAV / A-A / A-G** (`V`).
  - Mach, G-Load, AoA, indikace `AB`, palivo %, Target Designation Box (TD box) s off-boresight šipkou a čtením cíle (`T` / `Shift+T`).
  - **CCIP** (Continuously Computed Impact Point) balistický zaměřovač pro bomby v módu `A/G`, zaměřovač `A/A` a RWR výstražný banner.
- [x] **Dva kokpitové MFD panely + RWR** (`src/ui/mfdPanel.ts`):
  - **Levý MFD**: Heading-up taktický radar / HSD (`[` / `]` rozsah 20–160 NM, letiště, CV-61, vojenské cíle, červené SAM kruhy).
  - **Střed**: Kruhový **TEWS / RWR** s krytím terénem (LOS kontrola proti `TerrainQuery`!).
  - **Pravý MFD**: **LANTIRN TGP / Target View** se schématem zamčeného cíle, vzdáleností, kurzem, obranou SAM a body.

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
