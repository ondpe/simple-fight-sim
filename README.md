# F-15 Strike Eagle Sim (3D)

Prohlížečový 3D bojový letecký simulátor kombinující:
- **Jednoduchý 3D model reálného světa a on-the-fly streaming** z [prague-flight-sim](https://github.com/ondpe/prague-flight-sim) (Three.js + TypeScript + Vite, AWS Mapzen Terrarium DEM, OpenFreeMap MVT vektorové dlaždice, 3D OSM budovy, reálná letiště, 6-DoF letový model).
- **Bojovou mechaniku, zbraně, hrozby, mise a kampaň** inspirovanou legendární hrou **F-15 Strike Eagle II** (s referencí na open-source port [neuviemeporte/f15se2-ex](https://github.com/neuviemeporte/f15se2-ex), MIT licence — bez jakýchkoli původních proprietárních assetů).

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

## Plán prací

Detailní rozvržení fází najdeš v [`ROADMAP.md`](./ROADMAP.md).

## Vývoj

```bash
npm install
npm run dev
npm run build
```
