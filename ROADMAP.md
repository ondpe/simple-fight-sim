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
- [x] Katalog výzbroje vycházející z `f15se2-ex/src/egdata.c` (`src/combat/weapons.ts`):
  - **A/A**: `AIM-9M Sidewinder` (IR), `AIM-120 AMRAAM` (radar).
  - **A/G**: `AGM-88A HARM` (anti-radar SEAD), `AGM-65D Maverick` (EO/IR), `GBU-12 Paveway II` (LGB), `Mk-82 Slick` (CCIP).
  - **Kanón**: 20mm `M61A1 Vulcan` (940 ran, stopovky + balistický pokles, klávesa `K`).
  - **Obrana**: Chaff (`X`), Flares (`Q`), ECM rušička (`E`).
- [x] Fyzika projektilů, navádění a 3D efekty (`src/combat/projectiles.ts`):
  - Boost/coast raketové motory s kouřovou stopou, proporcionální navádění na zamčený cíl, přesný CCIP dopad bomb, 3D výbuchy.
  - Ničení 3D vojenských komplexů (`targetModels.ts`) s kráterem, hořícím jádrem, stoupajícím černým kouřem a přičítáním bodů + automatické odstranění zničené SAM zóny z taktické mapy.

## Fáze 4 — Nepřátelská PVO a stíhači (AI)
- [x] Aktivní pozemní PVO (`src/combat/threats.ts`) podle `sams[]` z `f15se2-ex`:
  - `SA-2`, `SA-8B`, `SA-10`, `SA-11`, `SA-13`, `Hawk`, `SA-N-4`, `SA-N-5`.
  - Stavy: vyhledávání -> zamčení (zpomalené rušičkou ECM a rušené krytím za terénem) -> odpálení 3D SAM rakety s `⚠ MISSILE LAUNCH ⚠` varováním na HUDu a `M` blikajícím na TEWS RWR.
  - Klamání přilétajících raket pomocí **Chaff (`X`)** proti radarovým a **Flares (`Q`)** proti IR raketám + **terrain masking** (LOS).
- [x] Nepřátelští stíhači (`MiG-23 Flogger`, `MiG-29 Fulcrum`, `Su-27 Flanker`, `Mirage F-1`):
  - CAP hlídky nad Kuvajtem a jižním Irákem, zachycení hráče pod 48 km, odpalování `AA-7` / `AA-8` / `AA-10`.
  - Zamykání a sestřelování v módu `A/A` (`AIM-120`, `AIM-9M`, 20mm Vulcan) + zobrazení banditů a přilétajících raket na levém HSD radaru.
- [x] Model poškození F-15E (`HP %`, snížení maximálního tahu motorů při prvním zásahu, sestřelení při vyčerpání HP).

## Fáze 5 — Generátor misí, kampaň a uživatelská smyčka F-15 SE2
- [x] Kompletní herní smyčka (`src/mission/missionManager.ts`, `src/ui/missionUi.ts`):
  1. **Pilotní profil** v `localStorage` (volací znak, kariérní skóre, nalétané mise, A/G a A/A sestřely, USAF hodnosti `2nd Lt` až `Brig. General`, medaile `Air Medal` až `Medal of Honor`).
  2. **Výběr obtížnosti** (`Rookie` / `Pilot` / `Veteran` / `Ace`) a **výchozí základny** (vždy start ze země / paluby `USS Ranger CV-61`).
  3. **Generátor mise**: primární + sekundární cíl, automatická trasa waypointů `PRI -> SEC -> Home Base ILS` a automatické zamčení primárního cíle na HUD/TGP.
  4. **Briefing obrazovka** s výběrem výzbroje (`Balanced Strike`, `SEAD Wild Weasel`, `Deep Precision Strike`, `Air Superiority CAP`).
  5. **Automatická detekce bezpečného přistání (RTB)** na koaliční základně / letadlové lodi + tlačítko `★ MISE / DEBRIEF` a kompletní **Debriefing** s povýšením a medailemi.

## Fáze 6 — Další bojiště, F-117A, Gripen C, F-35A a vylepšení
- [x] Přidány další tři letouny (celkem 4 letouny v Briefingu i horní liště, **historicky filtrované podle roku zavedení `introYear <= rok bojiště`**):
  - **Lockheed F-117A Nighthawk** (`src/aircraft/f117a.json`, 1983) — podzvukový stealth útočný letoun bez přídavného spalování (2× GE F404, 96 kN), **extrémní stealth RCS (`0.30×`, −70 % dosahu nepřátelských radarů)** a interní pumovnice `Stealth Nighthawk (LGB)`.
  - **Saab JAS-39C Gripen** (`src/aircraft/gripenC.json`, 1997) — Volvo RM12, 86.5 kN AB, STOL krátký vzlet/přistání, vysoká obratnost.
  - **Lockheed Martin F-35A Lightning II** (`src/aircraft/f35a.json`, 2016) — P&W F135, 191 kN AB, **stealth RCS (`0.45×`)** zkracující detekční a zaměřovací dosah nepřátelských SAM radarů a stíhačů o 55 %.
- [x] Celkem **9 předpočítaných bojišť** přes `scripts/build-theater.mjs` přepínatelných v Briefingu:
  - **Perský záliv — Desert Storm (1991)** (`persian-gulf`, `OEDR` Dhahran + `USS Ranger CV-61`)
  - **Srbsko & Balkán — Operation Allied Force (1999)** (`balkans-1999`, `LIBV` Gioia del Colle, `USS Theodore Roosevelt CVN-71`, `LQTZ` Tuzla, `LATI` Tirana vs. Bělehrad, Buđanovci SA-3, Batajnica, Pančevo, Novi Sad, Niš, Slatina)
  - **Libye — Záliv Velká Syrta / El Dorado Canyon (1986)** (`libya`, `USS Saratoga CV-60` & `USS America CV-66` vs. Tripolis, Syrta SA-5, Ras Lanuf & korvety)
  - **Vietnam — Rolling Thunder / Linebacker (1972)** (`vietnam`, tropický biom, `USS Constellation CVA-64` & `USS Coral Sea CVA-43` vs. Hanoj, Haiphong, mosty Paul Doumer & Dragon's Jaw, Phuc Yen, SA-2)
  - **Střední Evropa — Fulda Gap (Studená válka)** (`central-europe`, Ramstein AB & Německo vs. PVO a tankové sklady)
  - **Perský záliv / Írán — US Strike (Současnost)** (`iran-strike`, `USS Abraham Lincoln CVN-72` + SAE vs. Hormuz / Bandar Abbás / S-300 / rafinérie / IRGC lodě)
  - **Obrana Ukrajiny — Ruské rafinérie v týlu (Současnost)** (`ukraine-deep-strike`, Charkov / Dnipro / Čuhujiv vs. Novošachtinsk, Liski, Kamensk, S-400, Millerovo, Baltimor)
  - **Obrana NATO — CZ & PL vs. RU / SK / HU (F-35A)** (`nato-east-front`, Ostrava, Brno, Náměšť, Čáslav, Krakov, Katovice vs. Sliač, Malacky, Slovnaft, Žilina Iskander, Tatry S-400, Pápa, Százhalombatta)
  - **Obrana Tchaj-wanu — Jih & Východ vs. Invaze ČLR (F-35A)** (`taiwan-defense`, Hualien Chiashan, Taitung, Tainan, Kaohsiung, Pingtung + `USS Ronald Reagan CVN-76` vs. obsazený sever Tchaj-pej/Taoyuan/Hsinchu, HQ-9 a invazní flotila u Keelungu a Tamsui)
- [x] **Parní katapult a záchytná lana (3-wire)** na letadlových lodích `CV-61`, `CVN-72` a `CVN-76` (`src/physics/fdm.ts`).
- [x] **Procedurální WebAudio bojové zvuky** (`src/audio/combatAudio.ts`): RWR lock/launch tóny, odpal raket, shoz bomb, 20mm Vulcan, chaff/flares, exploze a zásahový signál.
