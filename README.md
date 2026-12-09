# Pit Wall — 2026 F1 race engineer simulator

A strategy simulator for learning F1 race engineering. You run one car on the pit wall. You choose when to box and which tyres to fit, set the driver's pace, ERS and defending modes, and react to Safety Cars, undercuts and traffic. There is no driving; the aim is to understand strategy.

Current event: **2026 Australian GP, Albert Park** (58 laps, C3/C4/C5), calibrated against the real race's timing and GPS data from [OpenF1](https://openf1.org).

Two scenarios:
- **Replay the real 2026 race**: real qualifying grid, the real VSCs (laps 12, 18 and 34), retirements (HAD, BOT, ALO, STR) and DNSs (PIA, HUL). The AI runs every other car, and you make the calls for yours.
- **Random race**: random Safety Cars, VSCs and failures, with either the real grid or a simulated one.

```bash
npm install
npm run dev                          # open http://localhost:5173
npm run race 42                      # headless race with seed 42, printed to the terminal
npx tsx scripts/compare.ts 60        # 60 random races from the real grid vs the real race statistics
npx tsx scripts/replay-real.ts 40    # 40 replays of the real-race scenario vs the real result
npx tsx scripts/estimate-test.ts 8   # accuracy of the rival tyre estimates vs the hidden truth
npx tsx scripts/incidents-test.ts 60 # per-race rates of contact, damage and penalties
npx tsx scripts/rewind-test.ts       # a race resumed from a lap snapshot matches the original exactly
npx tsx scripts/make-icons.ts        # redraw the app icons in public/
npx tsx scripts/coach-test.ts LEC 3  # learning-mode cards per race; checks learning mode doesn't change the race
```

## Learning mode

Tick **Learning mode** on the setup screen. It works in random races and in the real-race replay.

- **Watching (Autopilot on):** the race pauses when the strategist makes a call for your car and a coach card explains it: the situation in numbers, the options, the call, why, and the general rule behind it.
- **Driving (Autopilot off):** the card asks "What's your call?" first. Then it shows what the strategist would pick and why, and you choose: go with the strategist or with your own call. The card keeps score of how often you matched.

Cards cover pit calls (the window opening, planned stops, Safety Car / VSC stops, covering an undercut, the overcut), pace (fuel, tyres, in- and out-laps, nursing a problem), defending, the battery, and penalties and damage. Most lessons come once per race; pit calls come every time. A race has about 8–12 cards. **Hide card** collapses a card so you can study the screen first; the Auto-pause menu switches each kind on or off.

The coach only reads the race, so a race with learning mode on finishes exactly like the same race with it off (`scripts/coach-test.ts`). The strategist's calls are rules of thumb, not the only right answer; some calls are close and the card says so. In the real-race replay, the stops come from the AI strategist, not each team's real calls.

## iPad and offline

The built site is an installable web app. Open the deployed link once in **Safari** on an iPad, then tap **Share → Add to Home Screen**. It gets its own icon, opens full screen, and works with no connection after that.

- `vite.config.ts` writes `dist/sw.js` at build time: a service worker that saves every file of that build on first visit. Each deploy gets a new cache, picked up the next time the app is opened online. The dev server doesn't register it.
- Between 900 and 1399 px wide (iPad landscape), the race screen switches to a tablet layout: the timing tower on the left, with **Race** (map, radio, car panel), **Analysis** and **Strategy** tabs. Narrower screens (iPad portrait) stack the panels on one scrolling page.
- Touch screens get bigger buttons and menu rows.
- Races aren't saved: if iPadOS closes the app in the background, the race in progress is lost.

## What's on screen

| Panel | What it's for |
|---|---|
| **Timing tower** | Position, interval or gap to the leader, last and best lap (purple = fastest overall, green = personal best), tyre and age, stops, PIT/OUT/OT (Overtake Mode) flags, pending penalties (+5s, DT) and visible front-wing damage (DMG). Click a car to make it the comparison **rival**. |
| **Track map** | Live positions of all 22 cars and the pit lane. **Pit ghost** marks where you'd rejoin if you pitted right now: the point on track that is the current pit-loss behind you. **My mini-sectors** colours the track by your last lap (purple, green or yellow). |
| **Lap times** | Green-flag laps for you and the rival. Shows degradation against fuel burn. |
| **Deg analysis** | The strategist's degradation read. Lap times with the expected fuel burn, track evolution and visible lift-and-coast removed, a fitted line per stint, and the slope in s/lap ±1σ. Filled dots are clean laps; hollow dots are laps in dirty air, which aren't used in the fit. |
| **Race history** | Classic strategy chart: time gained or lost against a reference pace, with SC/VSC laps shaded. |
| **Gap trace vs rival** | The interval at every timing loop over the last 4 laps, plus average gain or loss per mini-sector. This shows where you lose time (dirty air in fast corners) and where you gain it (tow and Overtake Mode on the straights). |
| **Mini-sectors** | Last lap and best times for 17 mini-sectors and 3 sectors, compared with the rival. |
| **Tyre stints** | Every car's stints in race order. |
| **Car telemetry** | Carcass and surface temperature and wear for all four tyres (blue = cold, green = in the window, red = overheating). Also the estimated tyre cost in s/lap split into compound, wear and temperature, the limiting axle, battery state of charge, fuel against target, and the physical gaps to the cars ahead and behind (free air or dirty air). |
| **Penalties & damage** (car panel) | Time penalties still to serve, and whether the gap to the car behind covers them if you don't stop again. Also drive-through deadlines, track-limits strikes, front-wing and floor damage with their cost per lap, and any mechanical problem with its failure risk per lap and your chance of reaching the flag in each pace mode. |
| **Controls** | Pace: Push / Race / Manage / Lift & coast. ERS: Driver (auto) / Harvest / Balanced / Attack. Defend on/off. **Box**: pick a tyre set. Before pit entry (T14) it boxes this lap; after that it carries to the next lap. You can cancel with "stay out". |
| **Strategy → Pit window** | Box at the end of lap N, for the next 10 laps: where you'd rejoin, who you'd rejoin next to, and whether it's traffic or free air. Also shows free-air pace on the current tyres against fresh ones, which is your undercut power per lap. Rivals are projected from the estimate of their tyres (see below). |
| **Strategy → Box now?** | Cars that are currently one pit-loss behind you on the road, including lapped cars, and their tyres. |
| **Strategy → Undercut** | A matrix of your stop lap against the rival's stop lap, giving the gap once both have stopped. Below the diagonal is the undercut, above it the overcut. |
| **Strategy → What-if sim** | Monte Carlo. From the current race state it replays the rest of the race N times per option. Options are different pit laps and compounds, optional second stops, and the AI's own choice. You get the average finishing position, the position distribution and the gap to the winner. Seeds are the same across options so the comparison is fair. Incidents can be switched off to isolate pace effects. |
| **Rival tyres** | Each rival's compound, age and compounds used. Also their **estimated** deg rate and tyre life left (with a range and a confidence level), and whether they still have to stop. "Reveal true values" shows the hidden truth for a debrief. |
| **Radio** | Driver and engineer messages (overheating, cold tyres, clipping, fuel, Overtake Mode, mistakes), race control, pit stops and passes. |

**Rewind and branch.** The sim keeps a copy of the race at the start of every lap. **Rewind** (top bar) takes you back 1 or 5 laps, to the start, or to any lap you pick. The race so far is kept as a branch (A, B, C… up to 8), and you carry on in a new one. The random state is restored too, so the same calls give exactly the same race. Crashes, failures and penalties are rolled the same way in every branch; driver lap-to-lap noise can differ once your calls change the race. **Branches → Compare** shows each branch's result, your strategy, a note you can write ("boxed L14 for hards"), the time gained or lost against a reference branch lap by lap, and your position. You can go back and continue any branch.

In the pit-stop controls, you can tick "change front wing" to fit a new nose at the stop, and "Serve drive-through" sends the car through the pit lane.

Other tools: speeds from 1× to 64×; auto-pause on SC/VSC, on rival stops within ±2 places, every lap before pit entry, or when your car gets a penalty or damage; buttons to trigger an SC or VSC for scenario testing; an "Inject…" menu that gives your car a penalty, damage or a gearbox problem; seeded races (same seed and same calls give the same race); an optional teammate to control; and an autopilot that lets the AI strategist drive so you can watch.

## The model

The race runs as an event loop over **17 mini-sectors per lap**. Each car's time through a mini-sector is computed when it enters, from these parts:

- **Base pace**: reference lap × (car + driver offset).
- **Fuel**: 0.031 s/lap per kg. About 70 kg at the start, burn depends on mode, and SC/VSC saves fuel. Cars start slightly under-fuelled, so the fuel delta becomes something to decide on.
- **Tyres** (`src/sim/tyres.ts`):
  - Per corner, a carcass temperature (lag of about 45 s) and a surface temperature (about 5 s).
  - Heat comes from pace mode, corner type, corner direction (right-handers load the left tyres), dirty air (mostly the fronts), fuel load and track temperature. Tyres cool under SC/VSC and in the pit lane.
  - Each compound has a working window: Soft 85–105 °C, Medium 92–112 °C, Hard 97–118 °C. Below it the tyre loses grip, which gives out-lap and restart warm-up costs; hards on a cool day suffer most. Above it the tyre loses grip and wears faster, which is thermal degradation.
  - Wear gives linear degradation plus a cliff above about 80%. Past 100% there is a growing chance of a puncture.
  - Tyres leave the blankets at 70 °C.
- **2026 power unit**: a 4 MJ battery window. ERS modes trade lap time for charge. **Overtake Mode** (within 1 s of the car ahead at the line, from lap 3 and two laps after a restart) gives a big gain on the straights and costs extra energy. An empty battery means **clipping**: you lose time on every straight until it recharges. Active aero is used by everyone in the same way, so it isn't a strategic lever.
- **Dirty air and tow**: following within about 2 s costs time in aero-sensitive corners and heats the front tyres. Within about 1.5 s you gain on the straights.
- **Traffic and overtaking**: a car can't go through the car in front. It is held to a minimum gap and builds up "pressure" (how much faster it wanted to be). In the passing zones (T1, T3, the T9–10 chicane and T11) a pass is a probability that depends on that pressure, Overtake Mode, racecraft, whether the defender is defending, and the defender's battery. Lapped cars get blue flags.
- **Pit stops**: lane time (about 17 s more than racing past, giving roughly 19–20 s total loss under green and about 11 s under SC), crew stationary time (mean and spread per team, with a 3% chance of a slow stop), and **double-stack queueing** when teammates pit on the same lap.
- **SC/VSC**: from crashes and mechanical failures (Albert Park is SC-prone) or triggered by hand. Under a VSC everyone runs a delta. Under an SC the field bunches up behind the leader, tyres cool, and the race restarts at the line.
- **Penalties** (`src/sim/stewards.ts`):
  - **Time penalties (5 s or 10 s)** are served at your next stop: the car sits stationary for the penalty before the crew can work on it. If you don't stop again, the time is added at the flag, and the finishing order accounts for it.
  - **Drive-throughs** cost about 17 s. They must be served within 3 laps, can't be taken under SC/VSC, and can't be combined with a stop. An unserved one means a black flag; one given in the last 3 laps becomes +20 s.
  - **Track limits**: black-and-white flag on the 3rd offence, 5 s on the 4th, then another 5 s every 3 offences. Pushing, hot or worn tyres, and wing damage make offences more likely.
  - **Where penalties come from**: causing a collision (5 s, 10 s or a drive-through), moving under braking when defending (5 s), unsafe release (likelier when another car is arriving in the pit lane), pit-lane speeding and jump starts.
- **Contact and damage**:
  - Closely fought moves can end in contact, especially on lap 1, when pushing, or against a defending car. The attacker usually damages its front wing; the other car may get a puncture or floor damage. In random races a heavy hit can retire the car and cause an SC/VSC.
  - Kerb strikes and mistakes occasionally damage the floor or wing. Debris after a crash can cause punctures.
  - **Front-wing damage** costs time in the corners and wears the front tyres faster. It can be fixed with a nose change at a stop (+5.5–9 s), and it is visible to everyone.
  - **Floor damage** can't be fixed, and rivals can't see it.
- **Mechanical problems** (gearbox, hydraulics, ERS cooling …): these cost time each lap and carry a per-lap chance of failure that depends on pace mode. Push is about 1.8×, Manage 0.55× and Lift & coast 0.3×. Nursing the car to the flag is a trade-off you make. AI cars manage theirs.
- The AI handles all of this:
  - It serves drive-throughs straight away.
  - It boxes at once for heavy wing damage. It changes a moderately damaged wing at a stop when the time the wing costs over the rest of the race is more than the time a nose change takes.
  - It manages a car with a mechanical problem.
- Rates are estimates (`npx tsx scripts/incidents-test.ts 60`). A realistic random race averages about 1.8 contacts, 1.3 penalties and about 1 front-wing change. Set "Contact, damage & penalties" to Off for a clean strategy study. In the real-race replay, rival cars can still get penalties and damage, but they can't retire beyond the real retirements.
- **Noise**: lap-to-lap consistency per driver, small mistakes, flat spots, and lap-1 incidents.
- **AI strategists**: each AI car starts with a plan (mostly M→H one-stops, with H→M and soft-start two-stops mixed in). They box when the plan says, cover undercuts from the car behind, take cheap stops under SC/VSC, respond to tyre wear and the two-compound rule, and manage fuel, tyres and ERS.

### Hidden information

As on a real pit wall, you only know your own team's cars exactly. You can't see a rival's tyre wear, fuel or battery. You see what a real team can: public timing (lap times, compound, stint length, gaps) and GPS speed traces, which show when a driver is lifting and coasting or managing.

How a rival's tyres are estimated (`src/sim/estimate.ts`):
1. **Pick clean laps.** Only green-flag laps count. The start, in-laps, out-laps, SC/VSC laps, the two laps after a restart, hard-tyre warm-up laps and obvious mistakes are dropped. Laps in dirty air (within 1.5 s of the car ahead) are shown but not used in the fit.
2. **Correct the lap times.** Remove the expected fuel burn, the track evolution and the pace cost of the visible pace mode.
3. **Fit the stint.** A straight line against tyre age gives a deg slope with a standard error. It is combined with a prior: the compound's usual deg at this track, ±30%, standing in for practice long runs and Pirelli data.
4. **Convert to wear and life.** The slope relative to the compound's usual deg gives a wear-rate multiplier. That gives estimated wear and laps of life left, as a ±1σ range.

These estimates feed the pit window, the undercut matrix and the what-if sim. In each Monte Carlo run, each rival's wear is drawn from its estimate, so the spread of outcomes includes what you don't know. A "true rival state (cheat)" checkbox turns this off for comparison. In practice, hard-tyre deg (~0.03 s/lap) is small next to ~0.3 s of lap-to-lap noise. It takes 10+ clean laps to read it, and a car stuck in traffic can't be read at all.

Accuracy check (`npx tsx scripts/estimate-test.ts 8`, all cars at 7 points in each of 8 races):
- Median error in life left is about 3 laps.
- The ±1σ range (plus a small margin) contains the true value about 95% of the time.
- Wear bias is −0.01.

### Calibration against the real 2026 Australian GP

The calibration is reproducible. `scripts/openf1/fetch.sh` downloads the data; `scripts/openf1/build_track.py` and `scripts/openf1/fit_pace.py` derive the numbers.

| What | How | Result |
|---|---|---|
| Track map, mini-sectors, sector splits | Russell's lap 39 GPS and speed trace, integrated along the lap | 16 mini-sectors placed at real braking points and corners; S1/S2/S3 = 29.1/17.7/36.0 s, matching the official split |
| Pit lane | Leclerc's stop on lap 25: GPS path, lane time, in-lap and out-lap | Entry after T14, box before the line, exit before T1. Green-flag loss ≈ 19.9 s, and the sim gives 19.9–20.0 s |
| Fuel burn + track evolution | Least-squares fit over about 700 green-flag laps: lap ~ driver + lap + compound + compound×tyre age | About −0.033 s/lap across the race, most of the evolution in the first ~15 laps |
| Tyre degradation | Same fit, plus stint lengths actually run | Hard ≈ +0.03 s/lap of tyre age, Soft ≈ +0.07, Medium in between. Hards lasted 47 laps and Softs 25 with no cliff |
| Team and driver race pace | Fit coefficients, then tuned so the simulated "fast-half median lap" per team matches the real one | e.g. Mercedes 82.87 (real 82.86–82.87), Ferrari 83.00 (82.68–82.97), McLaren 83.10 (82.95), Haas 84.55 (84.47–84.82), Cadillac 87.22 (87.05–87.66) |
| Lap 1, VSC laps | Real lap times | Lap 1 ≈ 93 s for the leaders; VSC laps ≈ 115–126 s |
| Grid, VSCs, retirements | Qualifying result and race control messages | Used in the "real race" scenario |

Check: in 40 replays of the real scenario, the median winning time is 4982 s (real 4987 s), and the median finishing positions match the real top 16 almost exactly. Russell and Antonelli finish 1–2, then Leclerc, Hamilton, Norris and Verstappen.

### What's still estimated

All numbers live in plain data files:

- **Tyre temperatures and working windows**, the **ERS/battery model** and **dirty air**: no public data exists for these. They are physically plausible, not measured.
- **Contact, damage and penalty rates**, and the lap-time cost of damage.
- **Overtaking probabilities**, **driver consistency and error rates**, **pit crew times** (real stop times of 2.2–3.3 s are consistent with them), and **random incident rates**.
- **Compound pace offsets** (S 0 / M +0.35 / H +0.55 s). The real-data fit can't separate them cleanly from the early-race traffic and fuel load.

Files:
- `src/sim/data/australia.ts`: track metadata (passing zones, pit loss, fuel effect, evolution, real-race events).
- `src/sim/data/australia.geo.ts`: generated geometry and timing. Regenerate it; don't edit by hand.
- `src/sim/data/grid2026.ts`: team and driver pace, crews, reliability.
- `src/sim/tyres.ts`: compounds.
- Constants at the top of `src/sim/engine.ts`.

## Code layout

```
src/sim/        pure TypeScript simulation (no UI); runs headless and in a Web Worker
  engine.ts     event loop, segment physics, traffic, pits, flags, queries
  tyres.ts      tyre thermal + wear model
  ai.ts         AI strategists
  predict.ts    free-air projections, pit window, undercut matrix, rejoin ghost
  estimate.ts   what the pit wall can know about rivals: deg fit from lap times, estimated tyre state
  stewards.ts   penalties, contact, damage, mechanical problems
  whatif.ts     Monte Carlo runner (+ whatif.worker.ts)
  track.ts      track derivation and map geometry
  data/         track and grid data
src/ui/         React UI
scripts/        headless race, calibration comparisons, smoke test
scripts/openf1/ data download + track/pace calibration (Python, no dependencies)
data/openf1/    downloaded OpenF1 JSON (2026 AUS race + qualifying)
```

To add a track: download that event's OpenF1 data, generate its geometry with a copy of `build_track.py` (set the session keys, reference lap and mini-sector boundaries), write a `TrackDef` like `australia.ts`, and register it in `track.ts`.
