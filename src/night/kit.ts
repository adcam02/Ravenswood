import type { Team } from '../data';
import type { Ask, WakePanel } from '../state/types';

/**
 * The automated night's toolkit: the plain picture of the grimoire the rules work from (`Grim`), what a character's
 * rule can say (`NightRole`), and the helpers every rule shares (who's poisoned, who dies, "1 of 2 players is…").
 * The characters themselves are in src/night/roles/, one file per edition; src/night/rules.ts puts them together.
 * Pure: nothing here changes the game, so tools/test-night-rules.ts can check it. The Storyteller always has the
 * last word: these are only suggestions.
 */

export interface NSeat {
  id: string;
  name: string;
  /** The character they really have, and the one they think they have when that differs (the Drunk). */
  roleId: string | null;
  shownRoleId: string | null;
  /** The team of the character they really have (null for a Traveller or nobody). */
  team: Team | null;
  evil: boolean;
  dead: boolean;
  reminders: { roleId: string; text: string }[];
  /** Dead with their ghost vote still to use (true for the living). */
  ghostVote?: boolean;
}

/** A nomination today: who nominated (null for the Storyteller), who, and the hands raised. */
export interface NNomination {
  by: string | null;
  of: string;
  voters: string[];
}

export interface Grim {
  /** Everyone in the circle, clockwise. */
  seats: NSeat[];
  /** Which night: 1 is the first. */
  night: number;
  first: boolean;
  /** The script's characters (for false answers and character choices), with their names. */
  script: { id: string; team: Team; name: string }[];
  /** Whoever was executed during the day just gone (and died of it). */
  executed: string | null;
  /** Died during the day just gone, and so far tonight. */
  diedToday: string[];
  diedTonight: string[];
  /** Killed so far tonight by a Demon's own step (the Sage, the Banshee and the Farmer care). */
  demonKills?: string[];
  /** The Demon's three bluffs (characters not in play). */
  bluffs?: string[];
  /** Fabled (and Loric) the Storyteller has in play. */
  fabled?: string[];
  /** The day just gone's nominations, in order. */
  nominations?: NNomination[];
  /** Someone was executed today, even if they didn't die of it (the Vortox, the Zombuul). */
  executedToday?: string | null;
}

/** A player's answer to their question. */
export interface Choice {
  seatIds?: string[];
  roleIds?: string[];
  answer?: boolean;
}

/** Something to do to the grimoire once the Storyteller confirms a step. */
export type NightEffect =
  /** A reminder token. `only`: it moves here from wherever it was (the Poisoner's, the Monk's), rather than adding one. */
  | { k: 'token'; seatId: string; roleId: string; text: string; only?: boolean }
  /** Takes a reminder token off (one seat's, or everyone's without `seatId`). */
  | { k: 'untoken'; roleId: string; text: string; seatId?: string }
  /** `by`: the character whose step killed them (a Demon's kill is what the Sage and the Banshee notice). */
  | { k: 'kill'; seatId: string; by?: string }
  /** Brought back to life (the Professor, the Shabaloth). */
  | { k: 'revive'; seatId: string }
  /**
   * Two players swap characters. The Barber's haircut keeps each player's alignment; with `alignments` they swap
   * those too (the Snake Charmer).
   */
  | { k: 'swap'; a: string; b: string; alignments?: boolean }
  /** A player becomes another character (the Hatter's tea party, the Pit-Hag, the Farmer), keeping their alignment. */
  | { k: 'become'; seatId: string; roleId: string }
  /** A player's alignment changes (the Bounty Hunter's evil Townsfolk, the Cult Leader, the Goon). */
  | { k: 'align'; seatId: string; evil: boolean }
  /**
   * The character a player thinks they have, when it isn't the one they really have (null: they know the truth).
   * The Drunk, the Marionette, the Lunatic; a Pit-Hag's new Drunk.
   */
  | { k: 'shown'; seatId: string; roleId: string | null };

/** What the grimoire suggests for one step tonight. */
export interface NightOutcome {
  /** Who is shown the information (empty when there is none), and what they see. */
  to: string[];
  panels: WakePanel[];
  extra?: Record<string, WakePanel[]>;
  /** The Spy: a snapshot of the grimoire goes in when it's shown. */
  grimoire?: boolean;
  /** After the effects, tell these seats their new character ("You are"). */
  tell?: string[];
  effects: NightEffect[];
  /** For the Storyteller: things that might change the answer (a Recluse, a poisoned player). */
  notes: string[];
  /** The player is drunk or poisoned (or only thinks they have this character): the answer may be wrong. */
  unreliable?: string;
  /**
   * A false answer to give instead, for when they're drunk or poisoned (or the Vortox is in play), or the other way
   * the Storyteller may choose. Its own `tell` and `extra`, if given, replace the suggestion's ("Swap them anyway"
   * tells the swapped players; a false Evil Twin shows each twin something else).
   */
  alt?: { panels: WakePanel[]; effects: NightEffect[]; label: string; tell?: string[]; extra?: Record<string, WakePanel[]> };
  /** The false answer is the one to give (the Vortox makes every Townsfolk's information false). */
  preferAlt?: boolean;
  /** The Storyteller picks who dies (the Ojo chose a character nobody has). */
  pickVictim?: boolean;
}

/** How someone is being killed, for the characters that might stop it. */
export interface KillHow {
  /** The character whose ability is killing them. */
  by: string;
  /** It's the Demon's kill (which the Monk and the Soldier stop). */
  demon: boolean;
  /** At night (the Tea Lady and the Fool stop executions too; the Monk only stops the night). */
  night: boolean;
}

/** What players might register as, for the characters that sometimes register as something they aren't. */
export type Registers = 'evil' | 'good' | 'townsfolk' | 'outsider' | 'minion' | 'demon';

export interface NightRole {
  /** Why nobody wakes for this tonight, or null when they do. The holder is whoever has (or thinks they have) it. */
  idle?(grim: Grim, holder: NSeat): string | null;
  /** Who answers (the Barber's Demon, the Hatter's Minions and Demons); the holder, unless said otherwise. */
  askers?(grim: Grim, holder: NSeat): string[];
  /** Their question tonight (null: none, it's information or nothing). */
  ask?(grim: Grim, asker: NSeat, holder: NSeat): Ask;
  /** Asked only when the step's turn comes, as it depends on what happened earlier tonight. */
  late?: boolean;
  /**
   * Others shown something at this step, before any question of their own later tonight (the Demon learns the
   * Lunatic's choice before choosing): their question waits until then.
   */
  informs?(grim: Grim, holder: NSeat): string[];
  /** What should follow, given each asker's answer (by seat id). */
  outcome?(grim: Grim, holder: NSeat, choices: Record<string, Choice>, rand: () => number): NightOutcome;
  /** The dead wake for this (the Ravenkeeper, the Barber's haircut): `idle` says when. */
  wakesDead?: boolean;
  /** This character's reminder texts that only last the night and the day after: they come off as the next night falls. */
  nightly?: string[];

  // ---- what having this character in play does to everyone else's abilities

  /**
   * Why `target` doesn't die of this kill, if the holder's ability stops it (the Monk's Safe, the Soldier, the Tea
   * Lady's neighbours, the Fool's first death). Called for every seat with this character, sober or not: check
   * `impaired` yourself. Null: it doesn't stop it.
   */
  protects?(grim: Grim, holder: NSeat, target: NSeat, how: KillHow): string | null;
  /**
   * Why `target` is drunk or poisoned because of the holder, without a reminder token to say so (the No Dashii's
   * Townsfolk neighbours). Tokens (Poisoned, Drunk) are noticed already.
   */
  impairs?(grim: Grim, holder: NSeat, target: NSeat): string | null;
  /** Why `target`'s information must be false (the Vortox's Townsfolk). */
  falsifies?(grim: Grim, holder: NSeat, target: NSeat): string | null;
  /**
   * Why `target` doesn't wake for their own step (`roleId`) tonight because of the holder (the Exorcist's chosen
   * Demon). Called for every seat with this character, sober or not: check `impaired` yourself.
   */
  blocks?(grim: Grim, holder: NSeat, target: NSeat, roleId: string): string | null;
  /**
   * What follows from `target` dying of a kill tonight (nothing stopped it), if the holder's character reacts: the
   * Grandmother dies with her grandchild, the Lleech with its host, a Sweetheart's death makes someone drunk. Called
   * by `killOutcome` for every seat with this character (the holder may be the one dying), sober or not: check
   * `impaired` yourself. Its effects follow the kill.
   */
  onDeath?(grim: Grim, holder: NSeat, target: NSeat, how: KillHow): { effects?: NightEffect[]; notes?: string[] } | null;
  /** What the holder might register as, besides what they are (the Recluse: evil, a Minion or the Demon). */
  registersAs?: Registers[];
}

// ---------------------------------------------------------------- the characters, put together in rules.ts

let registry: Record<string, NightRole> = {};
/** Called once by rules.ts with every character's rule. */
export function setRules(rules: Record<string, NightRole>) {
  registry = rules;
}
/** A character's rule, if it has one. */
export const ruleFor = (roleId: string | null | undefined): NightRole | undefined => (roleId ? registry[roleId] : undefined);

// ---------------------------------------------------------------- reading the grimoire

export const panel = (p: Partial<WakePanel>): WakePanel => ({ card: null, signs: [], roleIds: [], seatIds: [], text: '', ...p });

export const seatOf = (grim: Grim, id: string | undefined | null) => grim.seats.find((s) => s.id === id);
export const roleName = (grim: Grim, id: string | null | undefined) => grim.script.find((r) => r.id === id)?.name ?? id ?? 'nobody';
export const teamOf = (grim: Grim, id: string | null | undefined): Team | null => grim.script.find((r) => r.id === id)?.team ?? null;
export const hasToken = (s: NSeat, roleId: string, text: string) => s.reminders.some((r) => r.roleId === roleId && r.text === text);
/** Seats carrying this reminder. */
export const withToken = (grim: Grim, roleId: string, text: string) => grim.seats.filter((s) => hasToken(s, roleId, text));
/** Seats whose real character this is. */
export const holdersOf = (grim: Grim, roleId: string) => grim.seats.filter((s) => s.roleId === roleId);
/** The character's id as the holder knows it (what a Drunk thinks they are). */
export const believedRole = (holder: NSeat) => (holder.shownRoleId && holder.roleId !== holder.shownRoleId ? holder.shownRoleId : holder.roleId);
/**
 * A Fabled or Loric the Storyteller has in play, as a holder for its rule: nobody sits in it, so its id starts
 * "fabled:" and it never matches a seat.
 */
export const fabledSeat = (roleId: string): NSeat => ({ id: `fabled:${roleId}`, name: 'The Storyteller', roleId, shownRoleId: null, team: null, evil: false, dead: false, reminders: [] });
/** Everyone whose character's rules apply: every seat, and the Storyteller's Fabled and Loric. */
export const inPlay = (grim: Grim): NSeat[] => [...grim.seats, ...(grim.fabled ?? []).map(fabledSeat)];
/** Everyone not a Traveller (Travellers have no team here). */
export const players = (grim: Grim) => grim.seats.filter((s) => s.team !== null);
export const living = (grim: Grim, team?: Team) => grim.seats.filter((s) => !s.dead && (!team || s.team === team));

export function pick<T>(list: T[], rand: () => number): T | undefined {
  return list.length ? list[Math.floor(rand() * list.length) % list.length] : undefined;
}
export function shuffled<T>(list: T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1)) % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Reminder texts that mean the player is drunk or poisoned, whoever's token it is ("Drunk 3", "Poisoned", "Is drunk"). */
const IMPAIRED_TOKEN = /\b(poisoned|drunk)\b/i;
/** Tokens that mention drink without making their own seat drunk: the Drunk's label, the Minstrel's (see its rule). */
const NOT_IMPAIRING = new Set(['is the drunk', 'everyone is drunk']);

/**
 * Why this seat's ability might not work tonight: they only think they have the character (the Drunk, the
 * Marionette, the Lunatic), they carry a Poisoned or Drunk reminder (anyone's), or something in play poisons them
 * without a token (the No Dashii's neighbours). Null when they're sober and healthy. Pass the grimoire to catch those.
 */
export function impaired(holder: NSeat, roleId: string, grim?: Grim): string | null {
  if (holder.roleId !== roleId) {
    if (holder.roleId === 'drunk') return 'is the Drunk';
    if (holder.roleId === 'marionette') return 'is the Marionette';
    if (holder.roleId === 'lunatic') return 'is the Lunatic';
    return 'only thinks they have this character';
  }
  // The Barista's sober and healthy outranks any poison.
  if (holder.reminders.some((r) => /sober/i.test(r.text))) return null;
  const token = holder.reminders.find((r) => IMPAIRED_TOKEN.test(r.text) && !NOT_IMPAIRING.has(r.text.toLowerCase()));
  if (token) return /poisoned/i.test(token.text) ? 'is poisoned' : 'is drunk';
  if (grim) {
    for (const s of inPlay(grim)) {
      const why = ruleFor(s.roleId)?.impairs?.(grim, s, holder);
      if (why) return why;
    }
  }
  return null;
}

/** Why this holder's information must be false (the Vortox), or null. */
export function falsified(grim: Grim, holder: NSeat): string | null {
  // The Barista's sober and healthy gets true information, even under the Vortox.
  if (holder.reminders.some((r) => /sober/i.test(r.text))) return null;
  for (const s of inPlay(grim)) {
    const why = ruleFor(s.roleId)?.falsifies?.(grim, s, holder);
    if (why) return why;
  }
  return null;
}

/** The nearest living player each way round, as the Empath counts them (one seat, if only one other is alive). */
export function aliveNeighbours(grim: Grim, seatId: string): NSeat[] {
  const n = grim.seats.length;
  const i = grim.seats.findIndex((s) => s.id === seatId);
  if (i < 0) return [];
  const out: NSeat[] = [];
  for (const step of [-1, 1]) {
    for (let d = 1; d < n; d++) {
      const s = grim.seats[(((i + step * d) % n) + n) % n];
      if (s.dead) continue;
      if (!out.includes(s) && s.id !== seatId) out.push(s);
      break;
    }
  }
  return out;
}

/** The seats either side, living or dead (left first). */
export function neighbours(grim: Grim, seatId: string): NSeat[] {
  const n = grim.seats.length;
  const i = grim.seats.findIndex((s) => s.id === seatId);
  if (i < 0 || n < 2) return [];
  const left = grim.seats[(i - 1 + n) % n];
  const right = grim.seats[(i + 1) % n];
  return left === right ? [left] : [left, right];
}

/** The nearest seat each way round that matches (the No Dashii's nearest Townsfolk), skipping the rest. */
export function nearestEachWay(grim: Grim, seatId: string, match: (s: NSeat) => boolean): NSeat[] {
  const n = grim.seats.length;
  const i = grim.seats.findIndex((s) => s.id === seatId);
  if (i < 0) return [];
  const out: NSeat[] = [];
  for (const step of [-1, 1]) {
    for (let d = 1; d < n; d++) {
      const s = grim.seats[(((i + step * d) % n) + n) % n];
      if (s.id === seatId) break;
      if (!match(s)) continue;
      if (!out.includes(s)) out.push(s);
      break;
    }
  }
  return out;
}

/** Steps round the circle from a to b, the shorter way (1 for neighbours). */
export function seatDistance(grim: Grim, a: string, b: string): number {
  const n = grim.seats.length;
  const i = grim.seats.findIndex((s) => s.id === a);
  const j = grim.seats.findIndex((s) => s.id === b);
  if (i < 0 || j < 0) return 0;
  const d = Math.abs(i - j);
  return Math.min(d, n - d);
}

/** Pairs of evil players sitting next to each other, all the way round (living or dead), as the Chef counts them. */
export function evilPairs(grim: Grim): number {
  const n = grim.seats.length;
  if (n < 2) return 0;
  let pairs = 0;
  for (let i = 0; i < (n === 2 ? 1 : n); i++) if (grim.seats[i].evil && grim.seats[(i + 1) % n].evil) pairs++;
  return pairs;
}

const REGISTER_WORD: Record<Registers, string> = {
  evil: 'evil',
  good: 'good',
  townsfolk: 'a Townsfolk',
  outsider: 'an Outsider',
  minion: 'a Minion',
  demon: 'the Demon',
};

/**
 * Who might register as something they aren't, for the Storyteller's notes: the Recluse as evil, a Minion or the
 * Demon; the Spy as good, a Townsfolk or an Outsider (any character's `registersAs`).
 */
export function registerNotes(grim: Grim, seats: NSeat[], what: Registers): string[] {
  const notes: string[] = [];
  for (const s of seats) {
    const may = ruleFor(s.roleId)?.registersAs;
    if (may?.includes(what)) notes.push(`${s.name} is the ${roleName(grim, s.roleId)}, who might register as ${REGISTER_WORD[what]}.`);
  }
  return notes;
}

/** A wrong number near the right one, for a drunk or poisoned Chef or Empath. */
export function otherNumber(n: number, max: number, rand: () => number): number {
  const options = Array.from({ length: max + 1 }, (_, i) => i).filter((x) => x !== n);
  return pick(options, rand) ?? n;
}

/** A character from the script (not a Traveller or Fabled) that isn't any of `not`, for a false answer. */
export function otherCharacter(grim: Grim, not: (string | null | undefined)[], rand: () => number, teams?: Team[]): { id: string; name: string } | undefined {
  const core: Team[] = teams ?? ['townsfolk', 'outsider', 'minion', 'demon'];
  return pick(
    grim.script.filter((r) => core.includes(r.team) && !not.includes(r.id)),
    rand,
  );
}

/** Info shown as a number (fingers), with a false number for the Storyteller to give instead. */
export function numberInfo(holder: NSeat, n: number, max: number, rand: () => number, notes: string[], grim?: Grim, roleId?: string): NightOutcome {
  const off = impaired(holder, roleId ?? holder.roleId ?? '', grim) ?? undefined;
  return {
    to: [holder.id],
    panels: [panel({ signs: [`n${n}`] })],
    effects: [],
    notes,
    unreliable: off,
    alt: { panels: [panel({ signs: [`n${otherNumber(n, Math.max(max, n + 1), rand)}`] })], effects: [], label: 'A false number' },
  };
}

/** Info shown as yes or no, with the opposite for the Storyteller to give instead. */
export function yesNoInfo(holder: NSeat, yes: boolean, notes: string[], grim?: Grim, roleId?: string, extra: Partial<NightOutcome> = {}): NightOutcome {
  const off = impaired(holder, roleId ?? holder.roleId ?? '', grim) ?? undefined;
  return {
    to: [holder.id],
    panels: [panel({ signs: [yes ? 'yes' : 'no'] })],
    effects: [],
    notes,
    unreliable: off,
    alt: { panels: [panel({ signs: [yes ? 'no' : 'yes'] })], effects: [], label: yes ? 'Say no' : 'Say yes' },
    ...extra,
  };
}

/** Info shown as a character token, with another for the Storyteller to give instead. */
export function characterInfo(grim: Grim, holder: NSeat, roleId: string | null | undefined, rand: () => number, notes: string[], ownRole?: string, extra: Partial<NightOutcome> = {}): NightOutcome {
  const off = impaired(holder, ownRole ?? holder.roleId ?? '', grim) ?? undefined;
  const wrong = otherCharacter(grim, [roleId], rand);
  return {
    to: [holder.id],
    panels: [panel({ roleIds: roleId ? [roleId] : [] })],
    effects: [],
    notes,
    unreliable: off,
    alt: wrong ? { panels: [panel({ roleIds: [wrong.id] })], effects: [], label: `Show the ${wrong.name}` } : undefined,
    ...extra,
  };
}

/** Nothing to show and nothing to do, with a note for the Storyteller. */
export const nothing = (...notes: string[]): NightOutcome => ({ to: [], panels: [], effects: [], notes });

// ---------------------------------------------------------------- "1 of 2 players is…"

/**
 * The Washerwoman, Librarian and Investigator: a character of this team in play, pointing at the player with it and
 * one other. Reminder tokens the Storyteller already placed are followed (TOWNSFOLK/WRONG, say).
 */
export function oneOfTwo(team: 'townsfolk' | 'outsider' | 'minion', marks: [string, string]) {
  return (grim: Grim, holder: NSeat, _c: Record<string, Choice>, rand: () => number): NightOutcome => {
    const id = believedRole(holder)!;
    const others = grim.seats.filter((s) => s.id !== holder.id);
    const placedRight = others.find((s) => hasToken(s, id, marks[0]));
    const placedWrong = others.find((s) => hasToken(s, id, marks[1]) && s !== placedRight);
    const candidates = others.filter((s) => s.team === team);
    const right = placedRight ?? pick(candidates, rand);
    const notes = registerNotes(grim, others, team);
    const unreliable = impaired(holder, id, grim) ?? undefined;
    const falseAnswer = () => {
      const chars = grim.script.filter((r) => r.team === team);
      const two = shuffled(others, rand).slice(0, 2);
      const char = pick(chars, rand);
      return { panels: [panel({ roleIds: char ? [char.id] : [], seatIds: two.map((s) => s.id) })], effects: [], label: 'A false answer' };
    };
    if (!right) {
      // Only the Librarian can be told that none are in play.
      if (team === 'outsider') {
        return { to: [holder.id], panels: [panel({ signs: ['n0'], text: 'No Outsiders are in play.' })], effects: [], notes, unreliable, alt: falseAnswer() };
      }
      return { to: [holder.id], panels: [panel({})], effects: [], notes: [...notes, `No ${team === 'minion' ? 'Minion' : 'Townsfolk'} is in play to show: choose what to show.`], unreliable };
    }
    const wrong = placedWrong ?? pick(others.filter((s) => s !== right), rand);
    const shown = right.roleId!;
    const seats = shuffled([right, ...(wrong ? [wrong] : [])], rand).map((s) => s.id);
    const effects: NightEffect[] = [
      { k: 'token', seatId: right.id, roleId: id, text: marks[0], only: true },
      ...(wrong ? [{ k: 'token' as const, seatId: wrong.id, roleId: id, text: marks[1], only: true }] : []),
    ];
    return {
      to: [holder.id],
      panels: [panel({ roleIds: [shown], seatIds: seats })],
      effects,
      notes: [`${right.name} is the ${roleName(grim, shown)}${wrong ? `; ${wrong.name} is the other` : ''}.`, ...notes],
      unreliable,
      alt: falseAnswer(),
    };
  };
}

// ---------------------------------------------------------------- kills

/** What follows from `target` dying of this kill: every character's `onDeath`, put together. */
export function deathFollowOn(grim: Grim, target: NSeat, how: KillHow): { effects: NightEffect[]; notes: string[] } {
  const effects: NightEffect[] = [];
  const notes: string[] = [];
  for (const s of inPlay(grim)) {
    const r = ruleFor(s.roleId)?.onDeath?.(grim, s, target, how);
    if (r?.effects) effects.push(...r.effects);
    if (r?.notes) notes.push(...r.notes);
  }
  return { effects, notes };
}

/** Why `target` doesn't die of this kill: anything in play that stops it (each character's `protects`), or null. */
export function protectedFrom(grim: Grim, target: NSeat, how: KillHow): string | null {
  for (const s of inPlay(grim)) {
    const why = ruleFor(s.roleId)?.protects?.(grim, s, target, how);
    if (why) return why;
  }
  return null;
}

/**
 * What a kill tonight comes to: whether each target dies, or why not (already dead, protected by something in play,
 * a drunk or poisoned killer), with the Imp's starpass and the Fang Gu's jump noted. `demon`: it's the Demon's kill.
 * `unstoppable`: protections don't count (the Assassin).
 */
export function killOutcome(grim: Grim, killer: NSeat, roleId: string, targetIds: string[], demon: boolean, opts: { unstoppable?: boolean } = {}): NightOutcome {
  const notes: string[] = [];
  const effects: NightEffect[] = [];
  const who = roleName(grim, roleId);
  const off = impaired(killer, roleId, grim);
  if (!targetIds.length) return { to: [], panels: [], effects, notes: [`The ${who} chose nobody.`] };
  if (off) {
    return {
      to: [],
      panels: [],
      effects,
      notes: [`The ${who} ${off}, so nobody dies.`],
      unreliable: off,
      alt: { panels: [], effects: targetIds.map((id) => ({ k: 'kill' as const, seatId: id, by: roleId })), label: 'Kill them anyway' },
    };
  }
  for (const id of targetIds) {
    const t = seatOf(grim, id);
    if (!t) continue;
    if (t.dead) {
      notes.push(`${t.name} is already dead, so nothing happens.`);
      continue;
    }
    if (!opts.unstoppable) {
      const safe = protectedFrom(grim, t, { by: roleId, demon, night: true });
      if (safe) {
        notes.push(`${t.name} ${safe}, so nobody dies.`);
        // The Fool's one save is spent whoever's kill it was.
        if (/the Fool/.test(safe) && !hasToken(t, 'fool', 'No Ability')) effects.push({ k: 'token', seatId: t.id, roleId: 'fool', text: 'No Ability' });
        continue;
      }
    }
    if (roleId === 'imp' && t.id === killer.id) {
      const minions = living(grim, 'minion');
      notes.push(
        minions.length
          ? `The Imp chose itself: it dies, and a living Minion (${minions.map((s) => s.name).join(', ')}) becomes the Imp. The game asks which.`
          : 'The Imp chose itself, with no living Minion to take over: it just dies.',
      );
      effects.push({ k: 'kill', seatId: t.id, by: roleId });
      continue;
    }
    if (roleId === 'fanggu' && t.team === 'outsider' && !grim.seats.some((s) => hasToken(s, 'fanggu', 'Once'))) {
      notes.push(`${t.name} is an Outsider (the ${roleName(grim, t.roleId)}): the Fang Gu dies instead, and ${t.name} becomes an evil Fang Gu. The game asks.`);
      effects.push({ k: 'kill', seatId: killer.id, by: roleId });
      continue;
    }
    if (t.roleId === 'mayor' && demon && !impaired(t, 'mayor', grim)) notes.push(`${t.name} is the Mayor: another player might die instead (change who below).`);
    if (t.roleId === 'ravenkeeper') notes.push(`${t.name} is the Ravenkeeper, who will be woken to choose a player.`);
    if (t.roleId === 'barber') notes.push(`${t.name} is the Barber: the Demon may swap two players’ characters tonight.`);
    if (t.roleId === 'hatter') notes.push(`${t.name} is the Hatter: the Minions and Demon may change character tonight.`);
    effects.push({ k: 'kill', seatId: t.id, by: roleId });
    const follow = deathFollowOn(grim, t, { by: roleId, demon, night: true });
    effects.push(...follow.effects);
    notes.push(...follow.notes);
  }
  return { to: [], panels: [], effects, notes };
}

export const ask1 = (prompt: string, extra: Partial<{ notSelf: boolean; only: 'alive' | 'dead'; optional: boolean }> = {}): Ask => ({ kind: 'players', count: 1, prompt, ...extra });
export const askN = (count: number, prompt: string, extra: Partial<{ notSelf: boolean; only: 'alive' | 'dead'; optional: boolean }> = {}): Ask => ({ kind: 'players', count, prompt, ...extra });
export const askCharacter = (prompt: string, extra: Partial<{ optional: boolean; teams: Team[]; count: number }> = {}): Ask => ({ kind: 'character', count: extra.count ?? 1, prompt, ...extra });
export const askYesNo = (prompt: string): Ask => ({ kind: 'yesno', prompt });

/** A Demon's (or Godfather's) kill: the player they chose dies, unless something stops it. */
export const killer =
  (roleId: string, demon = true) =>
  (grim: Grim, holder: NSeat, choices: Record<string, Choice>): NightOutcome =>
    killOutcome(grim, holder, roleId, choices[holder.id]?.seatIds ?? [], demon);

/**
 * A token on the player chosen, moved there from wherever it was. `noEffectIfImpaired`: a drunk or poisoned holder
 * places no token at all (a Monk who protects nobody), rather than a token that does nothing.
 */
export const marker =
  (roleId: string, text: string, opts: { noEffectIfImpaired?: boolean; keep?: boolean } = {}) =>
  (grim: Grim, holder: NSeat, choices: Record<string, Choice>): NightOutcome => {
    const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
    const off = impaired(holder, roleId, grim);
    if (!t) return { to: [], panels: [], effects: [], notes: ['They chose nobody.'] };
    if (off && opts.noEffectIfImpaired) return { to: [], panels: [], effects: [], notes: [`The ${roleName(grim, roleId)} ${off}, so nothing happens to ${t.name}.`], unreliable: off };
    return {
      to: [],
      panels: [],
      effects: [{ k: 'token', seatId: t.id, roleId, text, only: !opts.keep }],
      notes: off ? [`The ${roleName(grim, roleId)} ${off}: the token is only a note, it does nothing.`] : [],
      unreliable: off ?? undefined,
    };
  };

export const onlyAt = (when: 'first' | 'other') => (grim: Grim) => ((when === 'first') !== grim.first ? 'Not tonight.' : null);
/** Once per game: idle once the holder has this reminder (No Ability, say). */
export const unlessToken = (roleId: string, text: string, why = 'They have used their ability.') => (_grim: Grim, holder: NSeat) => (hasToken(holder, roleId, text) ? why : null);
