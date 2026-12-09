/**
 * Learning-mode coach. At key moments for the user's car it writes a "moment": the situation in numbers, the
 * options, what the AI strategist would pick and why, and the general rule behind it. The UI pauses and shows it.
 *
 * Everything here only reads the race (and its own bookkeeping in st.coach). It never rolls the race RNG, so a
 * race with learning mode on plays out exactly like the same race with it off.
 */
import { modeAdvice, pitAdvice, type ModeAdvice, type PitAdvice, type PitWhy } from './ai';
import { classify, currentLap, expectedPitLoss, OVERTAKE, raceGap } from './engine';
import { pitWindow, projectCar } from './predict';
import { MECH_MODE, WING_CHANGE, pendingTime } from './stewards';
import { getTrack } from './track';
import { COMPOUNDS, MODE, maxWear } from './tyres';
import type { CarState, CoachMoment, CoachOption, Compound, SimState } from './types';

const f1 = (x: number) => x.toFixed(1);
const name = (k: Compound) => COMPOUNDS[k].name;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const flagName = (st: SimState) => (st.flag === 'sc' ? 'Safety Car' : 'VSC');

function active(st: SimState, c: CarState) {
  return !!st.cfg.learning && !st.headless && c.human && c.status === 'running';
}

function add(st: SimState, m: Omit<CoachMoment, 'decided'>, decided: boolean) {
  if (st.coach.seen[m.id]) return;
  st.coach.seen[m.id] = true;
  st.coach.moments.push({ ...m, decided });
}

/** true the first time a topic comes up in this race (once-per-race lessons) */
function firstTime(st: SimState, topic: string) {
  if (st.coach.seen[topic]) return false;
  st.coach.seen[topic] = true;
  return true;
}

// ---------------------------------------------------------------------------------------------
// shared numbers

interface Ctx {
  lap: number;
  laps: number;
  remaining: number;
  pos: number;
  ahead: { c: CarState; gap: number } | null;
  behind: { c: CarState; gap: number } | null;
  wear: number;
  lifeLeft: number;
  loss: number;
  next: { lap: number; compound: Compound } | undefined;
  used: Compound[];
}

function context(st: SimState, c: CarState): Ctx {
  const tr = getTrack(st.cfg.trackId);
  const lap = currentLap(st, c);
  const order = classify(st);
  const i = order.indexOf(c.idx);
  const near = (j: number, behind: boolean) => {
    const o = st.cars[order[j]];
    if (!o || o.status !== 'running') return null;
    const g = behind ? raceGap(st, c, o) : raceGap(st, o, c);
    return g.laps === 0 ? { c: o, gap: g.gap } : null;
  };
  const wear = maxWear(c.tyres);
  return {
    lap,
    laps: tr.laps,
    remaining: tr.laps - lap,
    pos: i + 1,
    ahead: near(i - 1, false),
    behind: near(i + 1, true),
    wear,
    lifeLeft: Math.max(0, Math.round((1 - wear) * COMPOUNDS[c.tyres.compound].life)),
    loss: expectedPitLoss(st, c),
    next: c.ai.stops[c.ai.doneStops],
    used: [...new Set(c.stints.map((s) => s.compound))],
  };
}

function baseFacts(c: CarState, x: Ctx): string[] {
  const out = [`Lap ${x.lap}/${x.laps}, ${x.remaining} to go. ${c.driver} is P${x.pos}.`];
  const gaps = [x.ahead ? `${x.ahead.c.driver} ${f1(x.ahead.gap)} s ahead` : null, x.behind ? `${x.behind.c.driver} ${f1(x.behind.gap)} s behind` : null].filter(Boolean);
  if (gaps.length) out.push(`Gaps: ${gaps.join(', ')}.`);
  out.push(`Tyres: ${name(c.tyres.compound)}s, ${c.tyres.age} laps old, ${pct(x.wear)} worn (about ${x.lifeLeft} laps of life left).`);
  return out;
}

/** time per lap fresh tyres would gain over the current ones, after the out-lap */
function freshGain(st: SimState, c: CarState, comp: Compound) {
  const stay = projectCar(st, c, 4);
  const fresh = projectCar(st, c, 5, 1, comp).slice(2);
  return stay[2] - fresh[0];
}

function planText(x: Ctx) {
  return x.next ? `Strategist's plan: stop on lap ${x.next.lap} for ${name(x.next.compound)}s.` : 'Strategist\'s plan: no more stops.';
}

// ---------------------------------------------------------------------------------------------
// pit calls: at the decision point before pit entry

const PIT_TITLE: Record<PitWhy, (st: SimState, c: CarState) => string> = {
  planned: () => 'Pit window: box this lap?',
  'neutral-cheap': (st) => `${flagName(st)}: take the cheap stop?`,
  'neutral-opportunistic': (st) => `${flagName(st)}: an extra stop for fresh tyres?`,
  'undercut-cover': () => 'A rival behind has boxed: cover the undercut?',
  'tyres-finished': () => 'The tyres are finished: box now?',
  mandatory: () => 'You still need to use a second compound',
  wing: () => 'Front wing damage: box for a new nose?',
  'wing-heavy': () => 'Heavy front wing damage: box for a new nose?',
  script: () => 'Pit call',
};

const PIT_PRINCIPLE: Record<PitWhy, string> = {
  planned:
    'At a low-degradation track the stop is about track position, not tyre life: go when you can rejoin in clean air and before the cars behind can undercut you.',
  'neutral-cheap':
    'Under a Safety Car or VSC everyone slows down, so a stop costs less than under green: about half under a full Safety Car, a smaller saving under a VSC. If you were going to stop in the next dozen laps anyway, take it now.',
  'neutral-opportunistic':
    'With no stop left to make, a cheap stop under a neutralisation can still pay: fresh tyres for the last stint gain more than the reduced pit loss.',
  'undercut-cover':
    'When a close rival stops first, their fresh tyres gain time on you every lap. Respond on the next lap, or they come out ahead once you stop.',
  'tyres-finished': 'Past the end of a tyre\'s life, lap times collapse and the puncture risk climbs fast. No strategy survives that; box.',
  mandatory: 'In a dry race every car must use two different compounds. Miss it and the result is thrown out.',
  wing:
    'Fix damage when what it costs over the laps until your planned stop is more than the time to change the nose (about 7 s).',
  'wing-heavy': 'Heavy wing damage costs seconds a lap. Fix it now, whatever the plan said.',
  script: '',
};

function pitWhyText(st: SimState, c: CarState, why: PitWhy, x: Ctx, comp: Compound, gain: number): string[] {
  const out: string[] = [];
  switch (why) {
    case 'planned':
      out.push(`This is the lap the strategist planned for the stop, and the switch to ${name(comp)}s means the tyres will make the flag.`);
      if (x.behind && x.behind.gap < 3) out.push(`${x.behind.c.driver} is only ${f1(x.behind.gap)} s behind. Wait much longer and they can stop first and undercut you.`);
      break;
    case 'neutral-cheap':
      out.push(`A stop costs about ${f1(x.loss)} s now instead of about ${f1(expectedPitLoss(st, c, 'green'))} s under green.`);
      if (x.next) out.push(`The planned stop was on lap ${x.next.lap}, only ${Math.max(0, x.next.lap - x.lap)} laps away, so you lose almost nothing by making it early.`);
      break;
    case 'neutral-opportunistic':
      out.push(`No stop is planned, but the tyres are ${pct(x.wear)} worn with ${x.remaining} laps left. Fresh ${name(comp)}s are worth about ${f1(Math.max(0, gain))} s a lap.`);
      out.push(`Over ${x.remaining} laps that can beat the ${f1(x.loss)} s stop, and the cars around you may not take the chance.`);
      break;
    case 'undercut-cover':
      out.push(`A car that was close behind boxed last lap. Fresh tyres are worth about ${f1(Math.max(0, gain))} s a lap, and they're already on them.`);
      out.push('Boxing now limits them to one lap of advantage instead of several.');
      break;
    case 'tyres-finished':
      out.push(`The tyres are ${pct(x.wear)} worn: lap times will now fall away fast and a puncture becomes likely.`);
      break;
    case 'mandatory':
      out.push(`${c.driver} has only used ${x.used.map(name).join(' and ')}. With ${x.remaining} laps left, this is the last sensible chance.`);
      break;
    case 'wing':
    case 'wing-heavy':
      out.push(`The damaged wing costs about ${f1(c.damage.wing)} s a lap. Over the ${x.next ? `${Math.max(0, x.next.lap - x.lap)} laps to the planned stop` : `${x.remaining} laps left`} that adds up to more than an extra stop.`);
      break;
    default:
      break;
  }
  return out;
}

function pitOptions(st: SimState, c: CarState, x: Ctx, setId: number | undefined, comp: Compound): CoachOption[] {
  const row = pitWindow(st, c.idx, 1)[0];
  const rejoin = row ? `rejoin about P${row.pos}${row.ahead ? `, ${f1(row.ahead.gap)} s behind ${row.ahead.driver}` : ''}${row.traffic ? ' (in traffic)' : ' (clean air)'}` : '';
  return [
    { key: setId !== undefined ? `box:${setId}` : 'box', label: `Box this lap for ${name(comp)}s`, detail: `About ${f1(x.loss + pendingTime(c))} s in the pit lane; ${rejoin}.` },
    { key: 'stay', label: 'Stay out', detail: `Keep P${x.pos} on ${c.tyres.age}-lap ${name(c.tyres.compound)}s.` },
  ];
}

/** Called at the decision point before pit entry, after the autopilot (if on) has made its call. */
export function coachPitPoint(st: SimState, c: CarState, decided: PitAdvice | null) {
  if (!active(st, c)) return;
  const auto = st.cfg.playerAutopilot;
  if (!auto && c.pitRequest) return; // you've already made the call
  const x = context(st, c);
  if (x.remaining < 1) return;
  const adv: PitAdvice = auto ? (decided ?? { box: false, why: null }) : pitAdvice(st, c, (p) => p >= 0.5);
  const neutral = st.flag !== 'green';

  // 1) the strategist would box now
  if (adv.box && adv.why) {
    const comp = adv.compound ?? c.tyres.compound;
    const gain = freshGain(st, c, comp);
    const facts = [...baseFacts(c, x), `Pit loss right now: ${f1(x.loss)} s.${neutral ? ` (Cheap: the field is slowed by the ${flagName(st)}.)` : ''}`];
    facts.push(`Fresh ${name(comp)}s would be about ${f1(Math.max(0, gain))} s a lap faster than these tyres.`);
    facts.push(planText(x));
    if (pendingTime(c)) facts.push(`A ${pendingTime(c)} s penalty will be served in this stop.`);
    add(
      st,
      {
        // one card per reason per stint, so staying out against the advice doesn't bring it back every lap
        id: adv.why.startsWith('neutral') && st.neutral ? `neutral-${Math.round(st.neutral.deployAt)}` : `pit-${adv.why}-${c.pitStops}`,
        kind: 'pit',
        car: c.idx,
        lap: x.lap,
        title: PIT_TITLE[adv.why](st, c),
        situation: facts,
        options: pitOptions(st, c, x, adv.setId, comp),
        pick: adv.setId !== undefined ? `box:${adv.setId}` : 'box',
        why: pitWhyText(st, c, adv.why, x, comp, gain),
        principle: PIT_PRINCIPLE[adv.why],
      },
      auto,
    );
    // the wing is covered by this card: don't raise it again as a separate problem at the line
    if (adv.why === 'wing' || adv.why === 'wing-heavy') {
      const t = st.coach.trouble[c.idx] ?? { pens: c.penalties.length, wing: 0, floor: c.damage.floor, mech: !!c.damage.mech };
      st.coach.trouble[c.idx] = { ...t, wing: c.damage.wing };
    }
    return;
  }

  // 2) a Safety Car / VSC is out but the strategist stays out
  if (neutral && st.neutral && x.remaining > 1) {
    const id = `neutral-${Math.round(st.neutral.deployAt)}`;
    if (!st.coach.seen[id]) {
      const why: string[] = [];
      if (c.tyres.stintLaps < 8) why.push(`${c.driver} only stopped ${c.tyres.stintLaps} laps ago. Another stop would be an extra stop, not a cheaper version of one you need.`);
      else if (x.next && x.next.lap - x.lap > 14) {
        const lifeNext = Math.round(COMPOUNDS[x.next.compound].life * 0.95);
        if (lifeNext >= x.remaining) {
          const row = pitWindow(st, c.idx, 1)[0];
          why.push(`This one is close. ${name(x.next.compound)}s could last the ${x.remaining} laps from here (about ${lifeNext} laps of life), so boxing is a real option.`);
          why.push(`The strategist's rule is to take a cheap stop only within about 14 laps of the planned one (lap ${x.next.lap}). Earlier than that it keeps P${x.pos}${row ? ` instead of dropping to about P${row.pos}` : ''} and stays free to use a later Safety Car.`);
          why.push('The case for boxing: the cars you\'d drop behind still have to stop, so the places can come back later, and you\'d save several seconds over a green-flag stop.');
        } else why.push(`The planned stop is still ${x.next.lap - x.lap} laps away. Stopping now means ${x.remaining} laps on the next set, more than ${name(x.next.compound)}s last (about ${lifeNext} laps): you'd need another stop.`);
      }
      else if (x.remaining <= 3) why.push(`Only ${x.remaining} laps left: fresh tyres can't win back even a cheap stop in that time.`);
      else if (!x.next && x.wear <= 0.4) why.push(`No stop is planned and the tyres are only ${pct(x.wear)} worn: they'll make the flag, so track position is worth more.`);
      else why.push(`The team plays it safe here: with no stop needed, keeping track position is worth more than fresh tyres.`);
      why.push(`Cars that do stop will drop behind you, and they'll be faster later. Expect to defend at the restart.`);
      const comp = x.next?.compound ?? (c.tyres.compound === 'H' ? 'M' : 'H');
      add(
        st,
        {
          id,
          kind: 'pit',
          car: c.idx,
          lap: x.lap,
          title: `${flagName(st)}: box or stay out?`,
          situation: [...baseFacts(c, x), `Pit loss right now: ${f1(x.loss)} s (about ${f1(expectedPitLoss(st, c, 'green'))} s under green).`, planText(x)],
          options: pitOptions(st, c, x, undefined, comp),
          pick: 'stay',
          why,
          principle: `A cheap stop is only a bargain if it replaces a stop you'd make anyway. An extra stop still costs about ${f1(x.loss)} s and track position.`,
        },
        auto,
      );
      return;
    }
  }

  // 3) a close rival boxed last lap
  // only while a stop is still to come: once you've stopped, rivals stopping is just them catching up on theirs
  if (!neutral && x.next) {
    for (const o of st.cars) {
      if (o === c || o.status !== 'running' || o.lastPitLap !== x.lap - 1) continue;
      const g = raceGap(st, c, o);
      if (g.laps !== 0 || Math.abs(g.gap) > 25) continue;
      const myRec = c.laps[x.lap - 3];
      const oRec = o.laps[x.lap - 3];
      if (!myRec || !oRec || Math.abs(oRec.pos - myRec.pos) > 2) continue;
      const wasBehind = oRec.pos > myRec.pos;
      if (Math.abs(oRec.gap - myRec.gap) > (wasBehind ? 6 : 4)) continue;
      // the overcut lesson once per race; undercut threats each time
      if (!wasBehind && !firstTime(st, 'topic-overcut')) continue;
      const comp = x.next?.compound ?? (c.tyres.compound === 'H' ? 'M' : 'H');
      const gain = freshGain(st, c, comp);
      const gapBefore = Math.abs(oRec.gap - myRec.gap);
      const facts = [...baseFacts(c, x), `${o.driver} boxed at the end of lap ${x.lap - 1} for ${name(o.tyres.compound)}s. Before the stop they were ${f1(gapBefore)} s ${wasBehind ? 'behind' : 'ahead'}.`, `Fresh tyres are worth about ${f1(Math.max(0, gain))} s a lap here.`, planText(x)];
      if (wasBehind) {
        const why: string[] = [];
        if (x.next && x.next.lap - x.lap > 7) why.push(`Your planned stop is ${x.next.lap - x.lap} laps away. Covering now would make the last stint ${x.remaining} laps long, which these tyres may not manage.`);
        else why.push(`The strategist judges the gap safe: ${o.driver} needs roughly ${f1(gapBefore / Math.max(0.1, gain))} laps on fresh tyres to make up ${f1(gapBefore)} s, and you'll stop before then.`);
        why.push('Not covering keeps you in clean air on known tyres; the risk is coming out behind if their out-lap is strong.');
        add(
          st,
          {
            id: `rival-${o.idx}-${x.lap}`,
            kind: 'pit',
            car: c.idx,
            lap: x.lap,
            title: `${o.driver} has boxed: cover the undercut?`,
            situation: facts,
            options: pitOptions(st, c, x, undefined, comp),
            pick: 'stay',
            why,
            principle: 'You don\'t have to cover every stop. The undercut works when (fresh-tyre gain × laps before you stop) is bigger than the gap; if it isn\'t, stay out.',
          },
          auto,
        );
      } else {
        add(
          st,
          {
            id: `rival-${o.idx}-${x.lap}`,
            kind: 'pit',
            car: c.idx,
            lap: x.lap,
            title: `${o.driver} (ahead) has boxed: overcut chance`,
            situation: facts,
            options: pitOptions(st, c, x, undefined, comp),
            pick: 'stay',
            why: [
              `With ${o.driver} in the pits you have clean air. Their out-lap on cold tyres is slow, so a couple of fast laps now can put you ahead when you stop.`,
              x.wear > 0.6 ? `The catch: your tyres are ${pct(x.wear)} worn, so the overcut only works for a lap or two.` : `Your tyres still have life in them (${pct(x.wear)} worn), which is what makes an overcut possible.`,
            ],
            principle: 'The overcut: stay out while a rival stops, use the clean air, and stop a lap or two later. It works when your old tyres are still quick or the rival rejoins in traffic.',
          },
          auto,
        );
      }
      return;
    }
  }

  // 4) the pit window is about to open
  if (x.next && x.next.lap - x.lap === 3 && !neutral) {
    const rows = pitWindow(st, c.idx, 4, x.next.compound);
    add(
      st,
      {
        id: `window-${x.next.lap}-${c.ai.doneStops}`,
        kind: 'pit',
        car: c.idx,
        lap: x.lap,
        title: 'The pit window opens soon',
        situation: [
          ...baseFacts(c, x),
          planText(x),
          ...rows.map((r) => `Box end of lap ${r.stopLap} → rejoin P${r.pos}${r.ahead ? ` behind ${r.ahead.driver} (${f1(r.ahead.gap)} s)` : ''}${r.traffic ? ', in traffic' : ', clean air'}.`),
        ],
        options: [],
        pick: null,
        why: [
          'Before the window, a strategist checks where the car would rejoin and who could undercut it.',
          x.behind && x.behind.gap < 3 ? `${x.behind.c.driver} is within ${f1(x.behind.gap)} s: if they box first, be ready to respond the next lap.` : 'Nobody is close enough behind to undercut easily, so there\'s freedom to pick the lap with the cleanest rejoin.',
          'Look at the Strategy → Pit window tab for the full table.',
        ],
        principle: 'Plan the stop before you need it: know the pit loss, the rejoin gap, and the cars that can undercut you.',
      },
      false,
    );
  }
}

// ---------------------------------------------------------------------------------------------
// pace, battery, defending and problems: at the line

const ERS_LABEL = { harvest: 'Harvest', balanced: 'Balanced', attack: 'Attack', auto: 'Driver (auto)' } as const;

function paceOptions(): CoachOption[] {
  return [
    { key: 'push', label: 'Push', detail: `About ${f1(-MODE.push.dt)} s a lap faster, ${Math.round((MODE.push.wear - 1) * 100)}% more tyre wear, more mistakes.` },
    { key: 'race', label: 'Race', detail: 'Normal race pace.' },
    { key: 'manage', label: 'Manage', detail: `About ${f1(MODE.manage.dt)} s a lap slower, ${Math.round((1 - MODE.manage.wear) * 100)}% less tyre wear, saves a little fuel.` },
    { key: 'conserve', label: 'Lift & coast', detail: `About ${f1(MODE.conserve.dt)} s a lap slower, saves ${Math.round((1 - MODE.conserve.fuel) * 100)}% fuel and the most tyre.` },
  ];
}

function paceMoment(st: SimState, c: CarState, a: ModeAdvice, x: Ctx): Omit<CoachMoment, 'decided'> | null {
  const facts = [...baseFacts(c, x), `Fuel: ${a.fuelMargin >= 0 ? '+' : ''}${f1(a.fuelMargin)} kg against what's needed to finish.`];
  const base = { kind: 'pace' as const, car: c.idx, lap: x.lap, options: paceOptions(), pick: a.pace };
  switch (a.paceWhy) {
    case 'fuel-critical':
    case 'fuel-tight':
      return {
        ...base,
        id: `pace-${a.paceWhy}`,
        title: a.paceWhy === 'fuel-critical' ? 'Fuel is short: lift and coast' : 'Fuel is tight: manage the pace',
        situation: facts,
        why: [`The car is ${f1(Math.abs(a.fuelMargin))} kg ${a.fuelMargin < 0 ? 'short of' : 'only just above'} the fuel needed for ${x.remaining} more laps.`, 'Lifting off early before braking zones saves fuel for a small loss of lap time.'],
        principle: 'Running out of fuel means not finishing. Teams start light on purpose (it\'s faster) and manage the shortfall with lift-and-coast.',
      };
    case 'tyres':
      return {
        ...base,
        id: 'pace-tyres',
        title: 'The tyres won\'t make the stint: manage them',
        situation: [...facts, `At race pace the ${name(c.tyres.compound)}s would be ${pct(a.wearAtTarget)} worn by lap ${a.targetLap}${a.targetLap === x.laps ? ' (the flag)' : ' (the planned stop)'}.`],
        why: ['Over 100% the tyre falls off a cliff. Managing costs a few tenths a lap but gets the car to the target lap.', `The other way out is an extra stop, which costs about ${f1(expectedPitLoss(st, c, 'green'))} s: far more than managing.`],
        principle: 'Manage the tyres when the alternative is an extra stop. A few tenths a lap is cheaper than a stop.',
      };
    case 'in-lap':
      return {
        ...base,
        id: 'pace-in-lap',
        title: 'Boxing this lap: push the in-lap',
        situation: facts,
        why: ['The tyres only need to last one more lap, so there\'s nothing to save.', 'Every tenth on the in-lap counts directly against the cars you\'re racing through the stops.'],
        principle: 'In-laps and out-laps decide undercuts. Push both.',
      };
    case 'out-lap':
      return {
        ...base,
        id: 'pace-out-lap',
        title: 'Fresh tyres: push the out-lap',
        situation: facts,
        why: ['New tyres have lots of grip once they\'re warm, and the rivals are judging the undercut on this lap.', 'Pushing also brings the tyres into their temperature window faster.'],
        principle: 'The out-lap is where an undercut is won or lost.',
      };
    case 'mech':
    case 'mech-high':
    case 'mech-ease':
      return {
        ...base,
        id: `pace-${a.paceWhy}`,
        title: 'Nurse the car home',
        situation: [...facts, `Problem: ${c.damage.mech?.kind}. At race pace there's about a ${pct(a.pFail)} chance it stops the car before the flag.`],
        why: [
          `Slower modes cut the failure risk a lot (Manage to ${Math.round(MECH_MODE.manage * 100)}%, Lift & coast to ${Math.round(MECH_MODE.conserve * 100)}% of the race-pace risk).`,
          'Points for finishing are worth far more than a few tenths a lap.',
        ],
        principle: 'With a car problem, trade lap time for reliability. A DNF scores nothing.',
      };
    case 'normal':
      return {
        ...base,
        id: 'pace-normal',
        title: 'Back to race pace',
        situation: facts,
        why: ['The reason to push or manage has gone: fuel and tyres are on target.', 'Race pace balances lap time against tyre wear and mistakes.'],
        principle: 'Only change pace for a reason: a stop to attack, tyres or fuel to save, or a problem to nurse.',
      };
  }
}

function ersMoment(st: SimState, c: CarState, a: ModeAdvice, x: Ctx): Omit<CoachMoment, 'decided'> | null {
  const facts = [...baseFacts(c, x), `Battery: ${f1(c.soc)} of 4 MJ.`];
  const options: CoachOption[] = (['auto', 'harvest', 'balanced', 'attack'] as const).map((k) => ({ key: k, label: ERS_LABEL[k] }));
  // watching: name what the driver does; driving: on auto the driver already does it, so "leave it on auto" is the pick
  const auto = st.cfg.playerAutopilot;
  const base = { kind: 'ers' as const, car: c.idx, lap: x.lap, options: auto ? options.filter((o) => o.key !== 'auto') : options, pick: !auto && c.ersMode === 'auto' ? 'auto' : a.ers };
  const text: Partial<Record<ModeAdvice['ersWhy'], [string, string[], string]>> = {
    fight: [
      'Close behind a rival: deploy the battery',
      [`${x.ahead?.c.driver ?? 'The car ahead'} is ${f1(c.gapAhead)} s ahead and the battery has charge to spend.`, 'Extra deployment down the straights is how passes are set up.'],
      'Save the battery when nothing is happening, spend it when a pass is on.',
    ],
    defend: [
      'Under attack: deploy to defend',
      [`${x.behind?.c.driver ?? 'The car behind'} is within a second and will get Overtake Mode.`, 'Spending charge on the straights makes the pass much harder.'],
      'Defend with the battery first; it costs nothing on the next lap if you recharge.',
    ],
    empty: [
      'Battery nearly empty: recharge',
      ['Under about 0.7 MJ there isn\'t enough left to deploy fully on every straight, and at zero the car clips: it runs out of electric power before the end of the straight and loses about half a second a lap.', 'Harvesting costs a few tenths for a lap or two but avoids losing much more.'],
      'An empty battery is slow everywhere. Recharge before it runs out, not after.',
    ],
    full: [
      'Battery full: use it',
      ['Charge above the limit is wasted, so spending it is free lap time.'],
      'Never sit on a full battery.',
    ],
  };
  const t = text[a.ersWhy];
  if (!t) return null;
  return { ...base, id: `ers-${a.ersWhy}`, title: t[0], situation: facts, why: [...t[1], auto ? 'Battery use is the driver\'s call lap by lap; the engineer only steps in when it goes wrong.' : c.ersMode === 'auto' ? 'On "Driver (auto)" the driver handles this; you can override it in the car panel.' : 'You have ERS set by hand, so the car won\'t do this unless you change it.'], principle: t[2] };
}

function troubleMoments(st: SimState, c: CarState, x: Ctx): Omit<CoachMoment, 'decided'>[] {
  const prev = st.coach.trouble[c.idx] ?? { pens: 0, wing: 0, floor: 0, mech: false };
  const out: Omit<CoachMoment, 'decided'>[] = [];
  const pens = c.penalties.length;
  if (pens > prev.pens) {
    const p = c.penalties[pens - 1];
    if (p.kind === 'time') {
      out.push({
        id: `pen-${p.id}`,
        kind: 'trouble',
        car: c.idx,
        lap: x.lap,
        title: `${p.secs} s time penalty`,
        situation: [...baseFacts(c, x), `Penalty: ${p.secs} s for ${p.reason}.`, planText(x)],
        options: [],
        pick: null,
        why: [
          x.next ? `It will be served at the planned stop on lap ${x.next.lap}: the crew wait ${p.secs} s before touching the car. No change of plan needed.` : `With no stop left it is added to the race time at the flag. ${c.driver} needs to be more than ${p.secs} s ahead of the car behind to keep the place.`,
          x.behind ? `Right now ${x.behind.c.driver} is ${f1(x.behind.gap)} s behind.` : '',
        ].filter(Boolean),
        principle: 'A time penalty is just time. Serve it at a stop you were making anyway, or build a gap bigger than it.',
      });
    } else {
      out.push({
        id: `pen-${p.id}`,
        kind: 'trouble',
        car: c.idx,
        lap: x.lap,
        title: 'Drive-through penalty',
        situation: [...baseFacts(c, x), `Drive-through for ${p.reason}. It must be served by the end of lap ${p.deadlineLap}.`],
        options: [],
        pick: null,
        why: [
          'A drive-through costs a full trip down the pit lane without stopping, about 17 s here.',
          'It can\'t be combined with a tyre stop, and it can only be served under green. Choose the lap where you\'d rejoin in the clearest air.',
          st.cfg.playerAutopilot ? 'The autopilot will serve it straight away.' : 'Use "Serve drive-through" in the pit-stop controls.',
        ],
        principle: 'You can\'t avoid a drive-through, only time it: serve it where it costs the fewest places.',
      });
    }
  }
  if (c.damage.wing >= prev.wing + 0.1) {
    const lapsToStop = x.next ? Math.max(0, x.next.lap - x.lap) : x.remaining;
    const w = c.damage.wing;
    const pick = w >= 0.7 || (w >= 0.25 && w * Math.min(lapsToStop, x.remaining) > 20) ? 'nose-now' : w * x.remaining > 7 ? 'nose-stop' : 'leave';
    out.push({
      id: `wing-${x.lap}-${Math.round(w * 100)}`,
      kind: 'trouble',
      car: c.idx,
      lap: x.lap,
      title: 'Front wing damage',
      situation: [...baseFacts(c, x), `The damaged wing costs about ${f1(w)} s a lap and wears the front tyres faster.`, planText(x)],
      options: [
        { key: 'nose-now', label: 'Box now for a new nose', detail: `An extra stop: about ${f1(x.loss + WING_CHANGE.mean)} s.` },
        { key: 'nose-stop', label: 'Change it at the planned stop', detail: `Adds about ${WING_CHANGE.mean} s to that stop; costs ${f1(w * lapsToStop)} s until then.` },
        { key: 'leave', label: 'Leave it', detail: `Costs about ${f1(w * x.remaining)} s over the rest of the race.` },
      ],
      pick,
      why: [
        `Waiting for the planned stop costs about ${f1(w * lapsToStop)} s; leaving it to the end costs about ${f1(w * x.remaining)} s.`,
        pick === 'nose-now' ? 'That\'s more than an extra stop, so box now.' : pick === 'nose-stop' ? 'Not worth an extra stop, but worth the extra seconds at the stop you\'re already making.' : 'Less than the nose change would cost, so live with it.',
      ],
      principle: 'Compare the damage cost over the remaining laps with the time to fix it. Fix it when it costs more.',
    });
  }
  if (c.damage.floor >= prev.floor + 0.05) {
    out.push({
      id: `floor-${x.lap}`,
      kind: 'trouble',
      car: c.idx,
      lap: x.lap,
      title: 'Floor damage',
      situation: [...baseFacts(c, x), `The floor damage costs about ${f1(c.damage.floor)} s a lap.`],
      options: [],
      pick: null,
      why: ['Floor damage can\'t be fixed in a pit stop, so there\'s no call to make on it.', 'Adjust the expectations instead: cars behind may now be faster, so think about whether to defend or let them go.'],
      principle: 'When you can\'t fix it, re-plan around it.',
    });
  }
  if (c.damage.mech && !prev.mech) {
    const a = modeAdvice(st, c);
    out.push({
      id: `mech-${x.lap}`,
      kind: 'trouble',
      car: c.idx,
      lap: x.lap,
      title: `Car problem: ${c.damage.mech.kind}`,
      situation: [...baseFacts(c, x), `It costs about ${f1(c.damage.mech.loss)} s a lap. At race pace there's about a ${pct(a.pFail)} chance it stops the car before the flag.`],
      options: paceOptions(),
      pick: a.pace,
      why: [`The failure risk scales with pace: Push ×${MECH_MODE.push}, Manage ×${MECH_MODE.manage}, Lift & coast ×${MECH_MODE.conserve}.`, a.pFail > 0.15 ? 'That risk is high enough to slow down and bring the car home.' : 'The risk is small enough to keep racing, but don\'t push.'],
      principle: 'A DNF scores nothing. Give up some pace to see the flag.',
    });
  }
  st.coach.trouble[c.idx] = { pens, wing: c.damage.wing, floor: c.damage.floor, mech: !!c.damage.mech };
  return out;
}

/** Called at the line for the user's cars. */
export function coachAtLine(st: SimState, c: CarState) {
  if (!active(st, c)) return;
  const auto = st.cfg.playerAutopilot;
  const a = modeAdvice(st, c);
  const x = context(st, c);
  const last = st.coach.last[c.idx];
  st.coach.last[c.idx] = { pace: a.pace, ers: a.ers, defend: a.defend };
  for (const m of troubleMoments(st, c, x)) add(st, m, auto);
  if (!last || x.lap < 2 || x.remaining < 1) return;
  // watching: the autopilot has already applied the advice, so look for a change in it.
  // driving: look for advice that differs from what your car is doing now.
  const prev = auto ? last : { pace: c.paceMode, ers: last.ers, defend: c.defending };

  // pace mode: when the strategist's advice changes, explained once per reason
  // (going back to race pace is only worth a card after managing for a reason, not after a push lap)
  const trivial = a.paceWhy === 'normal' && (prev.pace === 'push' || prev.pace === 'race');
  if (a.pace !== prev.pace && !trivial && firstTime(st, `topic-pace-${a.paceWhy}`)) {
    const m = paceMoment(st, c, a, x);
    if (m) add(st, m, auto);
    return;
  }
  // defending
  if (a.defendWhy === 'rival-close' && !prev.defend && firstTime(st, 'topic-defend')) {
    const b = x.behind!;
    add(
      st,
      {
        id: 'defend',
        kind: 'defend',
        car: c.idx,
        lap: x.lap,
        title: `${b.c.driver} is within a second: defend?`,
        situation: [...baseFacts(c, x), `${b.c.driver} will have Overtake Mode on the straight (extra deployment within ${OVERTAKE.window} s).`],
        options: [
          { key: 'on', label: 'Defend', detail: 'Cover the inside: about 20% less chance of being passed, costs about 0.12 s a lap and raises the contact risk.' },
          { key: 'off', label: 'Don\'t defend', detail: 'Drive your own line and keep the pace.' },
        ],
        pick: 'on',
        why: [`${b.c.driver} is racing for the same position, on the same lap.`, 'Defending costs a little time, but losing the place costs far more, and passing back is hard.'],
        principle: 'Defend against a car racing you for position. Don\'t waste time fighting cars you don\'t race (lapped cars, or a faster car you can\'t hold).',
      },
      auto,
    );
    return;
  }
  if (a.defendWhy === 'lapped-car' && firstTime(st, 'topic-lapped')) {
    add(
      st,
      {
        id: 'lapped',
        kind: 'defend',
        car: c.idx,
        lap: x.lap,
        title: 'Car behind is on a different lap: let it go',
        situation: baseFacts(c, x),
        options: [
          { key: 'off', label: 'Don\'t defend', detail: 'Let it by cleanly.' },
          { key: 'on', label: 'Defend', detail: 'Costs time for nothing, and you\'d get blue flags.' },
        ],
        pick: 'off',
        why: ['The car close behind isn\'t racing you for position: it\'s a lap up or down.', 'Holding up a car that is lapping you earns blue flags and a penalty; fighting it costs you time to your real rivals.'],
        principle: 'Only fight the cars that matter to your result.',
      },
      auto,
    );
    return;
  }
  // battery
  if (a.ers !== prev.ers && firstTime(st, `topic-ers-${a.ersWhy}`)) {
    const m = ersMoment(st, c, a, x);
    if (m) add(st, m, auto);
  }
}

/** A puncture forces a stop this lap; the strategist only picks the tyre. */
export function coachPuncture(st: SimState, c: CarState, comp: Compound) {
  if (!active(st, c)) return;
  const x = context(st, c);
  const life = COMPOUNDS[comp].life;
  add(
    st,
    {
      id: `puncture-${x.lap}`,
      kind: 'trouble',
      car: c.idx,
      lap: x.lap,
      title: 'Puncture: boxing now',
      situation: [...baseFacts(c, x), `${x.remaining} laps still to go. ${planText(x)}`],
      options: [],
      pick: null,
      why: [
        'There\'s no choice about stopping: driving on a flat destroys the car. The only call is the tyre.',
        `The strategist fits ${name(comp)}s, the longest-lasting set (about ${life} laps of life)${life >= x.remaining ? `, which can run to the flag with no further stop` : ''}.`,
        x.used.length < 2 && comp !== x.used[0] ? 'It also ticks off the rule that two different compounds must be used.' : 'The plan gets rebuilt around this unplanned stop.',
      ],
      principle: 'When a problem forces a stop, turn it into the stop you\'d have made anyway: pick the tyre that gives the most freedom for the rest of the race.',
    },
    true,
  );
}

/** Apply the user's choice from a coach card to their car. */
export function applyCoachChoice(st: SimState, m: CoachMoment, key: string) {
  const c = st.cars[m.car];
  if (c.status !== 'running') return;
  if (m.kind === 'pit') {
    if (key === 'stay') c.pitRequest = null;
    else if (key.startsWith('box')) {
      const id = Number(key.split(':')[1]);
      const set = c.sets.find((s) => s.id === id && s.available) ?? c.sets.filter((s) => s.available).sort((a, b) => a.usedLaps - b.usedLaps)[0];
      if (set) c.pitRequest = { setId: set.id };
      // same rule as the strategist: change a damaged nose if it costs more than the ~7 s change over the rest of the race
      const remaining = getTrack(st.cfg.trackId).laps - currentLap(st, c);
      if (c.damage.wing > 0) c.wingChange = c.damage.wing * remaining > 7;
    }
  } else if (m.kind === 'pace' || (m.kind === 'trouble' && key in MODE)) {
    c.paceMode = key as CarState['paceMode'];
  } else if (m.kind === 'ers') {
    c.ersMode = key as CarState['ersMode'];
    if (key !== 'auto') c.ersActual = key as CarState['ersActual'];
  } else if (m.kind === 'defend') {
    c.defending = key === 'on';
  } else if (m.kind === 'trouble') {
    if (key === 'nose-now') {
      const set = c.sets.filter((s) => s.available).sort((a, b) => a.usedLaps - b.usedLaps)[0];
      if (set && !c.pitRequest) c.pitRequest = { setId: set.id };
      c.wingChange = true;
    } else if (key === 'nose-stop') c.wingChange = true;
    else if (key === 'leave') c.wingChange = false;
  }
}

