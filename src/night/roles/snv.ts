import {
  ask1,
  askCharacter,
  askN,
  believedRole,
  falsified,
  hasToken,
  holdersOf,
  impaired,
  killer,
  killOutcome,
  living,
  nearestEachWay,
  nothing,
  numberInfo,
  onlyAt,
  otherCharacter,
  panel,
  pick,
  players,
  roleName,
  ruleFor,
  seatDistance,
  seatOf,
  shuffled,
  teamOf,
  unlessToken,
  yesNoInfo,
  type Grim,
  type NightEffect,
  type NightOutcome,
  type NightRole,
  type NSeat,
  type Registers,
} from '../kit.ts';
import type { Team } from '../../data';

const GOOD: Team[] = ['townsfolk', 'outsider'];
const EVIL: Team[] = ['minion', 'demon'];
const isGood = (team: Team | null) => team === 'townsfolk' || team === 'outsider';

const names = (seats: NSeat[]) => seats.map((s) => s.name).join(' & ') || 'nobody';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const WORD: Record<Registers, string> = { evil: 'evil', good: 'good', townsfolk: 'a Townsfolk', outsider: 'an Outsider', minion: 'a Minion', demon: 'the Demon' };
/** Who here might register as any of these (the Recluse as a Minion or the Demon), one note per seat. */
function mayRegister(grim: Grim, seats: NSeat[], what: Registers[]): string[] {
  return seats.flatMap((s) => {
    const may = (ruleFor(s.roleId)?.registersAs ?? []).filter((w) => what.includes(w));
    return may.length ? [`${s.name} is the ${roleName(grim, s.roleId)}, who might register as ${may.map((w) => WORD[w]).join(' or ')}.`] : [];
  });
}

/** The same effects whichever answer the Storyteller gives (a once-per-game ability is used up either way). */
function withEffects(out: NightOutcome, effects: NightEffect[]): NightOutcome {
  return { ...out, effects: [...out.effects, ...effects], alt: out.alt && { ...out.alt, effects: [...out.alt.effects, ...effects] } };
}

/**
 * Whether a character's ability is working, for the hooks that ask about one character while another is being asked
 * about (the No Dashii's poison, the Vortox's lies): a loop of such questions counts as working rather than going on
 * for ever.
 */
const asking = new Set<string>();
function working(grim: Grim, holder: NSeat, roleId: string): boolean {
  const key = `${holder.id}|${roleId}`;
  if (asking.has(key)) return true;
  asking.add(key);
  try {
    return !holder.dead && !impaired(holder, roleId, grim);
  } finally {
    asking.delete(key);
  }
}

/** The living Vigormortis, whose Minion kills keep their abilities. */
const vigormortis = (grim: Grim) => grim.seats.find((s) => s.roleId === 'vigormortis' && !s.dead);
/** A dead Minion still wakes while the Vigormortis that killed them lives (its HAS ABILITY reminder). */
function minionIdle(grim: Grim, holder: NSeat): string | null {
  if (!holder.dead) return null;
  return hasToken(holder, 'vigormortis', 'Has Ability') && vigormortis(grim) ? null : `${holder.name} is dead.`;
}
/** Why a Minion's ability does nothing tonight: drunk or poisoned, or dead and kept going by a Vigormortis who is. */
function minionOff(grim: Grim, holder: NSeat, roleId: string): string | null {
  const off = impaired(holder, roleId, grim);
  if (off || !holder.dead) return off;
  const v = vigormortis(grim);
  const vOff = v ? impaired(v, 'vigormortis', grim) : 'is dead';
  return vOff ? `is dead, and the Vigormortis keeping their ability ${vOff}` : null;
}

/** The No Dashii's poisoned neighbours: the nearest Townsfolk each way round, living or dead. */
const townsfolkNeighbours = (grim: Grim, seatId: string) => nearestEachWay(grim, seatId, (s) => s.team === 'townsfolk');

/** Sects & Violets. */
export const SNV: Record<string, NightRole> = {
  // ---- Townsfolk
  clockmaker: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      let demons = grim.seats.filter((s) => s.team === 'demon');
      // The Summoner registers as the Demon to the Clockmaker (a jinx), before there is one.
      const summoner = !demons.length && grim.seats.some((s) => s.roleId === 'summoner');
      if (summoner) demons = grim.seats.filter((s) => s.roleId === 'summoner');
      const minions = grim.seats.filter((s) => s.team === 'minion' && !demons.includes(s));
      const max = Math.floor(grim.seats.length / 2);
      let best: { d: NSeat; m: NSeat; n: number } | null = null;
      for (const d of demons) for (const m of minions) {
        const n = seatDistance(grim, d.id, m.id);
        if (!best || n < best.n) best = { d, m, n };
      }
      if (!best) return numberInfo(holder, 0, max, rand, ['There’s no Demon or no Minion to count between: show whatever number you like.'], grim, 'clockmaker');
      const notes = [
        `${best.d.name} (the ${roleName(grim, best.d.roleId)}) is ${plural(best.n, 'step')} from ${best.m.name} (the ${roleName(grim, best.m.roleId)}).`,
        ...(summoner ? ['The Summoner registers as the Demon to the Clockmaker.'] : []),
        ...mayRegister(grim, grim.seats.filter((s) => !demons.includes(s) && !minions.includes(s)), ['demon', 'minion']),
        ...mayRegister(grim, minions, ['townsfolk', 'outsider']),
      ];
      return numberInfo(holder, best.n, max, rand, notes, grim, 'clockmaker');
    },
  },
  snakecharmer: {
    ask: () => ask1('Who do you want to charm?', { only: 'alive' }),
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('The Snake Charmer chose nobody.');
      if (t.dead) return nothing(`${t.name} is dead (the Snake Charmer chooses a living player), so nothing happens.`);
      if (t.team !== 'demon') return nothing(`${t.name} isn’t the Demon, so nothing happens.`);
      const demon = roleName(grim, t.roleId);
      // The old Demon keeps the Snake Charmer's poison from now on.
      const swap: NightEffect[] = [
        { k: 'swap', a: holder.id, b: t.id, alignments: true },
        { k: 'token', seatId: t.id, roleId: 'snakecharmer', text: 'Poisoned' },
      ];
      const off = impaired(holder, 'snakecharmer', grim);
      if (off) {
        return {
          to: [],
          panels: [],
          effects: [],
          notes: [`${t.name} is the ${demon}, but the Snake Charmer ${off}, so nothing happens. (Swapping anyway? Tell them both their new characters by hand.)`],
          unreliable: off,
          alt: { panels: [], effects: swap, label: 'Swap them anyway' },
        };
      }
      return {
        to: [],
        panels: [],
        effects: swap,
        tell: [holder.id, t.id],
        notes: [`${t.name} is the ${demon}: ${holder.name} becomes the evil ${demon}, and ${t.name} the good Snake Charmer, poisoned from now on.`],
      };
    },
  },
  mathematician: {
    // Nobody can see which abilities went wrong: the Storyteller marks them ABNORMAL, and the rest are listed.
    outcome: (grim, holder, _c, rand) => {
      const marked = grim.seats.filter((s) => hasToken(s, 'mathematician', 'Abnormal'));
      const suspects = grim.seats
        .filter((s) => s.id !== holder.id && s.roleId && !marked.includes(s))
        .map((s) => ({ s, why: impaired(s, believedRole(s)!, grim) }))
        .filter((x) => x.why);
      const vortox = grim.seats.some((s) => s.team === 'townsfolk' && falsified(grim, s));
      const notes = [
        marked.length ? `Marked ABNORMAL: ${names(marked)}.` : 'Nobody is marked ABNORMAL.',
        ...(suspects.length ? [`Might have worked abnormally since dawn, if their ability did anything: ${suspects.map((x) => `${x.s.name} (${x.why})`).join(', ')}.`] : []),
        ...(vortox ? ['The Vortox makes Townsfolk information false: every Townsfolk who learnt something since dawn counts.'] : []),
        'Put an ABNORMAL reminder on each player whose ability went wrong since dawn because of another character (false information, a kill that failed…), then work this out again.',
      ];
      const out = numberInfo(holder, marked.length, players(grim).length, rand, notes, grim, 'mathematician');
      // Counted: the reminders come off, for tomorrow's count to start afresh.
      return marked.length ? withEffects(out, [{ k: 'untoken', roleId: 'mathematician', text: 'Abnormal' }]) : out;
    },
  },
  dreamer: {
    ask: () => ask1('Whose character do you want to dream about?', { notSelf: true }),
    outcome: (grim, holder, choices, rand) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('The Dreamer chose nobody.');
      if (t.team === null || !t.roleId) return nothing(`${t.name} is a Traveller, whom the Dreamer can’t choose: ask again, or answer for them.`);
      const real = t.roleId;
      const good = isGood(t.team);
      // One good and one evil character: theirs, and one from the other side.
      const other = otherCharacter(grim, [real], rand, good ? EVIL : GOOD);
      const falseGood = otherCharacter(grim, [real], rand, GOOD);
      const falseEvil = otherCharacter(grim, [real], rand, EVIL);
      return {
        to: [holder.id],
        panels: [panel({ roleIds: shuffled([real, ...(other ? [other.id] : [])], rand) })],
        effects: [],
        notes: [
          `${t.name} is the ${roleName(grim, real)}${other ? `; the ${other.name} is the other` : ''}.`,
          ...mayRegister(grim, [t], good ? ['minion', 'demon'] : ['townsfolk', 'outsider']),
        ],
        unreliable: impaired(holder, 'dreamer', grim) ?? undefined,
        alt: { panels: [panel({ roleIds: shuffled([falseGood?.id, falseEvil?.id].filter((x): x is string => Boolean(x)), rand) })], effects: [], label: 'Neither is their character' },
      };
    },
  },
  flowergirl: {
    idle: onlyAt('other'),
    outcome: (grim, holder) => {
      const voters = grim.seats.filter((s) => (grim.nominations ?? []).some((n) => n.voters.includes(s.id)));
      const demons = voters.filter((s) => s.team === 'demon');
      return yesNoInfo(
        holder,
        demons.length > 0,
        [demons.length ? `${names(demons)} (the Demon) voted today.` : 'No Demon voted today.', ...mayRegister(grim, voters.filter((s) => s.team !== 'demon'), ['demon'])],
        grim,
        'flowergirl',
      );
    },
  },
  towncrier: {
    idle: onlyAt('other'),
    outcome: (grim, holder) => {
      const nominators = grim.seats.filter((s) => (grim.nominations ?? []).some((n) => n.by === s.id));
      const minions = nominators.filter((s) => s.team === 'minion');
      return yesNoInfo(
        holder,
        minions.length > 0,
        [
          minions.length ? `${names(minions)} (a Minion) nominated today.` : 'No Minion nominated today.',
          ...mayRegister(grim, nominators.filter((s) => s.team !== 'minion'), ['minion']),
          ...mayRegister(grim, minions, ['townsfolk', 'outsider']),
        ],
        grim,
        'towncrier',
      );
    },
  },
  oracle: {
    idle: onlyAt('other'),
    outcome: (grim, holder, _c, rand) => {
      const dead = grim.seats.filter((s) => s.dead);
      const evil = dead.filter((s) => s.evil);
      return numberInfo(
        holder,
        evil.length,
        dead.length,
        rand,
        [`${evil.length} of the ${plural(dead.length, 'dead player')} ${evil.length === 1 ? 'is' : 'are'} evil${evil.length ? `: ${names(evil)}` : ''}.`, ...mayRegister(grim, dead.filter((s) => !s.evil), ['evil']), ...mayRegister(grim, evil, ['good'])],
        grim,
        'oracle',
      );
    },
  },
  seamstress: {
    idle: unlessToken('seamstress', 'No Ability'),
    ask: () => askN(2, 'Which 2 players do you want to compare, if any?', { notSelf: true, optional: true }),
    outcome: (grim, holder, choices) => {
      const two = (choices[holder.id]?.seatIds ?? []).map((id) => seatOf(grim, id)).filter((s): s is NSeat => Boolean(s));
      if (two.length < 2) return nothing('The Seamstress chose not to use their ability tonight.');
      const [a, b] = two;
      const side = (s: NSeat) => (s.evil ? 'evil' : 'good');
      const out = yesNoInfo(
        holder,
        a.evil === b.evil,
        [`${a.name} is ${side(a)} and ${b.name} is ${side(b)}.`, ...mayRegister(grim, two.filter((s) => !s.evil), ['evil']), ...mayRegister(grim, two.filter((s) => s.evil), ['good'])],
        grim,
        'seamstress',
      );
      // Once per game: used, whatever they're told (drunk or not).
      return withEffects(out, [{ k: 'token', seatId: holder.id, roleId: 'seamstress', text: 'No Ability' }]);
    },
  },
  philosopher: {
    // Their token becomes the chosen character's (marked IS THE PHILOSOPHER), so from then on they wake as it.
    idle: unlessToken('philosopher', 'Is The Philosopher'),
    ask: () => askCharacter('Which good character’s ability do you want, if any?', { optional: true, teams: GOOD }),
    outcome: (grim, holder, choices) => {
      const char = choices[holder.id]?.roleIds?.[0];
      if (!char) return nothing('The Philosopher chose not to use their ability tonight.');
      const name = roleName(grim, char);
      if (char === 'philosopher') return nothing('They chose the Philosopher: nothing changes, and they may choose again another night.');
      if (!isGood(teamOf(grim, char))) return nothing(`The ${name} isn’t a good character: ask them again.`);
      const drunk = holdersOf(grim, char).filter((s) => s.id !== holder.id);
      const mark: NightEffect = { k: 'token', seatId: holder.id, roleId: 'philosopher', text: 'Is The Philosopher' };
      const gain: NightEffect[] = [
        { k: 'become', seatId: holder.id, roleId: char },
        mark,
        ...drunk.map((s): NightEffect => ({ k: 'token', seatId: s.id, roleId: 'philosopher', text: 'Drunk' })),
      ];
      const notes = [
        `${holder.name} gains the ${name} ability: their token becomes the ${name}, marked IS THE PHILOSOPHER.`,
        ...drunk.map((s) => `${s.name} is the ${name}, so is drunk from now on.`),
      ];
      // An ability for the first night only (the Clockmaker's), gained later: they learn it tonight, by hand.
      const rule = ruleFor(char);
      if (!grim.first && rule?.outcome && rule.idle?.(grim, { ...holder, roleId: char }) === 'Not tonight.') notes.push(`The ${name}’s ability is a first-night one: give them its information tonight, by hand.`);
      const off = impaired(holder, 'philosopher', grim);
      if (off) {
        return {
          to: [],
          panels: [],
          // Used up all the same: they think they have the ability (and are woken for it, with nothing true).
          effects: [{ k: 'shown', seatId: holder.id, roleId: char }, mark],
          notes: [`The Philosopher ${off}: they gain nothing, but think they have the ${name} ability${drunk.length ? `, and ${names(drunk)} stays sober` : ''}.`],
          unreliable: off,
          alt: { panels: [], effects: gain, label: 'Give them the ability anyway' },
        };
      }
      return { to: [], panels: [], effects: gain, notes };
    },
  },
  juggler: {
    idle: (grim) =>
      grim.first ? 'Not tonight.' : grim.night === 2 || grim.seats.some((s) => hasToken(s, 'juggler', 'Correct')) ? null : 'Wakes only the night after their first day (CORRECT reminders on their right guesses wake them).',
    outcome: (grim, holder, _c, rand) => {
      // Their guesses were made out loud by day: the Storyteller marked the right ones CORRECT.
      const right = grim.seats.filter((s) => hasToken(s, 'juggler', 'Correct'));
      const out = numberInfo(
        holder,
        right.length,
        5,
        rand,
        [right.length ? `Guessed right today: ${names(right)}.` : 'No CORRECT reminders: if the Juggler guessed today, put one on each player they guessed right, then work this out again.'],
        grim,
        'juggler',
      );
      return right.length ? withEffects(out, [{ k: 'untoken', roleId: 'juggler', text: 'Correct' }]) : out;
    },
  },
  sage: {
    late: true,
    wakesDead: true,
    idle: (grim, holder) => (grim.first ? 'Not tonight.' : (grim.demonKills ?? []).includes(holder.id) ? null : 'Wakes only if the Demon kills them tonight.'),
    outcome: (grim, holder, _c, rand) => {
      const demons = grim.seats.filter((s) => s.team === 'demon');
      const demon = demons.find((s) => !s.dead) ?? demons[0];
      const others = grim.seats.filter((s) => s.id !== holder.id && s.team !== 'demon');
      const two = (seats: (NSeat | undefined)[]) => panel({ seatIds: shuffled(seats.filter((s): s is NSeat => Boolean(s)).map((s) => s.id), rand), text: 'One of these players is the Demon.' });
      const alt = { panels: [two(shuffled(others, rand).slice(0, 2))], effects: [], label: 'Two players, neither the Demon' };
      if (!demon) return { to: [holder.id], panels: [two([])], effects: [], notes: ['There’s no Demon to point to: choose 2 players to show.'], unreliable: impaired(holder, 'sage', grim) ?? undefined, alt };
      return {
        to: [holder.id],
        panels: [two([demon, pick(others, rand)])],
        effects: [],
        notes: [`${demon.name} is the ${roleName(grim, demon.roleId)}.`, ...mayRegister(grim, others, ['demon'])],
        unreliable: impaired(holder, 'sage', grim) ?? undefined,
        alt,
      };
    },
  },

  // ---- Outsiders
  barber: {
    late: true,
    wakesDead: true,
    idle: (grim, holder) =>
      grim.first ? 'Not tonight.' : !grim.diedToday.includes(holder.id) ? `${holder.name} didn’t die today or tonight.` : !living(grim, 'demon').length ? 'No living Demon to choose.' : null,
    askers: (grim) => living(grim, 'demon').map((s) => s.id),
    ask: () => ({ kind: 'players', count: 2, optional: true, prompt: 'The Barber died: which 2 players should swap characters, if any?' }),
    outcome: (grim, holder, choices) => {
      const answer = Object.entries(choices).find(([, x]) => (x.seatIds?.length ?? 0) === 2);
      const by = answer?.[0];
      const seats = (answer?.[1].seatIds ?? []).map((id) => seatOf(grim, id)).filter((s): s is NSeat => Boolean(s));
      if (seats.length !== 2) return nothing('The Demon chose not to swap anyone.');
      const swap: NightEffect[] = [{ k: 'swap', a: seats[0].id, b: seats[1].id }];
      const notes = [`${seats[0].name} (the ${roleName(grim, seats[0].roleId)}) and ${seats[1].name} (the ${roleName(grim, seats[1].roleId)}) swap characters, each keeping their alignment.`];
      // The Demon may swap itself, but not another Demon.
      if (seats.some((s) => s.team === 'demon' && s.id !== by)) notes.push('One of them is another Demon, whom the Barber can’t swap (you may leave it).');
      const off = impaired(holder, 'barber', grim);
      if (off) return { to: [], panels: [], effects: [], notes: [`The Barber ${off}, so nobody swaps. (Swapping anyway? Tell them both by hand.)`, ...notes], unreliable: off, alt: { panels: [], effects: swap, label: 'Swap them anyway' } };
      return { to: [], panels: [], effects: swap, tell: seats.map((s) => s.id), notes };
    },
  },
  sweetheart: {
    // The drunkenness starts the moment they die; this step is for doing it if it hasn't been done yet.
    late: true,
    wakesDead: true,
    idle: (grim, holder) => {
      if (grim.first) return 'Not tonight.';
      if (!holder.dead || !(grim.diedToday.includes(holder.id) || grim.diedTonight.includes(holder.id))) return 'Only when they died today or tonight.';
      return grim.seats.some((s) => hasToken(s, 'sweetheart', 'Drunk')) ? 'Someone is already drunk because of the Sweetheart.' : null;
    },
    outcome: (grim, holder, _c, rand) => {
      // Anyone may be the one: a living Townsfolk is suggested, as it matters most.
      const townsfolk = living(grim, 'townsfolk').filter((s) => s.id !== holder.id);
      const who = pick(townsfolk.length ? townsfolk : players(grim).filter((s) => s.id !== holder.id), rand);
      const drink: NightEffect[] = who ? [{ k: 'token', seatId: who.id, roleId: 'sweetheart', text: 'Drunk' }] : [];
      const why = `${holder.name} (the Sweetheart) died: 1 player is drunk from now on.`;
      const other = 'For someone else, skip this and put the Sweetheart’s DRUNK reminder on them by hand.';
      const off = impaired(holder, 'sweetheart', grim);
      if (off) return { to: [], panels: [], effects: [], notes: [`${why} But the Sweetheart ${off}, so nobody is (if they were when they died).`], unreliable: off, alt: { panels: [], effects: drink, label: 'Make someone drunk anyway' } };
      return { to: [], panels: [], effects: drink, notes: [why, ...(who ? [`${who.name} is suggested. ${other}`] : [])] };
    },
    onDeath: (grim, holder, target) => {
      if (target.id !== holder.id) return null;
      const off = impaired(holder, 'sweetheart', grim);
      return { notes: [off ? `${holder.name} is the Sweetheart, but ${off}: nobody becomes drunk.` : `${holder.name} is the Sweetheart: 1 player is drunk from now on (the Sweetheart’s step suggests who).`] };
    },
  },
  klutz: {
    // A day ability, set off by a death in the night: they choose once they learn of it, at dawn.
    onDeath: (grim, holder, target) => {
      if (target.id !== holder.id) return null;
      const off = impaired(holder, 'klutz', grim);
      return { notes: [`${holder.name} is the Klutz: when they learn they died, they publicly choose 1 living player, and if that player is evil, good loses.${off ? ` (${holder.name} ${off}: if they still are then, nothing happens.)` : ''}`] };
    },
  },

  // ---- Minions
  witch: {
    wakesDead: true,
    nightly: ['Cursed'],
    idle: (grim, holder) => minionIdle(grim, holder) ?? (living(grim).length <= 3 ? 'Just 3 players live: the Witch has lost their ability.' : null),
    ask: () => ask1('Who do you want to curse?'),
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('The Witch chose nobody.');
      const curse: NightEffect[] = [{ k: 'token', seatId: t.id, roleId: 'witch', text: 'Cursed', only: true }];
      const off = minionOff(grim, holder, 'witch');
      if (off) return { to: [], panels: [], effects: [], notes: [`The Witch ${off}, so ${t.name} isn’t cursed.`], unreliable: off, alt: { panels: [], effects: curse, label: 'Curse them anyway' } };
      // The death comes by day, as they nominate: the Storyteller does that.
      return { to: [], panels: [], effects: curse, notes: [`If ${t.name} nominates tomorrow, they die: do it by hand as they nominate (not if the Witch is drunk or poisoned then).`] };
    },
  },
  cerenovus: {
    wakesDead: true,
    nightly: ['Mad'],
    idle: minionIdle,
    // A good character (or the Goblin, a jinx).
    ask: (grim) => ({
      kind: 'players',
      count: 1,
      chars: 1,
      teams: grim.script.some((r) => r.id === 'goblin') ? [...GOOD, 'minion'] : GOOD,
      prompt: 'Who do you want to make mad, and about being which good character?',
    }),
    outcome: (grim, holder, choices) => {
      const c = choices[holder.id] ?? {};
      const t = seatOf(grim, c.seatIds?.[0]);
      const char = c.roleIds?.[0];
      if (!t || !char) return nothing('The Cerenovus chose nobody.');
      const name = roleName(grim, char);
      if (!isGood(teamOf(grim, char)) && char !== 'goblin') return nothing(`The ${name} isn’t a good character: ask them again.`);
      const mad: NightEffect[] = [{ k: 'token', seatId: t.id, roleId: 'cerenovus', text: 'Mad' }];
      const shown = [panel({ card: 'selectedYou', roleIds: ['cerenovus', char], text: `Tomorrow, be “mad” that you are the ${name}, or you might be executed.` })];
      const off = minionOff(grim, holder, 'cerenovus');
      // Shown nothing unless the Storyteller has them made mad anyway.
      if (off) return { to: [t.id], panels: [], effects: [], notes: [`The Cerenovus ${off}, so ${t.name} isn’t mad.`], unreliable: off, alt: { panels: shown, effects: mad, label: 'Make them mad anyway' } };
      return { to: [t.id], panels: shown, effects: mad, notes: [`${t.name} must be mad that they are the ${name} tomorrow: if they aren’t, you may execute them.`] };
    },
  },
  pithag: {
    wakesDead: true,
    idle: (grim, holder) => (grim.first ? 'Not tonight.' : minionIdle(grim, holder)),
    ask: () => ({ kind: 'players', count: 1, chars: 1, prompt: 'Who do you want to change, and into which character?' }),
    outcome: (grim, holder, choices, rand) => {
      const c = choices[holder.id] ?? {};
      const t = seatOf(grim, c.seatIds?.[0]);
      const char = c.roleIds?.[0];
      if (!t || !char) return nothing('The Pit-Hag chose nobody.');
      const name = roleName(grim, char);
      const has = grim.seats.filter((s) => s.roleId === char);
      if (has.length) return nothing(`The ${name} is in play (${names(has)}), so nothing happens.`);
      const team = teamOf(grim, char);
      const effects: NightEffect[] = [{ k: 'become', seatId: t.id, roleId: char }];
      const notes = [`${t.name} (the ${roleName(grim, t.roleId)}) becomes the ${name}, staying ${t.evil ? 'evil' : 'good'}.`];
      if (char === 'drunk') {
        // A new Drunk thinks they're a Townsfolk nobody has.
        const fake = otherCharacter(grim, grim.seats.flatMap((s) => [s.roleId, s.shownRoleId]), rand, ['townsfolk']);
        if (fake) effects.push({ k: 'shown', seatId: t.id, roleId: fake.id });
        notes.push(`They think they are the ${fake?.name ?? 'Townsfolk of your choice'} (change it on the wake screen if you like).`);
      }
      if (char === 'eviltwin') notes.push('Choose the twin, a player of the other alignment, and wake them both to show each other’s characters (by hand).');
      const demonMade = team === 'demon';
      if (demonMade) notes.push('A Demon was made, so deaths tonight are arbitrary: you choose who dies (anyone, or nobody), whatever the Demons choose later.');
      if (t.team === 'demon' && !demonMade && grim.seats.filter((s) => s.team === 'demon').length === 1) notes.push(`${t.name} was the only Demon: with none left, good wins.`);
      const off = minionOff(grim, holder, 'pithag');
      if (off) return { to: [], panels: [], effects: [], notes: [`The Pit-Hag ${off}, so nothing happens. (Changing them anyway? Tell them by hand.)`, ...notes.slice(1)], unreliable: off, alt: { panels: [], effects, label: 'Change them anyway' } };
      return { to: [], panels: [], effects, tell: [t.id], notes, pickVictim: demonMade || undefined };
    },
  },
  eviltwin: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      // The twin: whoever the Storyteller marked TWIN, or an opposing player.
      const opposing = players(grim).filter((s) => s.id !== holder.id && s.evil !== holder.evil);
      const twin = opposing.find((s) => hasToken(s, 'eviltwin', 'Twin')) ?? pick(opposing, rand);
      if (!twin) return nothing('There’s no player of the other alignment to be the twin.');
      const mark: NightEffect[] = [{ k: 'token', seatId: twin.id, roleId: 'eviltwin', text: 'Twin', only: true }];
      const sees = (other: NSeat) => [panel({ seatIds: [other.id], roleIds: other.roleId ? [other.roleId] : [] })];
      return {
        to: [holder.id, twin.id],
        panels: [panel({ card: 'thisPlayerIs' })],
        // Each twin sees the other.
        extra: { [holder.id]: sees(twin), [twin.id]: sees(holder) },
        effects: mark,
        notes: [
          `${holder.name} sees ${twin.name}, the ${roleName(grim, twin.roleId)}; ${twin.name} sees ${holder.name}, the ${roleName(grim, holder.roleId)}.`,
          `If ${holder.evil ? twin.name : holder.name} (the good twin) is executed, evil wins; good can’t win while both twins live.`,
          ...(hasToken(twin, 'eviltwin', 'Twin') ? [] : ['To choose another twin, put the TWIN reminder on them and work this out again.']),
        ],
        unreliable: impaired(holder, 'eviltwin', grim) ?? undefined,
        // (What each twin sees can only be changed on the wake screen.)
        alt: { panels: [], effects: mark, label: 'Change what they see first' },
      };
    },
  },

  // ---- Demons
  fanggu: {
    idle: onlyAt('other'),
    ask: () => ask1('Who do you want to kill?'),
    outcome: killer('fanggu'),
  },
  nodashii: {
    idle: onlyAt('other'),
    ask: () => ask1('Who do you want to kill?'),
    outcome: killer('nodashii'),
    impairs: (grim, holder, target) => {
      if (target.team !== 'townsfolk' || !townsfolkNeighbours(grim, holder.id).some((s) => s.id === target.id)) return null;
      return working(grim, holder, 'nodashii') ? 'is poisoned (a Townsfolk neighbour of the No Dashii)' : null;
    },
  },
  vigormortis: {
    idle: onlyAt('other'),
    ask: () => ask1('Who do you want to kill?'),
    outcome: (grim, holder, choices, rand) => {
      const ids = choices[holder.id]?.seatIds ?? [];
      const out = killOutcome(grim, holder, 'vigormortis', ids, true);
      // A Minion it kills keeps their ability, and poisons a Townsfolk neighbour (one of the nearest each way).
      const keep = (effects: NightEffect[], notes: string[] = []): NightEffect[] =>
        effects.flatMap((e): NightEffect[] => {
          const m = e.k === 'kill' && e.by === 'vigormortis' ? seatOf(grim, e.seatId) : undefined;
          if (m?.team !== 'minion') return [];
          const next = townsfolkNeighbours(grim, m.id);
          const p = pick(next, rand);
          notes.push(`${m.name} is a Minion: they keep their ability${p ? `, and poison ${p.name}${next.length > 1 ? ` (or ${names(next.filter((s) => s !== p))}, if you prefer: change it by hand)` : ''}` : ''}.`);
          return [{ k: 'token', seatId: m.id, roleId: 'vigormortis', text: 'Has Ability' }, ...(p ? [{ k: 'token' as const, seatId: p.id, roleId: 'vigormortis', text: 'Poisoned' }] : [])];
        });
      const notes: string[] = [];
      const effects = [...out.effects, ...keep(out.effects, notes)];
      const alt = out.alt && { ...out.alt, effects: [...out.alt.effects, ...keep(out.alt.effects)] };
      return { ...out, effects, alt, notes: [...out.notes, ...notes] };
    },
    onDeath: (_grim, holder, target) => {
      if (target.id !== holder.id) return null;
      // Its kept Minions lose their abilities, and their poison ends.
      return {
        effects: [
          { k: 'untoken', roleId: 'vigormortis', text: 'Has Ability' },
          { k: 'untoken', roleId: 'vigormortis', text: 'Poisoned' },
        ],
        notes: ['The Vigormortis dies: the Minions it killed lose their abilities, and their poisoning ends.'],
      };
    },
  },
  vortox: {
    idle: onlyAt('other'),
    ask: () => ask1('Who do you want to kill?'),
    outcome: (grim, holder, choices) => {
      const out = killOutcome(grim, holder, 'vortox', choices[holder.id]?.seatIds ?? [], true);
      // Each day without an execution, evil wins: the game should have ended at dusk.
      if (!grim.executedToday) out.notes = [...out.notes, 'Nobody was executed today: with the Vortox in play, evil wins (if you haven’t ended the game already).'];
      return out;
    },
    falsifies: (grim, holder, target) => (target.team === 'townsfolk' && working(grim, holder, 'vortox') ? 'must get false information (the Vortox)' : null),
  },
};
