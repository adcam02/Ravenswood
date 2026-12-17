import type { Team } from '../../data';
import type { WakePanel } from '../../state/types';
import {
  aliveNeighbours,
  ask1,
  askCharacter,
  hasToken,
  holdersOf,
  impaired,
  killOutcome,
  living,
  nothing,
  onlyAt,
  otherCharacter,
  panel,
  pick,
  players,
  registerNotes,
  roleName,
  ruleFor,
  seatDistance,
  seatOf,
  shuffled,
  teamOf,
  unlessToken,
  withToken,
  falsified,
  type Grim,
  type NightEffect,
  type NightOutcome,
  type NightRole,
  type NSeat,
  type Registers,
} from '../kit.ts';

// ---------------------------------------------------------------- helpers

const tok = (seatId: string, roleId: string, text: string, only = true): NightEffect => ({ k: 'token', seatId, roleId, text, only });
/** KNOW reminders on exactly these seats (the Knight's two, the Noble's three). */
const know = (roleId: string, seats: NSeat[]): NightEffect[] => [{ k: 'untoken', roleId, text: 'Know' }, ...seats.map((s) => tok(s.id, roleId, 'Know', false))];

/** Everyone in the game but the holder (Travellers aside). */
const othersOf = (grim: Grim, holder: NSeat) => players(grim).filter((s) => s.id !== holder.id);
/** "Name (the Chef)". */
const who = (grim: Grim, s: NSeat) => `${s.name} (the ${roleName(grim, s.roleId)})`;
const names = (list: NSeat[]) => list.map((s) => s.name).join(' & ') || 'nobody';
const TYPE_WORD: Record<string, string> = { townsfolk: 'Townsfolk', outsider: 'Outsider', minion: 'Minion', demon: 'Demon' };

/** While a sober Lycanthrope lives, the good player with its FAUX PAW registers as evil (always, not just might). */
function fauxPaw(grim: Grim, s: NSeat): boolean {
  return hasToken(s, 'lycanthrope', 'Faux Paw') && grim.seats.some((l) => l.roleId === 'lycanthrope' && !l.dead && !impaired(l, 'lycanthrope', grim));
}
/** Evil as an ability sees it: evil, or registering as evil because of the Faux Paw. */
const seemsEvil = (grim: Grim, s: NSeat) => s.evil || fauxPaw(grim, s);
/** Who among these might register as the other alignment, for the Storyteller (the Recluse, the Spy, the Faux Paw). */
function sideNotes(grim: Grim, seats: NSeat[]): string[] {
  return [
    ...registerNotes(grim, seats.filter((s) => !s.evil), 'evil'),
    ...registerNotes(grim, seats.filter((s) => s.evil), 'good'),
    ...seats.filter((s) => !s.evil && fauxPaw(grim, s)).map((s) => `${s.name} has the Lycanthrope’s Faux Paw: they register as evil.`),
  ];
}
/** Who among these might register as another character type (the Balloonist's types). */
function typeNotes(grim: Grim, seats: NSeat[]): string[] {
  const types: Registers[] = ['townsfolk', 'outsider', 'minion', 'demon'];
  return [...new Set(types.flatMap((t) => registerNotes(grim, seats.filter((s) => s.team !== t), t)))];
}

/** Characters from the script nobody has or thinks they have (bluffs, a Damsel's new character). */
function notInPlay(grim: Grim, teams: Team[]): { id: string; name: string }[] {
  const held = new Set(grim.seats.flatMap((s) => [s.roleId, s.shownRoleId]));
  return grim.script.filter((r) => teams.includes(r.team) && !held.has(r.id));
}
/** Three good characters for bluffs: the Demon's, if chosen, or three nobody has. */
function goodBluffs(grim: Grim, rand: () => number): { ids: string[]; picked: boolean } {
  if ((grim.bluffs ?? []).length >= 3) return { ids: grim.bluffs!.slice(0, 3), picked: false };
  return { ids: shuffled(notInPlay(grim, ['townsfolk', 'outsider']), rand).slice(0, 3).map((r) => r.id), picked: true };
}
/** "You are" with a character (or none) and a thumb, for telling a player of a change. */
const youAre = (roleId: string | null, evil: boolean): WakePanel => panel({ card: 'youAre', roleIds: roleId ? [roleId] : [], signs: [evil ? 'evil' : 'good'] });

/** Information for the holder, with a false answer (and its tokens) for when they're drunk or poisoned. */
function info(
  grim: Grim,
  holder: NSeat,
  roleId: string,
  truth: { panel: Partial<WakePanel>; effects?: NightEffect[] },
  wrong: { panel: Partial<WakePanel>; effects?: NightEffect[]; label: string } | undefined,
  notes: string[],
): NightOutcome {
  return {
    to: [holder.id],
    panels: [panel(truth.panel)],
    effects: truth.effects ?? [],
    notes,
    unreliable: impaired(holder, roleId, grim) ?? undefined,
    alt: wrong && { panels: [panel(wrong.panel)], effects: wrong.effects ?? truth.effects ?? [], label: wrong.label },
  };
}

/**
 * A drunk or poisoned holder's action does nothing: nothing happens, and "anyway" is the false answer to choose. When
 * someone would have been shown something (`to`, `panels`), they're kept as who it goes to, with nothing shown unless
 * the Storyteller picks "anyway". `keep`: happens either way (a once-per-game ability is used up even so).
 */
function inert(off: string, notes: string[], anyway: { effects: NightEffect[]; label: string; to?: string[]; panels?: WakePanel[] }, keep: NightEffect[] = []): NightOutcome {
  const shows = Boolean(anyway.panels?.length && anyway.to?.length);
  return {
    to: shows ? anyway.to! : [],
    panels: [],
    effects: keep,
    notes,
    unreliable: off,
    alt: { panels: shows ? anyway.panels! : [], effects: [...keep, ...anyway.effects], label: anyway.label },
  };
}

/** Drunk or poisoned right now, by any means (the Drunk is drunk), for the Acrobat. Having no ability doesn't count. */
function drunkOrPoisoned(grim: Grim, s: NSeat): string | null {
  if (s.roleId === 'drunk') return 'is the Drunk';
  if (!s.roleId) return null;
  const why = impaired(s, s.roleId, grim);
  return why && /drunk|poison/i.test(why) ? why : null;
}

// ---- borrowed abilities (the Hermit's Outsiders, the Cannibal's lunch)

let borrowing = 0;
/** The holder as if their character were this one, so its rule can be asked (its own drunk/poisoned checks still apply). */
const as = (grim: Grim, holder: NSeat, roleId: string): NSeat => ({ ...holder, roleId, shownRoleId: null, team: teamOf(grim, roleId) });
/**
 * What having other characters' abilities does to everyone else: each one's `protects`, `impairs`, `blocks` and
 * `onDeath`, asked as if the holder had that character. (Guarded, as those rules ask `impaired`, which asks these.)
 */
function borrows(abilities: (grim: Grim, holder: NSeat) => string[]): Pick<NightRole, 'protects' | 'impairs' | 'blocks' | 'onDeath'> {
  function each<T>(grim: Grim, holder: NSeat, fn: (rule: NightRole, me: NSeat) => T | null | undefined): T[] {
    if (borrowing > 2) return [];
    borrowing++;
    try {
      const out: T[] = [];
      for (const id of abilities(grim, holder)) {
        const rule = ruleFor(id);
        const r = rule && fn(rule, as(grim, holder, id));
        if (r) out.push(r);
      }
      return out;
    } finally {
      borrowing--;
    }
  }
  const them = (t: NSeat, holder: NSeat, me: NSeat) => (t.id === holder.id ? me : t);
  return {
    protects: (grim, holder, target, how) => each(grim, holder, (r, me) => r.protects?.(grim, me, them(target, holder, me), how))[0] ?? null,
    impairs: (grim, holder, target) => each(grim, holder, (r, me) => r.impairs?.(grim, me, them(target, holder, me)))[0] ?? null,
    blocks: (grim, holder, target, roleId) => each(grim, holder, (r, me) => r.blocks?.(grim, me, them(target, holder, me), roleId))[0] ?? null,
    onDeath: (grim, holder, target, how) => {
      const all = each(grim, holder, (r, me) => r.onDeath?.(grim, me, them(target, holder, me), how));
      return all.length ? { effects: all.flatMap((x) => x.effects ?? []), notes: all.flatMap((x) => x.notes ?? []) } : null;
    },
  };
}

// ---- the King, the Choirboy, the General, the Princess

/** The dead equal or outnumber the living (Travellers count: they're players), or a Riot or Leviathan's jinx with anyone dead. */
function kingSees(grim: Grim): boolean {
  const dead = grim.seats.filter((s) => s.dead).length;
  if (dead >= grim.seats.length - dead) return true;
  return dead > 0 && grim.seats.some((s) => s.roleId === 'riot' || s.roleId === 'leviathan');
}
/** The King, if the Demon killed them tonight. */
const killedKing = (grim: Grim) => grim.seats.find((s) => s.roleId === 'king' && (grim.demonKills ?? []).includes(s.id));

/** A guess at which team is winning, for the General (the Storyteller judges). */
function winning(grim: Grim): 'good' | 'evil' | 'neither' {
  if (grim.first) return 'neither';
  const ps = players(grim);
  const good = ps.filter((s) => !s.evil);
  const evil = ps.filter((s) => s.evil);
  if (!evil.some((s) => s.team === 'demon' && !s.dead)) return 'good';
  if (ps.filter((s) => !s.dead).length <= 4) return 'evil';
  const share = (list: NSeat[]) => (list.length ? list.filter((s) => !s.dead).length / list.length : 0);
  const d = share(evil) - share(good);
  return d > 0.3 ? 'evil' : d < 0 ? 'good' : 'neither';
}

/**
 * Why the Demon doesn't kill tonight because of the Princess, and whose ability it is: the Princess nominated today's
 * executee on their 1st day, or (the jinx) a Cannibal nominated the Princess, who was executed and died.
 */
function princessTrigger(grim: Grim, holder: NSeat): { by: NSeat; roleId: string; why: string } | null {
  const hanged = grim.executedToday ?? grim.executed;
  const noms = grim.nominations ?? [];
  if (!holder.dead) {
    // (Their 1st day is taken as the first day of the game: a Princess made later is up to the Storyteller.)
    if (grim.night !== 2 || !hanged || !noms.some((v) => v.by === holder.id && v.of === hanged)) return null;
    return { by: holder, roleId: 'princess', why: `${holder.name} nominated ${seatOf(grim, hanged)?.name ?? 'the player'} on their 1st day, who was executed` };
  }
  if (grim.executed !== holder.id) return null;
  const c = grim.seats.find((s) => s.roleId === 'cannibal' && !s.dead && noms.some((v) => v.by === s.id && v.of === holder.id));
  return c ? { by: c, roleId: 'cannibal', why: `${c.name} the Cannibal nominated the Princess, who was executed and died (the jinx)` } : null;
}

// ---- jinxes worth a word

const ALCHEMIST_JINX: Record<string, string> = {
  spy: 'An Alchemist-Spy has no Spy ability, and a Spy is in play: after each execution they may publicly guess a living player as the Spy (if right, the Demon must choose the Spy tonight).',
  widow: 'An Alchemist-Widow has no Widow ability, and a Widow is in play: after each execution they may publicly guess a living player as the Widow (if right, the Demon must choose the Widow tonight).',
  wraith: 'An Alchemist-Wraith has no Wraith ability, and a Wraith is in play: after each execution they may publicly guess a living player as the Wraith (if right, the Demon must choose the Wraith tonight).',
  marionette: 'An Alchemist-Marionette has no Marionette ability, and the Marionette is in play.',
  mastermind: 'An Alchemist-Mastermind has no Mastermind ability, and the Mastermind is not in play.',
  organgrinder: 'With the Organ Grinder ability, the Organ Grinder is in play: if both are sober, both are drunk.',
  summoner: 'The Alchemist-Summoner gets no bluffs, and chooses which Demon but not which player; if they die first, evil wins.',
  boffin: 'With the Boffin ability, the Alchemist doesn’t learn which ability the Demon has.',
};
const PLAGUE_JINX: Record<string, string> = {
  baron: 'The Baron ability: up to two players become Outsiders.',
  boomdandy: 'The Boomdandy ability: a player becomes the Boomdandy.',
  eviltwin: 'The Evil Twin ability: a player becomes the Evil Twin.',
  fearmonger: 'The Fearmonger ability: a Minion gains it, and learns this.',
  goblin: 'The Goblin ability: a Minion gains it, and learns this.',
  marionette: 'The Marionette ability: one of the Demon’s good neighbours becomes the Marionette.',
  scarletwoman: 'The Scarlet Woman ability: a Minion gains it, and learns this.',
  spy: 'The Spy ability: a Minion gains it, and learns this.',
  wraith: 'The Wraith ability: a Minion gains it, and learns this.',
};

/** The Carousel's Townsfolk and Outsiders (the experimental characters). */
export const CAROUSEL_GOOD: Record<string, NightRole> = {
  // ---------------------------------------------------------------- Townsfolk: first-night information
  steward: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      const pool = othersOf(grim, holder);
      const right = pool.find((s) => hasToken(s, 'steward', 'Know')) ?? pick(pool.filter((s) => !seemsEvil(grim, s)), rand);
      if (!right) return nothing('No other good player to show.');
      const wrong = pick(pool.filter((s) => seemsEvil(grim, s) && s !== right), rand);
      return info(
        grim,
        holder,
        'steward',
        { panel: { seatIds: [right.id] }, effects: [tok(right.id, 'steward', 'Know')] },
        wrong && { panel: { seatIds: [wrong.id] }, effects: [tok(wrong.id, 'steward', 'Know')], label: `Show ${wrong.name} (evil)` },
        [`${who(grim, right)} is good.`, ...sideNotes(grim, pool)],
      );
    },
  },
  knight: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      const pool = othersOf(grim, holder);
      // Reminders already placed are followed.
      const placed = pool.filter((s) => hasToken(s, 'knight', 'Know')).slice(0, 2);
      const two = [...placed, ...shuffled(pool.filter((s) => s.team !== 'demon' && !placed.includes(s)), rand)].slice(0, 2);
      if (two.length < 2) return nothing('Not enough players who aren’t the Demon to show two.');
      const demon = pick(pool.filter((s) => s.team === 'demon'), rand);
      const other = pick(pool.filter((s) => s.team !== 'demon'), rand);
      const wrong = demon && other ? shuffled([demon, other], rand) : [];
      return info(
        grim,
        holder,
        'knight',
        { panel: { seatIds: shuffled(two, rand).map((s) => s.id) }, effects: know('knight', two) },
        wrong.length === 2 ? { panel: { seatIds: wrong.map((s) => s.id) }, effects: know('knight', wrong), label: `Include the Demon (${demon!.name})` } : undefined,
        [`Neither ${two.map((s) => who(grim, s)).join(' nor ')} is the Demon.`, ...registerNotes(grim, pool, 'demon')],
      );
    },
  },
  noble: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      const pool = othersOf(grim, holder);
      const evil = pool.filter((s) => seemsEvil(grim, s));
      const good = pool.filter((s) => !seemsEvil(grim, s));
      const placed = pool.filter((s) => hasToken(s, 'noble', 'Know'));
      const villain = pick(evil, rand);
      const three = placed.length === 3 ? placed : villain ? [villain, ...shuffled(good, rand).slice(0, 2)] : [];
      if (three.length < 3) return nothing('Not enough players to show 3 with exactly 1 evil.');
      // False: none evil, or two.
      const wrong = good.length >= 3 ? shuffled(good, rand).slice(0, 3) : evil.length >= 2 && good.length ? [...shuffled(evil, rand).slice(0, 2), good[0]] : [];
      const bad = three.filter((s) => seemsEvil(grim, s));
      return info(
        grim,
        holder,
        'noble',
        { panel: { seatIds: shuffled(three, rand).map((s) => s.id) }, effects: know('noble', three) },
        wrong.length === 3 ? { panel: { seatIds: shuffled(wrong, rand).map((s) => s.id) }, effects: know('noble', wrong), label: good.length >= 3 ? 'Three good players' : 'Two evil players among them' } : undefined,
        [`${three.map((s) => who(grim, s)).join(', ')}: ${bad.length === 1 ? `${bad[0].name} is the evil one` : `${bad.length} of them are evil`}.`, ...sideNotes(grim, three)],
      );
    },
  },
  shugenja: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      const n = grim.seats.length;
      const i = grim.seats.findIndex((s) => s.id === holder.id);
      // Clockwise is on round the circle (the seats are in clockwise order); dead players count, Travellers too.
      for (let d = 1; d < n; d++) {
        const cw = grim.seats[(i + d) % n];
        const acw = grim.seats[(((i - d) % n) + n) % n];
        const c = cw.id !== holder.id && seemsEvil(grim, cw);
        const a = acw.id !== holder.id && seemsEvil(grim, acw);
        if (!c && !a) continue;
        // Evil both ways (or one player straight across): equidistant, so either answer is true.
        const tie = c && a;
        const way = tie ? pick(['clockwise', 'anticlockwise'], rand)! : c ? 'clockwise' : 'anticlockwise';
        const other = way === 'clockwise' ? 'anticlockwise' : 'clockwise';
        const near = grim.seats.filter((s) => s.id !== holder.id && seatDistance(grim, holder.id, s.id) <= d);
        const found = tie ? `${cw === acw ? cw.name : `${cw.name} and ${acw.name}`} ${cw === acw ? 'is' : 'are both'} ${d} seat${d === 1 ? '' : 's'} away either way round, so either answer is true (this one was picked at random).` : `${(c ? cw : acw).name} is the closest evil player, ${d} seat${d === 1 ? '' : 's'} ${way}.`;
        return info(grim, holder, 'shugenja', { panel: { signs: [way] } }, { panel: { signs: [other] }, label: `Point ${other}` }, [found, ...sideNotes(grim, near)]);
      }
      return nothing('No evil player to point to.');
    },
  },
  pixie: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      const pool = othersOf(grim, holder);
      const t = pool.find((s) => hasToken(s, 'pixie', 'Mad')) ?? pick(pool.filter((s) => s.team === 'townsfolk'), rand);
      if (!t?.roleId) return nothing('No other Townsfolk is in play to show.');
      const wrong = pick(notInPlay(grim, ['townsfolk']), rand) ?? otherCharacter(grim, [t.roleId, 'pixie'], rand, ['townsfolk']);
      return info(
        grim,
        holder,
        'pixie',
        { panel: { roleIds: [t.roleId] }, effects: [tok(t.id, 'pixie', 'Mad')] },
        wrong && { panel: { roleIds: [wrong.id] }, effects: [], label: `Show the ${wrong.name} (not in play)` },
        [`${who(grim, t)}. If the Pixie is mad about being the ${roleName(grim, t.roleId)}, they gain that ability when ${t.name} dies.`, ...registerNotes(grim, pool, 'townsfolk')],
      );
    },
    // The MAD player dying: whether the Pixie was mad enough is the Storyteller's call.
    onDeath: (grim, holder, target) =>
      hasToken(target, 'pixie', 'Mad') && target.id !== holder.id && !holder.dead && !impaired(holder, 'pixie', grim)
        ? { notes: [`${target.name} was the Pixie’s MAD player: if ${holder.name} has been mad about being the ${roleName(grim, target.roleId)}, they now have that ability (put HAS ABILITY on them).`] }
        : null,
  },
  bountyhunter: {
    late: true,
    idle: (grim, holder) => {
      if (grim.first) return null;
      const known = withToken(grim, 'bountyhunter', 'Know').filter((s) => s.id !== holder.id);
      if (!known.length) return 'Nobody is marked KNOW (put it on the evil player they learnt).';
      if (known.some((s) => !s.dead)) return 'The player they know is alive.';
      return known.some((s) => grim.diedToday.includes(s.id)) ? null : 'The player they know didn’t die today or tonight.';
    },
    outcome: (grim, holder, _c, rand) => {
      const pool = othersOf(grim, holder);
      // They can't learn the same evil player twice: everyone they've known keeps a KNOW reminder.
      const knownIds = new Set(withToken(grim, 'bountyhunter', 'Know').map((s) => s.id));
      const fresh = pool.filter((s) => seemsEvil(grim, s) && !knownIds.has(s.id));
      const t = grim.first ? (pool.find((s) => knownIds.has(s.id)) ?? pick(fresh, rand)) : (pick(fresh.filter((s) => !s.dead), rand) ?? pick(fresh, rand));
      const notes: string[] = [];
      if (grim.first) {
        const turned = grim.seats.filter((s) => s.team === 'townsfolk' && s.evil);
        notes.push(turned.length ? `${names(turned)} is the evil Townsfolk (their own screen shows them evil).` : 'One Townsfolk should be evil (the Bounty Hunter’s setup), and none is: make one evil in the grimoire.');
      }
      if (!t) return nothing(...notes, 'No other evil player to show.');
      const wrong = pick(pool.filter((s) => !seemsEvil(grim, s) && !knownIds.has(s.id)), rand);
      const mark = (s: NSeat) => (hasToken(s, 'bountyhunter', 'Know') ? [] : [tok(s.id, 'bountyhunter', 'Know', false)]);
      return info(
        grim,
        holder,
        'bountyhunter',
        { panel: { seatIds: [t.id] }, effects: mark(t) },
        wrong && { panel: { seatIds: [wrong.id] }, effects: mark(wrong), label: `Point to ${wrong.name} (good)` },
        [`${who(grim, t)} is evil.`, ...notes, ...sideNotes(grim, pool)],
      );
    },
  },

  // ---------------------------------------------------------------- Townsfolk: information each night
  highpriestess: {
    outcome: (grim, holder, _c, rand) => {
      const [a, b] = shuffled(grim.seats.filter((s) => s.id !== holder.id), rand);
      if (!a) return nothing('Nobody else to point to.');
      return info(grim, holder, 'highpriestess', { panel: { seatIds: [a.id] } }, b && { panel: { seatIds: [b.id] }, label: `Point to ${b.name}` }, [
        `Your call: point to whoever you believe they should talk to most (alive or dead). ${a.name} was picked at random: Edit first to change it.`,
      ]);
    },
  },
  balloonist: {
    outcome: (grim, holder, _c, rand) => {
      const pool = othersOf(grim, holder);
      const last = pool.find((s) => hasToken(s, 'balloonist', 'Know'));
      const before = !grim.first && last ? last.team : null;
      const fits = before ? pool.filter((s) => s.team !== before) : pool;
      const t = pick(fits.filter((s) => s !== last), rand) ?? pick(fits, rand);
      if (!t) return nothing('Nobody of a different character type to show.');
      const wrong = before ? pick(pool.filter((s) => s.team === before), rand) : pick(pool.filter((s) => s !== t), rand);
      const said = (s: NSeat) => `${s.name}, a${s.team === 'outsider' ? 'n' : ''} ${TYPE_WORD[s.team ?? ''] ?? 'Traveller'}`;
      return info(
        grim,
        holder,
        'balloonist',
        { panel: { seatIds: [t.id] }, effects: [tok(t.id, 'balloonist', 'Know')] },
        wrong && { panel: { seatIds: [wrong.id] }, effects: [tok(wrong.id, 'balloonist', 'Know')], label: before ? `Point to ${wrong.name} (same type as last night)` : `Point to ${wrong.name}` },
        [
          before ? `Last night: ${said(last!)}. Tonight: ${said(t)}.` : `Any player will do tonight: ${said(t)}.`,
          ...(before ? ['(Going by the character the KNOW player has now.)'] : []),
          ...typeNotes(grim, [t, ...(last ? [last] : [])]),
        ],
      );
    },
  },
  general: {
    outcome: (grim, holder, _c, rand) => {
      const v = winning(grim);
      // No thumb to the side among the signs: "neither" is said in words.
      const show = (x: string): Partial<WakePanel> => (x === 'neither' ? { text: 'Neither team is winning (a thumb to the side).' } : { signs: [x] });
      const wrong = pick(['good', 'evil', 'neither'].filter((x) => x !== v), rand)!;
      return info(grim, holder, 'general', { panel: show(v) }, { panel: show(wrong), label: `Say ${wrong}` }, [
        `Your judgement: which team do you believe is winning? This guess (${v}) only goes by who is still alive.`,
      ]);
    },
  },
  villageidiot: {
    ask: () => ask1('Whose alignment do you want to learn?'),
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('They chose nobody.');
      const notes = [`${who(grim, t)} is ${seemsEvil(grim, t) ? 'evil' : 'good'}.`, ...sideNotes(grim, [t])];
      // With more than one Village Idiot, one of the extras is drunk: the last round the circle, unless one is marked.
      const vis = holdersOf(grim, 'villageidiot');
      const effects: NightEffect[] = [];
      let drunkHere: string | undefined;
      if (vis.length > 1 && !vis.some((v) => hasToken(v, 'villageidiot', 'Drunk'))) {
        const sot = vis[vis.length - 1];
        notes.push(`There are ${vis.length} Village Idiots, so one is drunk: ${sot.name} (the DRUNK reminder goes on them; move it if you like).`);
        if (sot.id === holder.id) {
          effects.push(tok(holder.id, 'villageidiot', 'Drunk'));
          drunkHere = 'is the drunk Village Idiot';
        }
      }
      const evil = seemsEvil(grim, t);
      return {
        to: [holder.id],
        panels: [panel({ signs: [evil ? 'evil' : 'good'] })],
        effects,
        notes,
        unreliable: impaired(holder, 'villageidiot', grim) ?? drunkHere,
        alt: { panels: [panel({ signs: [evil ? 'good' : 'evil'] })], effects, label: `Say ${evil ? 'good' : 'evil'}` },
      };
    },
  },
  king: {
    idle: (grim) => (grim.first ? (living(grim, 'demon').length ? null : 'No living Demon to tell.') : kingSees(grim) ? null : 'The dead don’t yet equal or outnumber the living.'),
    // The first night the Demon learns who the King is (before any question of its own).
    informs: (grim) => (grim.first ? living(grim, 'demon').map((s) => s.id) : []),
    outcome: (grim, holder, _c, rand) => {
      if (grim.first) {
        const demons = living(grim, 'demon');
        const shown = [panel({ card: 'thisPlayerIs', roleIds: ['king'], seatIds: [holder.id] })];
        const notes = [`The Demon (${names(demons)}) learns that ${holder.name} is the King.`];
        if (grim.seats.some((s) => s.roleId === 'lunatic' && !s.dead)) notes.push('The Lunatic thinks they’re the Demon: show them a King too by hand, if you like.');
        const off = impaired(holder, 'king', grim);
        if (off) return inert(off, [`${holder.name} ${off}, so there’s no King for the Demon to learn.`], { effects: [], label: 'Tell the Demon anyway', to: demons.map((s) => s.id), panels: shown });
        return { to: demons.map((s) => s.id), panels: shown, effects: [], notes };
      }
      const alive = grim.seats.filter((s) => !s.dead && s.id !== holder.id && s.roleId);
      const t = pick(alive.filter((s) => s.team !== null), rand) ?? pick(alive, rand);
      if (!t?.roleId) return nothing('No other living character to show.');
      const living_ = new Set(grim.seats.filter((s) => !s.dead).map((s) => s.roleId));
      const wrong = pick(grim.script.filter((r) => r.team !== 'fabled' && r.team !== 'loric' && r.team !== 'traveller' && !living_.has(r.id)), rand);
      const dead = grim.seats.filter((s) => s.dead).length;
      return info(
        grim,
        holder,
        'king',
        { panel: { roleIds: [t.roleId] } },
        wrong && { panel: { roleIds: [wrong.id] }, label: `Show the ${wrong.name} (not alive)` },
        [`${dead} dead, ${grim.seats.length - dead} alive. ${who(grim, t)} is alive.`, ...registerNotes(grim, alive, 'townsfolk'), ...registerNotes(grim, alive, 'demon')],
      );
    },
  },
  choirboy: {
    late: true,
    idle: (grim) => (grim.first ? 'Not tonight.' : killedKing(grim) ? null : 'The Demon didn’t kill the King tonight.'),
    outcome: (grim, holder, _c, rand) => {
      const king = killedKing(grim)!;
      const pool = othersOf(grim, holder);
      const demons = pool.filter((s) => s.team === 'demon');
      const t = demons.find((s) => !s.dead) ?? demons[0];
      if (!t) return nothing('No Demon to point to.');
      const wrong = pick(pool.filter((s) => s.team !== 'demon' && s.id !== king.id), rand);
      return info(grim, holder, 'choirboy', { panel: { seatIds: [t.id] } }, wrong && { panel: { seatIds: [wrong.id] }, label: `Point to ${wrong.name}` }, [
        `The Demon killed ${king.name}, the King: ${who(grim, t)} is the Demon.`,
        ...registerNotes(grim, pool, 'demon'),
      ]);
    },
  },

  // ---------------------------------------------------------------- Townsfolk: abilities that do things
  preacher: {
    ask: () => ask1('Which player do you choose? A Minion, if chosen, loses their ability.'),
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('They chose nobody.');
      const notes = [...registerNotes(grim, [t], 'minion'), ...registerNotes(grim, [t], 'townsfolk'), ...registerNotes(grim, [t], 'outsider')];
      if (t.roleId === 'legion') notes.push('Legion keeps its ability (the jinx), but the Preacher might learn they’re Legion.');
      if (t.team !== 'minion') return nothing(`${who(grim, t)} isn’t a Minion: nothing happens (the Preacher learns nothing).`, ...notes);
      if (t.roleId === 'vizier') notes.push('The Vizier learns they lost their ability, and can’t die during the day (the jinx).');
      if (t.roleId === 'summoner' && !t.dead) notes.push('While the living Summoner has no ability, the Storyteller has the Summoner ability (the jinx).');
      const shown = [panel({ card: 'selectedYou', roleIds: ['preacher'] })];
      const mark = hasToken(t, 'preacher', 'No Ability') ? [] : [tok(t.id, 'preacher', 'No Ability', false)];
      const off = impaired(holder, 'preacher', grim);
      if (off) return inert(off, [`The Preacher ${off}: ${t.name} keeps their ability and isn’t told.`, ...notes], { effects: mark, label: 'Take their ability anyway', to: [t.id], panels: shown });
      return {
        to: [t.id],
        panels: shown,
        effects: mark,
        notes: [`${who(grim, t)} is a Minion: they learn the Preacher chose them, and have no ability while the Preacher lives and is sober.`, ...notes],
      };
    },
    // A chosen Minion's ability does nothing, so long as the Preacher lives and is sober (it comes back otherwise).
    impairs: (grim, holder, target) => {
      if (target.team !== 'minion' || !hasToken(target, 'preacher', 'No Ability') || holder.dead || borrowing > 2) return null;
      borrowing++;
      try {
        return impaired(holder, 'preacher', grim) ? null : 'has no ability (the Preacher chose them)';
      } finally {
        borrowing--;
      }
    },
  },
  cultleader: {
    outcome: (grim, holder) => {
      const next = aliveNeighbours(grim, holder.id);
      if (!next.length) return nothing('No living neighbour.');
      const sides = [...new Set(next.map((s) => seemsEvil(grim, s)))];
      const word = (evil: boolean) => (evil ? 'evil' : 'good');
      const notes = [`Living neighbours: ${next.map((s) => `${s.name} (${word(seemsEvil(grim, s))})`).join(' & ')}.`, ...sideNotes(grim, next)];
      const turn = sides.find((e) => e !== holder.evil);
      const turned = (evil: boolean) => ({ panels: [youAre(null, evil)], effects: [{ k: 'align' as const, seatId: holder.id, evil }] });
      const off = impaired(holder, 'cultleader', grim);
      if (off) {
        notes.unshift(`The Cult Leader ${off}, so they stay ${word(holder.evil)}.`);
        return turn === undefined ? { to: [], panels: [], effects: [], notes, unreliable: off } : inert(off, notes, { ...turned(turn), label: `Turn them ${word(turn)} anyway`, to: [holder.id] });
      }
      if (turn === undefined) return nothing(`They stay ${word(holder.evil)}, so they aren’t woken.`, ...notes);
      // Both neighbours the other side: they turn. One each: your choice (staying, not woken, unless you pick the turn).
      if (sides.length === 1) return { to: [holder.id], panels: turned(turn).panels, effects: turned(turn).effects, notes: [`They become ${word(turn)}: show YOU ARE and the thumb.`, ...notes] };
      return {
        to: [holder.id],
        panels: [],
        effects: [],
        notes: [`One neighbour is good and one evil, so it’s your choice: they stay ${word(holder.evil)} (not woken), or become ${word(turn)}.`, ...notes],
        alt: { ...turned(turn), label: `Turn them ${word(turn)}` },
        unreliable: 'has a good and an evil living neighbour (your choice)',
      };
    },
  },
  acrobat: {
    idle: onlyAt('other'),
    nightly: ['Chosen'],
    ask: () => ask1('Which player do you choose? If they are or become drunk or poisoned tonight, you die.'),
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('They chose nobody.');
      const mark = tok(t.id, 'acrobat', 'Chosen');
      const why = drunkOrPoisoned(grim, t);
      const dies: NightEffect = { k: 'kill', seatId: holder.id, by: 'acrobat' };
      const off = impaired(holder, 'acrobat', grim);
      if (off) return inert(off, [`The Acrobat ${off}, so they can’t die of their own ability.${why ? ` (${t.name} ${why}.)` : ''}`], { effects: [dies], label: 'The Acrobat dies anyway' }, [mark]);
      if (why) {
        const k = killOutcome(grim, holder, 'acrobat', [holder.id], false);
        return { ...k, effects: [mark, ...k.effects], notes: [`${t.name} ${why}, so the Acrobat dies.`, ...k.notes] };
      }
      // Later tonight is still to come: "who dies" stays open for the Storyteller.
      return {
        to: [],
        panels: [],
        effects: [mark],
        notes: [`${t.name} is sober and healthy for now. If they become drunk or poisoned later tonight (a Pukka, a Sweetheart’s death…), the Acrobat dies: choose them below, or mark it by hand.`],
        pickVictim: true,
      };
    },
  },
  lycanthrope: {
    idle: onlyAt('other'),
    nightly: ['Dead'],
    ask: () => ask1('Which living player do you choose? If they are good, they die.', { only: 'alive' }),
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('They chose nobody.');
      const notes = sideNotes(grim, [t]);
      if (!grim.seats.some((s) => hasToken(s, 'lycanthrope', 'Faux Paw'))) notes.push('No one has the FAUX PAW: one good player should register as evil (put it on them).');
      if (t.dead) return nothing(`${t.name} is already dead, so nothing happens.`);
      const kill = killOutcome(grim, holder, 'lycanthrope', [t.id], false);
      const died = kill.effects.some((e) => e.k === 'kill' && e.seatId === t.id);
      // The DEAD reminder on whoever the Lycanthrope killed is what stops the Demon's kill (its `protects`).
      const killing = [...kill.effects, ...(died ? [tok(t.id, 'lycanthrope', 'Dead')] : [])];
      if (seemsEvil(grim, t)) {
        // A Spy might register as good, and die.
        const mayDie = registerNotes(grim, [t], 'good').length > 0 && !impaired(holder, 'lycanthrope', grim);
        return {
          to: [],
          panels: [],
          effects: [],
          notes: [`${who(grim, t)} ${t.evil ? 'is evil' : 'registers as evil (the Faux Paw)'}: nothing happens, and the Demon kills as normal.`, ...notes],
          ...(mayDie ? { alt: { panels: [], effects: killing, label: `${t.name} registers as good: they die` }, unreliable: `chose ${t.name}, who might register as good` } : {}),
        };
      }
      if (kill.unreliable) return { ...kill, alt: kill.alt && { ...kill.alt, effects: [...kill.alt.effects, tok(t.id, 'lycanthrope', 'Dead')] }, notes: [...kill.notes, ...notes] };
      // A Recluse might register as evil, and live.
      const mayLive = registerNotes(grim, [t], 'evil').length > 0;
      return {
        ...kill,
        effects: killing,
        notes: [died ? `${who(grim, t)} is good: they die, and the Demon doesn’t kill tonight.` : `${who(grim, t)} is good but doesn’t die, so the Demon may still kill tonight.`, ...kill.notes, ...notes],
        ...(mayLive ? { alt: { panels: [], effects: [], label: `${t.name} registers as evil: nothing happens` }, unreliable: `chose ${t.name}, who might register as evil` } : {}),
      };
    },
    protects: (grim, _holder, _target, how) => (how.demon && how.night && grim.seats.some((s) => hasToken(s, 'lycanthrope', 'Dead')) ? 'is spared: the Demon doesn’t kill tonight (the Lycanthrope killed)' : null),
  },
  engineer: {
    idle: (grim, holder) =>
      grim.seats.some((s) => s.roleId === 'legion') ? 'Legion is in play, so the Engineer has no ability (the jinx: they start knowing this).' : unlessToken('engineer', 'No Ability')(grim, holder),
    ask: (grim) => {
      const n = Math.max(1, players(grim).filter((s) => s.team === 'minion').length);
      return askCharacter(
        n === 1
          ? 'Once per game: do you want to choose which Minion or which Demon is in play? Choose one, or none.'
          : `Once per game: do you want to choose which ${n} Minions are in play, or which Demon (choose it, and any ${n - 1} other${n > 2 ? 's' : ''} to make up the count)? Or none.`,
        { optional: true, teams: ['minion', 'demon'], count: n },
      );
    },
    outcome: (grim, holder, choices) => {
      const picks = (choices[holder.id]?.roleIds ?? []).filter((id) => teamOf(grim, id) === 'minion' || teamOf(grim, id) === 'demon');
      if (!picks.length) return nothing('The Engineer chose not to use their ability.');
      const used = tok(holder.id, 'engineer', 'No Ability', false);
      const changes: { seat: NSeat; to: string }[] = [];
      const notes: string[] = [];
      const demon = picks.find((id) => teamOf(grim, id) === 'demon');
      if (demon) {
        // Minions or a Demon, not both: a Demon chosen means the Demon changes.
        const demons = players(grim).filter((s) => s.team === 'demon');
        for (const d of demons) if (d.roleId !== demon) changes.push({ seat: d, to: demon });
        notes.push(`The Engineer chose the ${roleName(grim, demon)} as the Demon.${picks.length > 1 ? ' (The other characters chosen don’t count.)' : ''}`);
      } else {
        const minions = players(grim).filter((s) => s.team === 'minion');
        const wanted = [...new Set(picks)];
        const staying = minions.filter((m) => wanted.includes(m.roleId!));
        const spare = wanted.filter((id) => !staying.some((m) => m.roleId === id));
        minions.filter((m) => !staying.includes(m)).forEach((m, i) => spare[i] && changes.push({ seat: m, to: spare[i] }));
        notes.push(`The Engineer chose ${wanted.map((id) => `the ${roleName(grim, id)}`).join(' & ')} as the Minions (who becomes which is yours to change).`);
        if (wanted.length !== minions.length) notes.push(`They should choose as many Minions as there are (${minions.length}).`);
      }
      for (const c of changes) notes.push(`${who(grim, c.seat)} becomes the ${roleName(grim, c.to)}.`);
      if (!changes.length) notes.push('Nobody changes character.');
      if (changes.some((c) => c.seat.roleId === 'summoner' && !c.seat.dead)) notes.push('The living Summoner leaves play, so the Storyteller has the Summoner ability (the jinx).');
      const effects: NightEffect[] = changes.map((c) => ({ k: 'become', seatId: c.seat.id, roleId: c.to }));
      const off = impaired(holder, 'engineer', grim);
      if (off) {
        const one = changes.length === 1 ? changes[0] : undefined;
        return inert(
          off,
          [`The Engineer ${off}: nobody changes character, but the ability is used.${changes.length > 1 ? ' (Changing them anyway? Tell each their new character by hand.)' : ''}`, ...notes],
          { effects, label: 'Change them anyway', to: one ? [one.seat.id] : undefined, panels: one ? [youAre(one.to, one.seat.evil)] : undefined },
          [used],
        );
      }
      return { to: [], panels: [], effects: [used, ...effects], tell: changes.map((c) => c.seat.id), notes };
    },
  },
  nightwatchman: {
    idle: unlessToken('nightwatchman', 'No Ability'),
    ask: () => ask1('Once per game: do you want to choose a player, who learns you are the Nightwatchman?', { optional: true }),
    outcome: (grim, holder, choices, rand) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('They chose nobody: the ability is kept.');
      const used = tok(holder.id, 'nightwatchman', 'No Ability', false);
      const shown = (seat: string) => [panel({ card: 'thisPlayerIs', roleIds: ['nightwatchman'], seatIds: [seat] })];
      const off = impaired(holder, 'nightwatchman', grim);
      if (off) return inert(off, [`The Nightwatchman ${off}: ${t.name} isn’t woken and learns nothing, but the ability is used.`], { effects: [], label: `Show ${t.name} anyway`, to: [t.id], panels: shown(holder.id) }, [used]);
      // It's a Townsfolk's information, even if someone else is shown it: the Vortox makes it false.
      const vortox = falsified(grim, holder);
      const other = pick(grim.seats.filter((s) => s.id !== holder.id && s.id !== t.id), rand);
      return {
        to: [t.id],
        panels: shown(holder.id),
        effects: [used],
        notes: [`${t.name} learns that ${holder.name} is the Nightwatchman.`],
        alt: other && { panels: shown(other.id), effects: [used], label: `Point to ${other.name} instead` },
        ...(vortox && other ? { unreliable: vortox, preferAlt: true } : {}),
      };
    },
  },
  huntsman: {
    idle: unlessToken('huntsman', 'No Ability'),
    ask: () => ask1('Once per game: do you want to choose a living player? The Damsel, if chosen, becomes a Townsfolk.', { optional: true, only: 'alive' }),
    outcome: (grim, holder, choices, rand) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('They chose nobody: the ability is kept.');
      const used = tok(holder.id, 'huntsman', 'No Ability', false);
      if (t.roleId !== 'damsel') return { to: [], panels: [], effects: [used], notes: [`${who(grim, t)} isn’t the Damsel: nothing happens, and the ability is used.`] };
      // A not-in-play Townsfolk, the Storyteller's choice: not a bluff if there's another.
      const free = notInPlay(grim, ['townsfolk']);
      const into = pick(free.filter((r) => !(grim.bluffs ?? []).includes(r.id)), rand) ?? pick(free, rand);
      if (!into) return { to: [], panels: [], effects: [used], notes: [`${t.name} is the Damsel, but every Townsfolk is in play: choose one for them by hand.`] };
      const change: NightEffect = { k: 'become', seatId: t.id, roleId: into.id };
      const off = impaired(holder, 'huntsman', grim);
      if (off) return inert(off, [`The Huntsman ${off}: ${t.name} stays the Damsel, but the ability is used.`], { effects: [change], label: 'Make them a Townsfolk anyway', to: [t.id], panels: [youAre(into.id, t.evil)] }, [used]);
      return { to: [], panels: [], effects: [used, change], tell: [t.id], notes: [`${t.name} is the Damsel: they become the ${into.name} (any not-in-play Townsfolk: work it out again for another) and are told.`] };
    },
  },
  princess: {
    wakesDead: true,
    nightly: ["Doesn't Kill"],
    idle: (grim, holder) => {
      if (grim.first) return 'Not tonight.';
      if (princessTrigger(grim, holder)) return null;
      if (holder.dead) return `${holder.name} is dead.`;
      return grim.night !== 2 ? 'Only the night after their 1st day.' : 'They didn’t nominate the player executed today.';
    },
    outcome: (grim, holder) => {
      const t = princessTrigger(grim, holder);
      if (!t) return nothing('Nothing happens.');
      const demons = living(grim, 'demon');
      const marks = demons.map((d) => tok(d.id, 'princess', "Doesn't Kill", false));
      const off = impaired(t.by, t.roleId, grim);
      if (off) return inert(off, [`${t.why}, but the ${roleName(grim, t.roleId)} ${off}: the Demon kills as normal.`], { effects: marks, label: 'The Demon doesn’t kill anyway' });
      return { to: [], panels: [], effects: marks, notes: [`${t.why}: the Demon doesn’t kill tonight (wake it as normal, but nobody dies to its ability).`] };
    },
    protects: (grim, _holder, _target, how) => (how.demon && how.night && grim.seats.some((s) => hasToken(s, 'princess', "Doesn't Kill")) ? 'is spared: the Demon doesn’t kill tonight (the Princess)' : null),
  },
  alchemist: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      // Which Minion ability they have is kept as that Minion's IS THE ALCHEMIST reminder on them.
      const marked = holder.reminders.find((r) => r.text === 'Is The Alchemist' && teamOf(grim, r.roleId) === 'minion')?.roleId;
      const minions = grim.script.filter((r) => r.team === 'minion');
      const choice = marked ?? (pick(notInPlay(grim, ['minion']), rand) ?? pick(minions, rand))?.id;
      if (!choice) return nothing('No Minion on the script to give the Alchemist.');
      const name = roleName(grim, choice);
      const wrong = pick(minions.filter((r) => r.id !== choice), rand);
      const effects = marked ? [] : [tok(holder.id, choice, 'Is The Alchemist')];
      return info(grim, holder, 'alchemist', { panel: { card: 'youAre', roleIds: [choice] }, effects }, wrong && { panel: { card: 'youAre', roleIds: [wrong.id] }, effects, label: `Show the ${wrong.name}` }, [
        `The Alchemist has the ${name} ability (usually a not-in-play Minion: change the reminder on them to give another).`,
        `Wake them whenever the ${name} would act, as if they were a Minion (the automated night doesn’t yet): you may ask them to choose again.`,
        ...(ALCHEMIST_JINX[choice] ? [ALCHEMIST_JINX[choice]] : []),
      ]);
    },
  },
  amnesiac: {
    outcome: (_grim, holder) => ({
      to: [],
      panels: [],
      effects: [],
      notes: [`${holder.name}’s ability is whatever you decided for the Amnesiac: the game can’t work it out. If it does anything tonight, do it by hand (the wake screen), then carry on.`],
    }),
  },
  farmer: {
    late: true,
    wakesDead: true,
    idle: (grim, holder) => (grim.first ? 'Not tonight.' : grim.diedTonight.includes(holder.id) ? null : 'The Farmer didn’t die tonight.'),
    outcome: (grim, holder, _c, rand) => {
      const t = pick(players(grim).filter((s) => !s.dead && !s.evil && s.id !== holder.id && s.roleId !== 'farmer'), rand);
      const jinx = grim.seats.some((s) => s.roleId === 'riot' || s.roleId === 'leviathan') ? ['(With Riot or the Leviathan, a chosen Farmer uses this ability but doesn’t die: the jinx.)'] : [];
      if (!t) return nothing('No living good player to become a Farmer.', ...jinx);
      const change: NightEffect = { k: 'become', seatId: t.id, roleId: 'farmer' };
      const off = impaired(holder, 'farmer', grim);
      if (off) return inert(off, [`The Farmer ${off}, so nobody becomes a Farmer.`, ...jinx], { effects: [change], label: `Make ${t.name} a Farmer anyway`, to: [t.id], panels: [youAre('farmer', t.evil)] });
      return { to: [], panels: [], effects: [change], tell: [t.id], notes: [`The Farmer died tonight: ${who(grim, t)} becomes a Farmer (any living good player: work it out again for another).`, ...jinx] };
    },
  },
  banshee: {
    wakesDead: true,
    idle: (grim, holder) => (grim.first ? 'Not tonight.' : (grim.demonKills ?? []).includes(holder.id) ? null : 'The Demon didn’t kill the Banshee tonight.'),
    outcome: (grim, holder) => {
      const mark = tok(holder.id, 'banshee', 'Has Ability');
      const off = impaired(holder, 'banshee', grim);
      if (off) return inert(off, [`The Banshee ${off}: nothing is announced, and they gain no extra nominations or votes.`], { effects: [mark], label: 'Give them the ability anyway' });
      return {
        to: [],
        panels: [],
        effects: [mark],
        notes: [`${holder.name}, the Banshee, was killed by the Demon: announce at dawn that the Banshee has died. From now on they may nominate twice a day and vote twice per nomination.`],
      };
    },
  },
  poppygrower: {
    wakesDead: true,
    idle: (grim, holder) => {
      if (grim.first) return living(grim, 'demon').length ? null : 'No Demon to show the bluffs to.';
      // EVIL WAKES: they died last night after this step had passed, so the evil team learns each other now.
      if (hasToken(holder, 'poppygrower', 'Evil Wakes')) return null;
      if (!holder.dead) return 'The Poppy Grower is alive.';
      return grim.diedToday.includes(holder.id) ? null : 'The Poppy Grower didn’t die today.';
    },
    informs: (grim) => (grim.first ? living(grim, 'demon') : players(grim).filter((s) => s.team === 'minion' || s.team === 'demon')).map((s) => s.id),
    outcome: (grim, holder, _c, rand) => {
      const off = impaired(holder, 'poppygrower', grim);
      if (grim.first) {
        const demons = living(grim, 'demon').map((s) => s.id);
        const b = goodBluffs(grim, rand);
        const shown = [panel({ card: 'notInPlay', roleIds: b.ids })];
        const notes = ['The Minions and Demon don’t learn each other: pass over Minion info and Demon info tonight. The Demon is shown three bluffs.'];
        if (b.picked) notes.push('No bluffs are chosen yet: these three nobody has were picked (set them as the bluffs too).');
        if (grim.script.some((r) => r.id === 'lilmonsta')) notes.push('With Lil’ Monsta: while it and the Poppy Grower live, Minions wake one by one until one takes the Lil’ Monsta token (the jinx).');
        if (off) return inert(off, [`The Poppy Grower ${off}: the Minions and Demon learn each other as usual (Minion info and Demon info).`], { effects: [], label: 'Keep them apart anyway', to: demons, panels: shown });
        const other = shuffled(notInPlay(grim, ['townsfolk', 'outsider']).filter((r) => !b.ids.includes(r.id)), rand).slice(0, 3);
        return { to: demons, panels: shown, effects: [], notes, alt: other.length ? { panels: [panel({ card: 'notInPlay', roleIds: other.map((r) => r.id) })], effects: [], label: 'Three other bluffs' } : undefined };
      }
      const clear: NightEffect[] = hasToken(holder, 'poppygrower', 'Evil Wakes') ? [{ k: 'untoken', roleId: 'poppygrower', text: 'Evil Wakes' }] : [];
      const minions = players(grim).filter((s) => s.team === 'minion');
      const demons = players(grim).filter((s) => s.team === 'demon');
      const evil = [...minions, ...demons].map((s) => s.id);
      const magicians = grim.seats.filter((s) => s.roleId === 'magician' && !s.dead).map((s) => s.id);
      const together = [panel({ card: 'thisIsDemon', seatIds: demons.map((s) => s.id) }), panel({ card: 'theseAreMinions', seatIds: minions.map((s) => s.id) })];
      const notes = [`The Poppy Grower died: the Minions (${names(minions)}) learn the Demon (${names(demons)}), and the Demon learns them. Dead ones too: they’re still on the team.`];
      if (off) return inert(off, [`The Poppy Grower ${off}: the evil team still doesn’t learn each other.`, ...notes], { effects: [], label: 'Show them each other anyway', to: evil, panels: together }, clear);
      if (!magicians.length) return { to: evil, panels: together, effects: clear, notes };
      // The Magician looks like a Demon to the Minions and a Minion to the Demon: each sees their own card.
      return {
        to: evil,
        panels: [panel({ text: 'The Poppy Grower has died: you learn who each other are.' })],
        extra: Object.fromEntries([
          ...minions.map((m) => [m.id, [panel({ card: 'thisIsDemon', seatIds: shuffled([...demons.map((s) => s.id), ...magicians], rand) }), panel({ card: 'theseAreMinions', seatIds: minions.map((s) => s.id) })]]),
          ...demons.map((d) => [d.id, [panel({ card: 'theseAreMinions', seatIds: shuffled([...minions.map((s) => s.id), ...magicians], rand) })]]),
        ]),
        effects: clear,
        notes: [...notes, `The Magician (${names(grim.seats.filter((s) => magicians.includes(s.id)))}) is shown to the Minions as a Demon and to the Demon as a Minion.`],
      };
    },
    // Dying at night, after this step has gone by: the evil team learns each other tonight all the same.
    onDeath: (grim, holder, target) =>
      target.id === holder.id && !grim.first && !impaired(holder, 'poppygrower', grim)
        ? {
            effects: [tok(holder.id, 'poppygrower', 'Evil Wakes')],
            notes: ['The Poppy Grower dies: the Minions and Demon learn who each other are tonight. Their step has passed, so wake them by hand before dawn (otherwise the game does it at the Poppy Grower’s step next night).'],
          }
        : null,
    // While the Poppy Grower has their ability, the Spy doesn't see the grimoire (the jinx; the Widow's is in its own rule).
    blocks: (grim, holder, _target, roleId) => (roleId === 'spy' && !holder.dead && !impaired(holder, 'poppygrower', grim) ? 'doesn’t see the grimoire while the Poppy Grower has their ability (the jinx)' : null),
  },

  // ---------------------------------------------------------------- Townsfolk with no night step of their own
  magician: {
    idle: (grim) => (grim.first ? 'Nobody wakes: the Minions see the Magician as a Demon, and the Demon sees them as a Minion.' : 'Not tonight.'),
  },
  // The Cannibal has the ability of the player who last died by execution (their LUNCH): poisoned if that was an evil player.
  cannibal: (() => {
    const lunch = (grim: Grim) => grim.seats.find((s) => hasToken(s, 'cannibal', 'Lunch'));
    const theirs = borrows((grim, holder) => {
      const l = lunch(grim);
      return l?.roleId && l.roleId !== 'cannibal' && l.id !== holder.id ? [l.roleId] : [];
    });
    return {
      ...theirs,
      impairs: (grim, holder, target) => {
        if (target.id === holder.id && lunch(grim)?.evil) return 'is poisoned (they ate an evil player)';
        return theirs.impairs!(grim, holder, target);
      },
    };
  })(),

  // ---------------------------------------------------------------- Outsiders
  hatter: {
    late: true,
    wakesDead: true,
    idle: (grim, holder) =>
      grim.first
        ? 'Not tonight.'
        : grim.seats.some((s) => s.roleId === 'legion')
          ? 'Legion is in play, so the Hatter has no ability (the jinx).'
          : !grim.diedToday.includes(holder.id)
            ? `${holder.name} didn’t die today or tonight.`
            : null,
    askers: (grim) => [...living(grim, 'minion'), ...living(grim, 'demon')].map((s) => s.id),
    ask: (_grim, asker) => ({
      kind: 'character',
      count: 1,
      optional: true,
      teams: [asker.team === 'demon' ? 'demon' : 'minion'],
      prompt: `The Hatter died: which ${asker.team === 'demon' ? 'Demon' : 'Minion'} do you want to become, if any?`,
    }),
    outcome: (grim, holder, choices) => {
      const effects: NightEffect[] = [];
      const notes: string[] = [];
      for (const [seatId, c] of Object.entries(choices)) {
        const s = seatOf(grim, seatId);
        const to = c.roleIds?.[0];
        if (!s || !to || to === s.roleId) continue;
        effects.push({ k: 'become', seatId, roleId: to });
        notes.push(`${s.name} becomes the ${roleName(grim, to)}.`);
      }
      if (!effects.length) notes.push('Nobody changed character.');
      const off = impaired(holder, 'hatter', grim);
      if (off) return { ...inert(off, [`The Hatter ${off}: nobody changes character.`, ...notes], { effects, label: 'Change them anyway (tell them by hand)' }), alt: effects.length ? { panels: [], effects, label: 'Change them anyway (tell them by hand)' } : undefined };
      return { to: [], panels: [], effects, tell: effects.map((e) => (e as { seatId: string }).seatId), notes };
    },
  },
  ogre: {
    idle: onlyAt('first'),
    ask: () => ask1('Which player do you choose? You become their alignment (you won’t know which).', { notSelf: true }),
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('They chose nobody.');
      const friend = tok(t.id, 'ogre', 'Friend');
      const evil = seemsEvil(grim, t);
      const align = (e: boolean): NightEffect[] => (e === holder.evil ? [] : [{ k: 'align', seatId: holder.id, evil: e }]);
      // Even drunk or poisoned, a real Ogre's choice counts; someone who only thinks they're the Ogre has no ability.
      if (holder.roleId !== 'ogre') {
        const off = impaired(holder, 'ogre', grim)!;
        return inert(off, [`${holder.name} ${off}, so their alignment doesn’t change.`], { effects: align(evil), label: `Make them ${evil ? 'evil' : 'good'} anyway` }, [friend]);
      }
      const sick = impaired(holder, 'ogre', grim);
      const notes = [
        `${who(grim, t)} ${t.evil ? 'is evil' : evil ? 'registers as evil (the Faux Paw)' : 'is good'}: the Ogre ${evil === holder.evil ? 'stays' : 'becomes'} ${evil ? 'evil' : 'good'}, and isn’t told.`,
        ...(sick ? [`(The Ogre ${sick}, but this works even so.)`] : []),
      ];
      // The jinx: a Recluse who registers as evil to the Ogre makes them evil, and they learn it.
      if (registerNotes(grim, [t], 'evil').length && !evil)
        return { to: [holder.id], panels: [], effects: [friend, ...align(false)], notes: [...notes, ...registerNotes(grim, [t], 'evil')], unreliable: `chose ${t.name}, who might register as evil`, alt: { panels: [youAre(null, true)], effects: [friend, ...align(true)], label: `${t.name} registers as evil: the Ogre turns evil, and learns it` } };
      return { to: [], panels: [], effects: [friend, ...align(evil)], notes };
    },
  },
  plaguedoctor: {
    wakesDead: true,
    idle: (grim, holder) => {
      if (grim.first) return 'Not tonight.';
      if (!holder.dead) return 'The Plague Doctor is alive.';
      if (hasToken(holder, 'plaguedoctor', 'Storyteller Ability')) return 'You already have a Minion ability from them.';
      return grim.diedToday.includes(holder.id) ? null : 'The Plague Doctor didn’t die today or tonight.';
    },
    outcome: (grim, holder, _c, rand) => {
      const minion = pick(notInPlay(grim, ['minion']), rand) ?? pick(grim.script.filter((r) => r.team === 'minion'), rand);
      const mark = tok(holder.id, 'plaguedoctor', 'Storyteller Ability');
      const jinxes = Object.entries(PLAGUE_JINX)
        .filter(([id]) => grim.script.some((r) => r.id === id))
        .map(([, why]) => why);
      const notes = [
        `The Plague Doctor died: you gain a Minion ability of your choice${minion ? ` (the ${minion.name}, say)` : ''}. Use it yourself, by hand, whenever it acts.`,
        ...(jinxes.length ? ['The jinxes on this script:', ...jinxes] : []),
      ];
      const off = impaired(holder, 'plaguedoctor', grim);
      if (off) return inert(off, [`The Plague Doctor ${off} as they died, so you gain nothing.`], { effects: [mark], label: 'Gain the ability anyway' });
      return { to: [], panels: [], effects: [mark], notes };
    },
  },
  damsel: {
    idle: (grim) =>
      grim.first
        ? players(grim).some((s) => s.team === 'minion')
          ? null
          : 'No Minions to tell.'
        : 'Nobody wakes: a Damsel the Huntsman chose was told at the Huntsman’s step.',
    informs: (grim) => (grim.first ? players(grim).filter((s) => s.team === 'minion').map((s) => s.id) : []),
    outcome: (grim, _holder, _c, rand) => {
      const minions = players(grim).filter((s) => s.team === 'minion');
      const decoy = pick(notInPlay(grim, ['outsider']).filter((r) => r.id !== 'damsel'), rand);
      return {
        to: minions.map((s) => s.id),
        panels: [panel({ roleIds: ['damsel'], text: 'A Damsel is in play.' })],
        effects: [],
        notes: [`The Minions (${names(minions)}) learn that a Damsel is in play, not who.`, 'If a Minion publicly guesses the Damsel (once), good loses.'],
        alt: decoy && { panels: [panel({ roleIds: [decoy.id], text: `A ${decoy.name} is in play.` })], effects: [], label: `Show the ${decoy.name}` },
      };
    },
    // The jinx: with a Spy or Widow in play, the Damsel is poisoned (the real Damsel only, not a Hermit with the ability).
    impairs: (grim, holder, target) =>
      target.id === holder.id && seatOf(grim, holder.id)?.roleId === 'damsel' && grim.seats.some((s) => s.roleId === 'spy' || s.roleId === 'widow')
        ? 'is poisoned (a Spy or Widow is in play: the jinx)'
        : null,
  },
  snitch: {
    idle: (grim) => (!grim.first ? 'Not tonight.' : players(grim).some((s) => s.team === 'minion') ? null : 'No Minions to give bluffs to.'),
    informs: (grim) => (grim.first ? players(grim).filter((s) => s.team === 'minion').map((s) => s.id) : []),
    outcome: (grim, _holder, _c, rand) => {
      const minions = players(grim).filter((s) => s.team === 'minion');
      const b = goodBluffs(grim, rand);
      // False bluffs: good characters that are in play.
      const taken = shuffled([...new Set(grim.seats.filter((s) => s.team === 'townsfolk' || s.team === 'outsider').map((s) => s.roleId!))], rand).slice(0, 3);
      return {
        to: minions.map((s) => s.id),
        panels: [panel({ card: 'notInPlay', roleIds: b.ids })],
        effects: [],
        notes: [
          `Each Minion (${names(minions)}) gets three bluffs: ${b.picked ? 'these nobody has were picked' : 'the Demon’s'} (they may be different for each Minion: give others by hand).`,
        ],
        alt: taken.length ? { panels: [panel({ card: 'notInPlay', roleIds: taken })], effects: [], label: 'Three characters that are in play' } : undefined,
      };
    },
  },
  // The Hermit has every Outsider ability on the script: what those do to everyone else follows the Hermit too.
  hermit: borrows((grim) => grim.script.filter((r) => r.team === 'outsider' && r.id !== 'hermit').map((r) => r.id)),
};
