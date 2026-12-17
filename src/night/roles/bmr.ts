import {
  aliveNeighbours,
  ask1,
  askCharacter,
  askN,
  believedRole,
  hasToken,
  holdersOf,
  impaired,
  inPlay,
  killOutcome,
  living,
  nothing,
  numberInfo,
  otherCharacter,
  panel,
  pick,
  protectedFrom,
  registerNotes,
  roleName,
  ruleFor,
  seatOf,
  shuffled,
  withToken,
  type Choice,
  type Grim,
  type KillHow,
  type NightEffect,
  type NightOutcome,
  type NightRole,
  type NSeat,
} from '../kit.ts';

// ---------------------------------------------------------------- small helpers

const seatsOf = (grim: Grim, ids: string[] | undefined): NSeat[] => (ids ?? []).map((id) => seatOf(grim, id)).filter((s): s is NSeat => Boolean(s));
/** The players the holder chose, in the order they chose them. */
const picked = (grim: Grim, holder: NSeat, choices: Record<string, Choice>) => seatsOf(grim, choices[holder.id]?.seatIds);
const names = (seats: NSeat[]) => seats.map((s) => s.name).join(' & ');
const token = (seatId: string, roleId: string, text: string, only = true): NightEffect => ({ k: 'token', seatId, roleId, text, only });
const untoken = (roleId: string, text: string, seatId?: string): NightEffect => (seatId ? { k: 'untoken', roleId, text, seatId } : { k: 'untoken', roleId, text });
const killFx = (seatId: string, by: string): NightEffect => ({ k: 'kill', seatId, by });
const nightKill = (by: string, demon: boolean): KillHow => ({ by, demon, night: true });

/** Anything in play other than this character that stops the kill (the Fool only spends itself when nothing else saves them). */
function otherProtection(grim: Grim, target: NSeat, how: KillHow, skip: string): string | null {
  for (const s of inPlay(grim)) {
    if (s.roleId === skip) continue;
    const why = ruleFor(s.roleId)?.protects?.(grim, s, target, how);
    if (why) return why;
  }
  return null;
}

/** Every character's reaction to a death, but this one's (so the Grandmother's own death doesn't go round again). */
function followOn(grim: Grim, target: NSeat, how: KillHow, skip: string): { effects: NightEffect[]; notes: string[] } {
  const effects: NightEffect[] = [];
  const notes: string[] = [];
  for (const s of inPlay(grim)) {
    if (s.roleId === skip) continue;
    const r = ruleFor(s.roleId)?.onDeath?.(grim, s, target, how);
    if (r?.effects) effects.push(...r.effects);
    if (r?.notes) notes.push(...r.notes);
  }
  return { effects, notes };
}

/**
 * A kill tonight (`killOutcome`, which also spends the Fool's save), plus what it can't see: a Zombuul that only
 * registers as dead dies for real.
 */
function kill(grim: Grim, killer: NSeat, roleId: string, targets: NSeat[], demon: boolean, opts: { unstoppable?: boolean } = {}): NightOutcome {
  const out = killOutcome(grim, killer, roleId, targets.map((t) => t.id), demon, opts);
  const notes: string[] = [];
  for (const t of targets) {
    if (t.roleId === 'zombuul' && t.dead) notes.push(`${t.name} is the Zombuul, only registering as dead: this kills it for real (good wins). Do that by hand if so.`);
  }
  return { ...out, notes: [...out.notes, ...notes] };
}

// ---------------------------------------------------------------- the Goon

interface Bite {
  goon: NSeat;
  effects: NightEffect[];
  tell: string[];
  note: string;
}

/**
 * The Goon: the first player each night to choose them with their ability is drunk until dusk (from that moment, so
 * that ability fails), and the Goon takes their alignment. Even a drunk chooser is made drunk and turns the Goon.
 * Only the characters in this file notice it (the other editions' choosers would need the same).
 */
function goonBite(grim: Grim, chooser: NSeat, roleId: string, targets: NSeat[]): Bite | null {
  const goon = targets.find((t) => t.roleId === 'goon' && !t.dead && t.id !== chooser.id);
  if (!goon || impaired(goon, 'goon', grim)) return null;
  // Someone chose them already tonight.
  if (grim.seats.some((s) => hasToken(s, 'goon', 'Drunk'))) return null;
  const effects: NightEffect[] = [token(chooser.id, 'goon', 'Drunk')];
  const turns = goon.evil !== chooser.evil;
  if (turns) effects.push({ k: 'align', seatId: goon.id, evil: chooser.evil });
  return {
    goon,
    effects,
    tell: turns ? [goon.id] : [],
    note: `${goon.name} is the Goon: choosing them makes the ${roleName(grim, roleId)} drunk until dusk${turns ? `, and the Goon turns ${chooser.evil ? 'evil' : 'good'} (they’re told)` : ''}.`,
  };
}

/** Choices in the order made, split at the Goon: those before still happen; from the Goon on, the chooser is drunk. */
function splitAtGoon(grim: Grim, chooser: NSeat, roleId: string, chosen: NSeat[]): { before: NSeat[]; bite: Bite | null; after: NSeat[] } {
  const bite = goonBite(grim, chooser, roleId, chosen);
  if (!bite) return { before: chosen, bite: null, after: [] };
  const i = chosen.indexOf(bite.goon);
  return { before: chosen.slice(0, i), bite, after: chosen.slice(i + 1) };
}

/** A kill of the players chosen, in order, with the Goon stopping it partway. `always` goes in whatever is chosen. */
function attack(grim: Grim, holder: NSeat, roleId: string, chosen: NSeat[], demon: boolean, always: NightEffect[] = []): NightOutcome {
  if (!chosen.length) return { ...nothing(`The ${roleName(grim, roleId)} chose nobody.`), effects: always };
  const { before, bite, after } = splitAtGoon(grim, holder, roleId, chosen);
  const base = before.length ? kill(grim, holder, roleId, before, demon) : nothing();
  if (!bite) return { ...base, effects: [...always, ...base.effects], alt: base.alt && { ...base.alt, effects: [...always, ...base.alt.effects] } };
  const spared = [bite.goon, ...after];
  return {
    to: [],
    panels: [],
    effects: [...always, ...bite.effects, ...base.effects],
    tell: bite.tell,
    notes: [...base.notes, bite.note, `So ${names(spared)} ${spared.length === 1 ? 'doesn’t' : 'don’t'} die.`],
    unreliable: base.unreliable ?? 'is drunk (they chose the Goon)',
    alt: { panels: [], effects: [...always, ...bite.effects, ...chosen.map((s) => killFx(s.id, roleId))], label: 'Kill them anyway' },
  };
}

// ---------------------------------------------------------------- the Grandmother

const grandchild = (grim: Grim) => grim.seats.find((s) => hasToken(s, 'grandmother', 'Grandchild'));

/** The Grandmother dies with her grandchild, unless she's drunk or poisoned or something keeps her alive. */
function grandmotherDies(grim: Grim, holder: NSeat): { effects: NightEffect[]; notes: string[]; off?: string } {
  const off = impaired(holder, 'grandmother', grim);
  if (off) return { effects: [], notes: [`${holder.name} (the Grandmother) ${off}, so she doesn’t die with her grandchild.`], off };
  const how = nightKill('grandmother', false);
  const safe = protectedFrom(grim, holder, how);
  if (safe) return { effects: [], notes: [`${holder.name} (the Grandmother) ${safe}, so she doesn’t die with her grandchild.`] };
  const follow = followOn(grim, holder, how, 'grandmother');
  return {
    effects: [killFx(holder.id, 'grandmother'), ...follow.effects],
    notes: [`The Demon killed the grandchild, so ${holder.name} (the Grandmother) dies too.`, ...follow.notes],
  };
}

// ---------------------------------------------------------------- the Chambermaid

/**
 * Whether this player woke tonight for their own ability (even drunk, even choosing not to use it; not to be told
 * something by another's ability, nor for the evil team's first-night info). The game knows only what each
 * character's rule says (a `woke` list on the grimoire, if there is one, is the record itself); null: can't tell.
 */
function wokeTonight(grim: Grim, s: NSeat): { woke: boolean | null; why: string } {
  const list = (grim as Grim & { woke?: string[] }).woke;
  if (list) return list.includes(s.id) ? { woke: true, why: 'woke tonight for their ability' } : { woke: false, why: 'didn’t wake for their ability tonight' };
  // The Lunatic wakes at their own step; a Drunk at the step of the character they think they are.
  const id = s.roleId === 'lunatic' ? 'lunatic' : believedRole(s);
  if (!id) return { woke: false, why: 'has no character' };
  // Jinx: the Chambermaid can tell if the Mathematician (who wakes after her) will wake tonight.
  if (id === 'mathematician') return s.dead ? { woke: false, why: 'is dead' } : { woke: true, why: 'will wake tonight (the Mathematician wakes after the Chambermaid)' };
  const rule = ruleFor(id);
  if (!rule) return { woke: null, why: 'has no rule here: check whether they woke tonight' };
  if (!rule.ask && !rule.outcome) return { woke: false, why: 'doesn’t wake at night' };
  if (s.reminders.some((r) => r.roleId === id && r.text === 'No Ability')) return { woke: null, why: 'has used their ability: if that was tonight, they woke' };
  const idle = rule.idle?.(grim, s) ?? null;
  if (idle) return { woke: false, why: `didn’t wake (${idle.replace(/\.$/, '')})` };
  if (s.dead && !rule.wakesDead) return grim.diedTonight.includes(s.id) ? { woke: null, why: 'died tonight: they may have woken before dying' } : { woke: false, why: 'is dead' };
  for (const o of inPlay(grim)) {
    const why = ruleFor(o.roleId)?.blocks?.(grim, o, s, id);
    if (why) return { woke: false, why: `didn’t wake (${why.replace(/\.$/, '')})` };
  }
  if (rule.askers) return rule.askers(grim, s).includes(s.id) ? { woke: true, why: 'woke tonight for their ability' } : { woke: false, why: 'didn’t wake (others act for their ability)' };
  if (rule.ask) return rule.ask(grim, s, s) ? { woke: true, why: 'woke tonight to use their ability' } : { woke: false, why: 'had nothing to do tonight' };
  try {
    const o = rule.outcome!(grim, s, {}, () => 0.5);
    if (o.to.includes(s.id) || o.tell?.includes(s.id)) return { woke: true, why: 'woke tonight to learn something' };
  } catch {
    return { woke: null, why: 'can’t be worked out: check whether they woke tonight' };
  }
  return { woke: false, why: 'didn’t wake tonight' };
}

// ---------------------------------------------------------------- the Courtier, the Exorcist, the Pukka, the Shabaloth

/** The Courtier's chosen player, still on night 1 or 2 of their drunkenness (night 3's DRUNK 3 comes off at dusk). */
const courtierPending = (grim: Grim) => grim.seats.filter((s) => hasToken(s, 'courtier', 'Drunk 1') || hasToken(s, 'courtier', 'Drunk 2'));

/** Each night after the Courtier's choice, the drunkenness counts on: DRUNK 1, 2, 3, then off at the next dusk. */
function courtierCountdown(grim: Grim, holder: NSeat): NightOutcome {
  const ones = withToken(grim, 'courtier', 'Drunk 1');
  const twos = withToken(grim, 'courtier', 'Drunk 2');
  const all = [...twos, ...ones];
  // A dead Courtier has no ability, so the drunkenness it caused ends.
  if (holder.dead) {
    return { ...nothing(`The Courtier is dead, so ${names(all)} ${all.length === 1 ? 'is' : 'are'} sober again.`), effects: [untoken('courtier', 'Drunk 1'), untoken('courtier', 'Drunk 2')] };
  }
  const effects: NightEffect[] = [
    ...twos.flatMap((s) => [untoken('courtier', 'Drunk 2', s.id), token(s.id, 'courtier', 'Drunk 3', false)]),
    ...ones.flatMap((s) => [untoken('courtier', 'Drunk 1', s.id), token(s.id, 'courtier', 'Drunk 2', false)]),
  ];
  const notes = [
    ...twos.map((s) => `${s.name} is drunk for a third and last night & day (DRUNK 3: it comes off at the next dusk).`),
    ...ones.map((s) => `${s.name} is drunk for a second night & day (DRUNK 2).`),
  ];
  const off = impaired(holder, 'courtier', grim);
  if (off) notes.push(`The Courtier ${off}: while they are, ${names(all)} ${all.length === 1 ? 'is' : 'are'} sober (the reminder stays, as the count goes on: ignore it until the Courtier is sober again).`);
  return { to: [], panels: [], effects, notes };
}

/** The Demon was chosen tonight by a sober, living Exorcist. */
const exorcised = (grim: Grim, demon: NSeat) =>
  !grim.first && hasToken(demon, 'exorcist', 'Chosen') && holdersOf(grim, 'exorcist').some((s) => !s.dead && !impaired(s, 'exorcist', grim));

/** The Pukka's poisoned players: last night's choice, waiting to die. */
const pukkaVictims = (grim: Grim) => withToken(grim, 'pukka', 'Poisoned');

/** Who the Shabaloth chose last night and is now dead: one might be regurgitated. */
const shabalothBack = (grim: Grim, holder: NSeat) => withToken(grim, 'shabaloth', 'Dead').filter((s) => s.dead && s.id !== holder.id);
const regurgitate = (back: NSeat[]) =>
  back.length
    ? [`You may regurgitate one player the Shabaloth chose last night (${names(back)}), rarely: bring them back to life by hand and put the Shabaloth’s ALIVE reminder on them. They get their ability back.`]
    : [];

// ---------------------------------------------------------------- the Minstrel

// (Working out whether the Minstrel is drunk asks every character, the Minstrel included: this stops it going round.)
let minstrelBusy = false;

// ---------------------------------------------------------------- the characters

/** Bad Moon Rising. */
export const BMR: Record<string, NightRole> = {
  // ---- Townsfolk
  grandmother: {
    late: true,
    // She wakes on the first night only; later, her step is the Storyteller's, if the Demon killed the grandchild.
    idle: (grim, holder) => {
      if (grim.first) return null;
      if (holder.dead) return `${holder.name} is dead.`;
      const child = grandchild(grim);
      if (!child) return 'Nobody wakes: there is no grandchild.';
      return child.dead && grim.diedTonight.includes(child.id) ? null : 'Nobody wakes: the grandchild hasn’t died tonight.';
    },
    outcome: (grim, holder, _c, rand) => {
      const off = impaired(holder, 'grandmother', grim) ?? undefined;
      if (!grim.first) {
        const child = grandchild(grim)!;
        if (!(grim.demonKills ?? []).includes(child.id)) {
          return {
            ...nothing(`${child.name}, the grandchild, died tonight, but not to the Demon as far as the game knows. If the Demon killed them, ${holder.name} dies too: choose her below.`),
            pickVictim: true,
          };
        }
        const r = grandmotherDies(grim, holder);
        return { to: [], panels: [], effects: r.effects, notes: r.notes, unreliable: r.off, alt: r.off ? { panels: [], effects: [killFx(holder.id, 'grandmother')], label: 'She dies anyway' } : undefined };
      }
      // A good Townsfolk or Outsider: the one marked already, or one at random.
      const placed = grandchild(grim);
      const child = placed ?? pick(grim.seats.filter((s) => s.id !== holder.id && !s.evil && (s.team === 'townsfolk' || s.team === 'outsider')), rand);
      if (!child) return { ...nothing('No good Townsfolk or Outsider to be the grandchild: choose one by hand.'), unreliable: off };
      const effects = placed ? [] : [token(child.id, 'grandmother', 'Grandchild')];
      const notes = [`${child.name} is the grandchild: the ${roleName(grim, child.roleId)}.`];
      if (child.evil) notes.push(`${child.name} is evil: the grandchild should be a good player (move the GRANDCHILD reminder if you like).`);
      const wrong = otherCharacter(grim, [child.roleId], rand, ['townsfolk', 'outsider']);
      return {
        to: [holder.id],
        panels: [panel({ card: 'thisPlayerIs', seatIds: [child.id], roleIds: child.roleId ? [child.roleId] : [] })],
        effects,
        notes,
        unreliable: off,
        alt: wrong ? { panels: [panel({ card: 'thisPlayerIs', seatIds: [child.id], roleIds: [wrong.id] })], effects, label: `Show the ${wrong.name}` } : undefined,
      };
    },
    // Only the Demon's kill at night takes the Grandmother with the grandchild.
    onDeath: (grim, holder, target, how) => {
      if (holder.dead || target.id === holder.id || !how.demon || !how.night || !hasToken(target, 'grandmother', 'Grandchild')) return null;
      const r = grandmotherDies(grim, holder);
      return { effects: r.effects, notes: r.notes };
    },
  },
  sailor: {
    nightly: ['Drunk'],
    ask: () => ask1('Who do you want to drink with?', { only: 'alive' }),
    outcome: (grim, holder, choices) => {
      const t = picked(grim, holder, choices)[0];
      if (!t) return nothing('They chose nobody.');
      if (t.dead) return nothing(`${t.name} is dead: the Sailor must choose a living player (ask again).`);
      const bite = goonBite(grim, holder, 'sailor', [t]);
      if (bite) return { to: [], panels: [], effects: bite.effects, tell: bite.tell, notes: [bite.note, 'So nobody else is made drunk, and the Sailor can die until dusk.'] };
      const drunk = (s: NSeat) => [token(s.id, 'sailor', 'Drunk')];
      const off = impaired(holder, 'sailor', grim);
      if (off) return { ...nothing(`The Sailor ${off}, so nobody is made drunk.`), unreliable: off, alt: { panels: [], effects: drunk(t), label: `Make ${t.name} drunk anyway` } };
      if (t.id === holder.id) return { to: [], panels: [], effects: drunk(holder), notes: ['The Sailor chose themselves: they’re drunk until dusk, and can die.'] };
      // Usually a Townsfolk chosen is the drunk one; for anyone else, the Sailor is.
      const sailorDrinks = t.team !== 'townsfolk';
      const who = sailorDrinks ? holder : t;
      return {
        to: [],
        panels: [],
        effects: drunk(who),
        notes: [
          `${who.name}${sailorDrinks ? ' (the Sailor)' : ''} is drunk until dusk${sailorDrinks ? `, as ${t.name} is the ${roleName(grim, t.roleId)}` : ''}.`,
          `It’s your choice: move the Sailor’s DRUNK reminder to ${sailorDrinks ? t.name : 'the Sailor'} if you’d rather (a drunk Sailor can die).`,
        ],
      };
    },
    protects: (grim, holder, target) => (target.id === holder.id && !holder.dead && !impaired(holder, 'sailor', grim) ? 'is the Sailor, who can’t die' : null),
  },
  chambermaid: {
    idle: (grim, holder) => (!holder.dead && living(grim).filter((s) => s.id !== holder.id).length < 2 ? 'Fewer than 2 other players are alive.' : null),
    ask: () => askN(2, 'Which 2 players do you want to check?', { notSelf: true, only: 'alive' }),
    outcome: (grim, holder, choices, rand) => {
      const chosen = picked(grim, holder, choices);
      const dead = chosen.filter((s) => s.dead || s.id === holder.id);
      if (dead.length) return nothing(`${names(dead)} can’t be chosen (only living players other than the Chambermaid): ask again.`);
      const notes: string[] = [];
      let n = 0;
      for (const s of chosen) {
        const w = wokeTonight(grim, s);
        if (w.woke) n++;
        notes.push(`${s.name} (the ${roleName(grim, s.roleId === 'lunatic' ? 'lunatic' : believedRole(s))}) ${w.why}.`);
      }
      if (!(grim as Grim & { woke?: string[] }).woke) notes.push('(Worked out from each character’s rule: check it against tonight.)');
      const bite = goonBite(grim, holder, 'chambermaid', chosen);
      if (bite) notes.unshift(bite.note);
      const out = numberInfo(holder, n, 2, rand, notes, grim, 'chambermaid');
      const wrong = pick([0, 1, 2].filter((x) => x !== n), rand) ?? 0;
      return {
        ...out,
        effects: bite?.effects ?? [],
        tell: bite?.tell,
        unreliable: out.unreliable ?? (bite ? 'is drunk (they chose the Goon)' : undefined),
        alt: { panels: [panel({ signs: [`n${wrong}`] })], effects: bite?.effects ?? [], label: 'A false number' },
      };
    },
  },
  innkeeper: {
    idle: (grim) => (grim.first ? 'Not tonight.' : null),
    nightly: ['Safe', 'Drunk'],
    ask: () => askN(2, 'Which 2 players do you want to protect?'),
    outcome: (grim, holder, choices, rand) => {
      const two = picked(grim, holder, choices);
      if (!two.length) return nothing('They chose nobody.');
      const bite = goonBite(grim, holder, 'innkeeper', two);
      // The drunk one is the Storyteller's choice, usually a good player. (A drunk Innkeeper protects nobody.)
      const others = two.filter((s) => s.id !== holder.id);
      const good = others.filter((s) => !s.evil);
      const drunk = pick(good.length ? good : others.length ? others : two, rand)!;
      const effects = [...two.map((s, i) => token(s.id, 'innkeeper', 'Safe', i === 0)), token(drunk.id, 'innkeeper', 'Drunk')];
      const off = impaired(holder, 'innkeeper', grim) ?? (bite ? 'is drunk (they chose the Goon)' : null);
      if (off) {
        return {
          to: [],
          panels: [],
          effects: bite?.effects ?? [],
          tell: bite?.tell,
          notes: [...(bite ? [bite.note] : []), `The Innkeeper ${off}, so nobody is protected or made drunk.`],
          unreliable: off,
          alt: { panels: [], effects: [...(bite?.effects ?? []), ...effects], label: 'Protect them anyway' },
        };
      }
      return {
        to: [],
        panels: [],
        effects,
        notes: [
          `${names(two)} can’t die tonight; ${drunk.name} is drunk until dusk.`,
          'Which one is drunk is your choice: move the Innkeeper’s DRUNK reminder if you like. If it’s the Innkeeper, nobody is protected.',
        ],
      };
    },
    // Not if the Innkeeper is dead, drunk (their own DRUNK too) or poisoned by the time of the kill.
    protects: (grim, holder, target, how) => (how.night && !holder.dead && hasToken(target, 'innkeeper', 'Safe') && !impaired(holder, 'innkeeper', grim) ? 'is safe tonight (the Innkeeper)' : null),
  },
  gambler: {
    idle: (grim) => (grim.first ? 'Not tonight.' : null),
    ask: () => ({ kind: 'players', count: 1, chars: 1, prompt: 'Choose a player and guess their character.' }),
    outcome: (grim, holder, choices) => {
      const c = choices[holder.id] ?? {};
      const t = seatOf(grim, c.seatIds?.[0]);
      const guess = c.roleIds?.[0];
      if (!t || !guess) return nothing('They didn’t choose a player and a character: ask again.');
      const right = t.roleId === guess;
      const notes = [`${holder.name} guessed ${t.name} is the ${roleName(grim, guess)}: ${right ? 'right' : `wrong (${t.name} is the ${roleName(grim, t.roleId)})`}.`];
      if (ruleFor(t.roleId)?.registersAs?.length) notes.push(`${t.name} is the ${roleName(grim, t.roleId)}, who might register as something else: you decide whether the guess counts.`);
      const bite = goonBite(grim, holder, 'gambler', [t]);
      if (bite) notes.push(bite.note);
      if (right) return { to: [], panels: [], effects: bite?.effects ?? [], tell: bite?.tell, notes: [...notes, 'Nothing happens.'] };
      if (bite) {
        return {
          to: [],
          panels: [],
          effects: bite.effects,
          tell: bite.tell,
          notes: [...notes, 'So the Gambler doesn’t die.'],
          unreliable: 'is drunk (they chose the Goon)',
          alt: { panels: [], effects: [...bite.effects, killFx(holder.id, 'gambler')], label: 'They die anyway' },
        };
      }
      const out = kill(grim, holder, 'gambler', [holder], false);
      return { ...out, notes: [...notes, ...(out.effects.some((e) => e.k === 'kill') ? [`${holder.name} dies.`] : []), ...out.notes] };
    },
  },
  exorcist: {
    idle: (grim) => (grim.first ? 'Not tonight.' : null),
    ask: () => ask1('Which player do you want to choose? (Not the one you chose last night.)'),
    outcome: (grim, holder, choices) => {
      const t = picked(grim, holder, choices)[0];
      if (!t) return nothing('They chose nobody.');
      // The CHOSEN reminder stays from last night until the Exorcist chooses again.
      if (hasToken(t, 'exorcist', 'Chosen')) return nothing(`${t.name} was chosen last night: the Exorcist must choose a different player (ask again).`);
      const bite = goonBite(grim, holder, 'exorcist', [t]);
      const always = [token(t.id, 'exorcist', 'Chosen'), ...(bite?.effects ?? [])];
      const pre = bite ? [bite.note] : [];
      const lunatic = t.roleId === 'lunatic';
      if (t.team !== 'demon' && !lunatic) return { to: [], panels: [], effects: always, tell: bite?.tell, notes: [...pre, `${t.name} isn’t the Demon: nothing else happens.`, ...registerNotes(grim, [t], 'demon')] };
      const show = panel({ card: 'selectedYou', roleIds: ['exorcist'], seatIds: [holder.id] });
      const off = impaired(holder, 'exorcist', grim) ?? (bite ? 'is drunk (they chose the Goon)' : null);
      if (off) {
        return {
          to: [t.id],
          panels: [],
          effects: always,
          tell: bite?.tell,
          notes: [...pre, `The Exorcist ${off}: ${t.name} isn’t woken, and acts as usual tonight.`],
          unreliable: off,
          alt: { panels: [show], effects: always, label: `Show ${t.name} the Exorcist anyway` },
        };
      }
      if (lunatic) {
        return {
          to: [t.id],
          panels: [show],
          effects: always,
          notes: [`${t.name} is the Lunatic, who thinks they’re the Demon: they see the Exorcist as if they were, and don’t wake again tonight. The real Demon acts as usual.`],
        };
      }
      const notes = [`${t.name} is the Demon (the ${roleName(grim, t.roleId)}): they learn who the Exorcist is, and don’t wake again tonight.`];
      if (t.roleId === 'pukka') notes.push('The player the Pukka poisoned before still dies tonight.');
      if (t.roleId === 'shabaloth') notes.push('A player it chose last night may still be regurgitated.');
      if (t.roleId === 'po') notes.push('This doesn’t count as the Po choosing no-one.');
      return { to: [t.id], panels: [show], effects: always, notes };
    },
    blocks: (grim, holder, target, roleId) => {
      if (grim.first || holder.dead || !hasToken(target, 'exorcist', 'Chosen') || impaired(holder, 'exorcist', grim)) return null;
      if (target.roleId === 'lunatic' && roleId === 'lunatic') return 'The Exorcist chose the Lunatic, so they don’t wake tonight.';
      // The Pukka's own step still runs: no poisoning, but the player it poisoned before dies.
      if (target.team !== 'demon' || roleId !== target.roleId || roleId === 'pukka') return null;
      const back = roleId === 'shabaloth' ? shabalothBack(grim, target) : [];
      return `The Exorcist chose ${target.name}, so the Demon doesn’t wake tonight.${back.length ? ` (${names(back)} may still be regurgitated: do that by hand.)` : ''}`;
    },
  },
  gossip: {
    // Nobody wakes: whether today's statement was true is for the Storyteller. A Gossip DEAD reminder put on a living
    // player by day says who they mean to die; otherwise they choose below.
    idle: (grim) => (grim.first ? 'Not tonight.' : null),
    outcome: (grim, holder) => {
      const marked = withToken(grim, 'gossip', 'Dead').find((s) => !s.dead);
      const off = impaired(holder, 'gossip', grim);
      const drunkByDay = 'If the Gossip was drunk or poisoned when they made the statement, nobody dies either.';
      if (off) {
        return {
          ...nothing(`The Gossip ${off} tonight, so nobody dies, even if their statement today was true.`),
          unreliable: off,
          alt: marked ? { panels: [], effects: [killFx(marked.id, 'gossip')], label: `${marked.name} dies anyway` } : undefined,
        };
      }
      if (marked) {
        const out = kill(grim, holder, 'gossip', [marked], false);
        return { ...out, notes: [`The Gossip’s statement today was true (their DEAD reminder is on ${marked.name}): ${marked.name} dies tonight.`, ...out.notes, drunkByDay] };
      }
      const how = nightKill('gossip', false);
      const safe = living(grim)
        .map((s) => [s, protectedFrom(grim, s, how)] as const)
        .filter(([, why]) => why)
        .map(([s, why]) => `${s.name} (${why})`);
      return {
        ...nothing(
          'If the Gossip made a true public statement today, a player dies tonight: choose who below. If it was false, or they made none, nobody dies.',
          drunkByDay,
          ...(safe.length ? [`Can’t die tonight: ${safe.join('; ')}. Choose someone who really will.`] : []),
        ),
        pickVictim: true,
      };
    },
  },
  courtier: {
    // Dead or used up, the step stays while the drunkenness counts on (or ends, with a dead Courtier).
    wakesDead: true,
    nightly: ['Drunk 3'],
    idle: (grim, holder) => {
      const pending = courtierPending(grim).length > 0;
      if (holder.dead) return pending ? null : `${holder.name} is dead.`;
      if (hasToken(holder, 'courtier', 'No Ability')) return pending ? null : 'They have used their ability.';
      return null;
    },
    ask: (_grim, asker) =>
      asker.dead || hasToken(asker, 'courtier', 'No Ability') ? null : askCharacter('Do you want to make a character drunk for 3 nights & 3 days? Choose one, or none to wait.', { optional: true }),
    outcome: (grim, holder, choices) => {
      if (holder.dead || hasToken(holder, 'courtier', 'No Ability')) return courtierCountdown(grim, holder);
      const char = choices[holder.id]?.roleIds?.[0];
      if (!char) return nothing('The Courtier keeps their ability for now.');
      const used = token(holder.id, 'courtier', 'No Ability');
      const have = grim.seats.filter((s) => s.roleId === char);
      const t = have[0];
      if (!t) return { ...nothing(`Nobody is the ${roleName(grim, char)}: nothing happens, and the ability is used.`), effects: [used] };
      const bite = goonBite(grim, holder, 'courtier', [t]);
      const drunk = token(t.id, 'courtier', 'Drunk 1');
      const notes = [`${t.name} (the ${roleName(grim, char)}) is drunk for 3 nights & 3 days: DRUNK 1 tonight, 2 and 3 on the next two nights, off at the dusk after.`];
      if (have.length > 1) notes.push(`Only one ${roleName(grim, char)} is made drunk: ${t.name} (change it if you like).`);
      const off = impaired(holder, 'courtier', grim) ?? (bite ? 'is drunk (they chose the Goon)' : null);
      if (off) {
        return {
          to: [],
          panels: [],
          effects: [used, ...(bite?.effects ?? [])],
          tell: bite?.tell,
          notes: [...(bite ? [bite.note] : []), `The Courtier ${off}, so nobody is made drunk, and the ability is used.`],
          unreliable: off,
          alt: { panels: [], effects: [used, ...(bite?.effects ?? []), drunk], label: `Make ${t.name} drunk anyway` },
        };
      }
      return { to: [], panels: [], effects: [used, drunk], notes };
    },
  },
  professor: {
    late: true,
    idle: (grim, holder) => (grim.first ? 'Not tonight.' : hasToken(holder, 'professor', 'No Ability') ? 'They have used their ability.' : null),
    ask: () => ask1('Which dead player do you want to bring back, if any?', { only: 'dead', optional: true }),
    outcome: (grim, holder, choices) => {
      const t = picked(grim, holder, choices)[0];
      if (!t) return nothing('The Professor keeps their ability for now.');
      if (!t.dead) return nothing(`${t.name} is alive: the Professor must choose a dead player (ask again).`);
      const used = token(holder.id, 'professor', 'No Ability');
      const regs = registerNotes(grim, [t], 'townsfolk');
      if (t.team !== 'townsfolk') return { ...nothing(`${t.name} is the ${roleName(grim, t.roleId)}, not a Townsfolk: nothing happens, and the ability is used.`, ...regs), effects: [used] };
      // Back with their ability (a once-per-game ability already used stays used).
      const back: NightEffect[] = [{ k: 'revive', seatId: t.id }, token(t.id, 'professor', 'Alive')];
      const off = impaired(holder, 'professor', grim);
      if (off) {
        return { ...nothing(`The Professor ${off}, so ${t.name} stays dead, and the ability is used.`), effects: [used], unreliable: off, alt: { panels: [], effects: [used, ...back], label: `Bring ${t.name} back anyway` } };
      }
      return {
        to: [],
        panels: [],
        effects: [used, ...back],
        notes: [
          `${t.name} (the ${roleName(grim, t.roleId)}) comes back to life, with their ability back (but a once-per-game ability they already used stays used). If they act later tonight they wake then.`,
          'At dawn, say they’re alive, not why.',
        ],
      };
    },
  },
  minstrel: {
    // Everyone but the Minstrel (and Travellers) is drunk until dusk tomorrow after a Minion dies by execution:
    // tonight is the night after. (The Minstrel's own reminder doesn't make anyone drunk by itself.)
    impairs: (grim, holder, target) => {
      if (minstrelBusy || target.id === holder.id || target.team === null || holder.dead) return null;
      const hanged = seatOf(grim, grim.executed);
      if (!hanged || hanged.team !== 'minion') return null;
      minstrelBusy = true;
      try {
        if (impaired(holder, 'minstrel', grim)) return null;
      } finally {
        minstrelBusy = false;
      }
      return `is drunk (${hanged.name}, a Minion, was executed: the Minstrel makes everyone drunk until dusk tomorrow)`;
    },
  },
  tealady: {
    protects: (grim, holder, target) => {
      if (holder.dead || impaired(holder, 'tealady', grim)) return null;
      const next = aliveNeighbours(grim, holder.id);
      if (!next.some((s) => s.id === target.id) || next.some((s) => s.evil)) return null;
      return `is next to the Tea Lady (${holder.name}), whose good neighbours can’t die`;
    },
  },
  fool: {
    // The first time they'd die, they don't (not drunk or poisoned, and not when something else saves them anyway).
    protects: (grim, holder, target, how) => {
      if (target.id !== holder.id || holder.dead || hasToken(holder, 'fool', 'No Ability') || impaired(holder, 'fool', grim)) return null;
      if (otherProtection(grim, target, how, 'fool')) return null;
      return 'is the Fool, who doesn’t die the first time (their ability is used now: NO ABILITY)';
    },
  },

  // ---- Outsiders
  tinker: {
    idle: (grim) => (grim.first ? 'Not tonight.' : null),
    outcome: (grim, holder) => {
      const off = impaired(holder, 'tinker', grim);
      if (off) return { ...nothing(`The Tinker ${off}, so their ability can’t kill them tonight.`), unreliable: off, alt: { panels: [], effects: [killFx(holder.id, 'tinker')], label: 'They die anyway' } };
      const safe = protectedFrom(grim, holder, nightKill('tinker', false));
      if (safe) return nothing(`${holder.name} ${safe}, so the Tinker can’t die tonight.`);
      return { ...nothing(`The Tinker might die tonight, if you like: choose ${holder.name} below (best not when it would end the game). Or nobody.`), pickVictim: true };
    },
  },
  moonchild: {
    // The Moonchild chooses publicly by day once they learn they died; their DEAD reminder marks who.
    wakesDead: true,
    idle: (grim, holder) => {
      if (grim.first) return 'Not tonight.';
      if (withToken(grim, 'moonchild', 'Dead').length) return null;
      const byDay = holder.dead && grim.diedToday.includes(holder.id) && !grim.diedTonight.includes(holder.id);
      // (A Moonchild who died last night chose by day too, but the game can't see last night's deaths: the reminder says.)
      return byDay ? null : 'The Moonchild didn’t die today (if they died last night and chose a player today, put the Moonchild’s DEAD reminder on that player).';
    },
    outcome: (grim, holder) => {
      const t = withToken(grim, 'moonchild', 'Dead').find((s) => s.id !== holder.id);
      const clear = withToken(grim, 'moonchild', 'Dead').length ? [untoken('moonchild', 'Dead')] : [];
      if (!t) {
        return {
          ...nothing('The Moonchild died today: the player they publicly chose dies tonight, if good. Choose them below (nobody, if they chose an evil player).'),
          effects: clear,
          pickVictim: true,
        };
      }
      const goon = t.roleId === 'goon' ? ['The Goon dies if they were good when chosen, whatever they are now.'] : [];
      if (t.evil) {
        const off = impaired(holder, 'moonchild', grim);
        return { ...nothing(`${t.name} is evil, so nobody dies.`, ...registerNotes(grim, [t], 'good'), ...goon), effects: clear, unreliable: off ?? undefined };
      }
      const out = kill(grim, holder, 'moonchild', [t], false);
      return {
        ...out,
        effects: [...clear, ...out.effects],
        notes: [`The Moonchild chose ${t.name}, who is good.`, ...out.notes, ...registerNotes(grim, [t], 'evil'), ...goon],
        alt: out.alt && { ...out.alt, effects: [...clear, ...out.alt.effects] },
      };
    },
  },
  goon: { nightly: ['Drunk'] },
  lunatic: {
    // The first night is laid out as before (fake Demon info for the Lunatic, the Demon told who they are).
    // Sleeps when the Demon they think they are would (a Zombuul after a death today, a Shabaloth on the first night).
    idle: (grim, holder) => {
      if (holder.dead) return `${holder.name} is dead.`;
      if (grim.first) return null;
      const believed = holder.shownRoleId ?? 'imp';
      return believed === 'lunatic' ? null : (ruleFor(believed)?.idle?.(grim, holder) ?? null);
    },
    informs: (grim) => (grim.first ? [] : living(grim, 'demon').map((s) => s.id)),
    nightly: ['Chosen'],
    ask: (grim, asker) => {
      if (grim.first) return null;
      // Asked whatever the Demon they think they are is asked.
      const believed = asker.shownRoleId ?? 'imp';
      return ruleFor(believed)?.ask?.(grim, asker, asker) ?? ask1('Who do you want to kill?');
    },
    outcome: (grim, holder, choices) => {
      const c = choices[holder.id] ?? {};
      const seats = seatsOf(grim, c.seatIds);
      const chose = [...seats.map((s) => s.name), ...(c.roleIds ?? []).map((id) => `the ${roleName(grim, id)}`)];
      const demons = living(grim, 'demon').map((s) => s.id);
      // Choosing the Goon counts: the Lunatic is drunk (nothing changes) and the Goon turns good.
      const bite = goonBite(grim, holder, 'lunatic', seats);
      return {
        to: demons,
        panels: [panel({ card: 'thisPlayerIs', roleIds: ['lunatic'], seatIds: [holder.id], text: chose.length ? `They chose ${chose.join(' & ')}.` : 'They chose nobody.' })],
        effects: [...seats.map((s) => ({ k: 'token' as const, seatId: s.id, roleId: 'lunatic', text: 'Chosen' })), ...(bite?.effects ?? [])],
        tell: bite?.tell,
        notes: [`Nothing happens to ${chose.join(' & ') || 'anyone'}: the Lunatic isn’t really the Demon. The Demon is told.`, ...(bite ? [bite.note] : [])],
      };
    },
  },

  // ---- Minions
  godfather: {
    idle: (grim, holder) => {
      if (holder.dead) return `${holder.name} is dead.`;
      if (grim.first) return null;
      return grim.seats.some((s) => s.team === 'outsider' && grim.diedToday.includes(s.id) && !grim.diedTonight.includes(s.id)) ? null : 'No Outsider died today.';
    },
    ask: (grim) => (grim.first ? null : ask1('Who do you want to kill?')),
    outcome: (grim, holder, choices, rand) => {
      if (!grim.first) return attack(grim, holder, 'godfather', picked(grim, holder, choices), false);
      const outsiders = [...new Set(grim.seats.filter((s) => s.team === 'outsider').map((s) => s.roleId!))];
      const others = shuffled(grim.script.filter((r) => r.team === 'outsider' && !outsiders.includes(r.id)).map((r) => r.id), rand).slice(0, Math.max(1, outsiders.length));
      const list = (ids: string[]) => panel({ roleIds: ids, text: ids.length ? 'These Outsiders are in play.' : 'No Outsiders are in play.' });
      return {
        to: [holder.id],
        panels: [list(outsiders)],
        effects: [],
        notes: [],
        unreliable: impaired(holder, 'godfather', grim) ?? undefined,
        alt: { panels: [list(others.length ? others : [])], effects: [], label: others.length ? 'Show other Outsiders' : 'Say none are in play' },
      };
    },
  },
  devilsadvocate: {
    // A dead Devil's Advocate's step only takes their reminder off (the protection ends with them).
    wakesDead: true,
    idle: (grim, holder) => (holder.dead && !withToken(grim, 'devilsadvocate', 'Survives Execution').length ? `${holder.name} is dead.` : null),
    ask: (_grim, asker) => (asker.dead ? null : ask1('Who do you want to save from execution tomorrow? (Not the player you chose last night.)', { only: 'alive' })),
    outcome: (grim, holder, choices) => {
      const clear = untoken('devilsadvocate', 'Survives Execution');
      if (holder.dead) return { ...nothing('The Devil’s Advocate is dead, so their protection is gone.'), effects: [clear] };
      const t = picked(grim, holder, choices)[0];
      if (!t) return nothing('They chose nobody.');
      if (t.dead) return nothing(`${t.name} is dead: the Devil’s Advocate must choose a living player (ask again).`);
      // The reminder stays from last night until they choose again.
      if (hasToken(t, 'devilsadvocate', 'Survives Execution')) return nothing(`${t.name} was chosen last night: the Devil’s Advocate must choose someone else (ask again).`);
      const bite = goonBite(grim, holder, 'devilsadvocate', [t]);
      const mark = token(t.id, 'devilsadvocate', 'Survives Execution');
      const off = impaired(holder, 'devilsadvocate', grim) ?? (bite ? 'is drunk (they chose the Goon)' : null);
      if (off) {
        return {
          to: [],
          panels: [],
          effects: [clear, ...(bite?.effects ?? [])],
          tell: bite?.tell,
          notes: [...(bite ? [bite.note] : []), `The Devil’s Advocate ${off}, so ${t.name} isn’t protected.`],
          unreliable: off,
          alt: { panels: [], effects: [...(bite?.effects ?? []), mark], label: `Protect ${t.name} anyway` },
        };
      }
      return {
        to: [],
        panels: [],
        effects: [mark],
        notes: [`If ${t.name} is executed tomorrow, they don’t die (say they were executed and stay alive). Not if the Devil’s Advocate is drunk, poisoned or dead by then.`],
      };
    },
  },
  assassin: {
    idle: (grim, holder) => (grim.first ? 'Not tonight.' : hasToken(holder, 'assassin', 'No Ability') ? 'They have used their ability.' : null),
    ask: () => ask1('Do you want to kill someone tonight? Choose them, or nobody to wait.', { optional: true }),
    outcome: (grim, holder, choices) => {
      const t = picked(grim, holder, choices)[0];
      if (!t) return nothing('The Assassin keeps their ability for now.');
      const used = token(holder.id, 'assassin', 'No Ability');
      // Nothing stops the Assassin's kill, not even the Goon's drink: the Goon still dies (and turns evil).
      const bite = goonBite(grim, holder, 'assassin', [t]);
      const out = kill(grim, holder, 'assassin', [t], false, { unstoppable: true });
      const always = [used, ...(bite?.effects ?? [])];
      const notes = [...(bite ? [bite.note] : []), ...out.notes];
      if (t.dead) notes.push('The ability is used all the same.');
      if (t.roleId === 'zombuul' && !t.dead) notes.push('Nothing stops the Assassin: you decide whether the Zombuul really dies (good wins) or lives on, registering as dead.');
      return { ...out, effects: [...always, ...out.effects], tell: bite?.tell, notes, alt: out.alt && { ...out.alt, effects: [...always, ...out.alt.effects] } };
    },
  },

  // ---- Demons
  pukka: {
    // Chosen by the Exorcist, it doesn't wake, but the player it poisoned before still dies.
    idle: (grim, holder) => (exorcised(grim, holder) && !pukkaVictims(grim).some((s) => !s.dead) ? `The Exorcist chose ${holder.name}, so the Pukka doesn’t wake tonight.` : null),
    ask: (grim, asker) => (exorcised(grim, asker) ? null : ask1('Who do you want to poison?')),
    outcome: (grim, holder, choices) => {
      const blocked = exorcised(grim, holder);
      const t = blocked ? undefined : picked(grim, holder, choices)[0];
      const prev = pukkaVictims(grim);
      const alive = prev.filter((s) => !s.dead);
      const notes: string[] = [];
      if (blocked) notes.push('The Exorcist chose the Pukka: it poisons nobody tonight, but the player it poisoned before still dies.');
      else if (!t) notes.push('The Pukka chose nobody to poison.');
      for (const s of prev.filter((x) => x.dead)) notes.push(`${s.name} is already dead, so the poison doesn’t kill them again; they stay poisoned until that’s settled (take the reminder off at dawn).`);
      const bite = t ? goonBite(grim, holder, 'pukka', [t]) : null;
      const poison = t ? [token(t.id, 'pukka', 'Poisoned', false)] : [];
      const healthy = alive.map((s) => untoken('pukka', 'Poisoned', s.id));
      const off = impaired(holder, 'pukka', grim) ?? (bite ? 'is drunk (they chose the Goon)' : null);
      if (off) {
        // Nothing new is poisoned, and the poisoned player doesn't die yet: they stay poisoned until the Pukka is sober.
        return {
          to: [],
          panels: [],
          effects: bite?.effects ?? [],
          tell: bite?.tell,
          notes: [...notes, ...(bite ? [bite.note] : []), `The Pukka ${off}: nobody new is poisoned${alive.length ? `, and ${names(alive)} doesn’t die yet (still poisoned)` : ''}.`],
          unreliable: off,
          alt: { panels: [], effects: [...(bite?.effects ?? []), ...alive.map((s) => killFx(s.id, 'pukka')), ...healthy, ...poison], label: 'Do it anyway' },
        };
      }
      // The previously poisoned player dies (unless something keeps them alive), then is healthy either way.
      const deaths = alive.length ? kill(grim, holder, 'pukka', alive, true) : nothing();
      if (t) notes.push(`${t.name} is poisoned.`);
      return { to: [], panels: [], effects: [...deaths.effects, ...healthy, ...poison], notes: [...notes, ...alive.map((s) => `${s.name}, poisoned last time, dies then becomes healthy.`), ...deaths.notes] };
    },
  },
  shabaloth: {
    idle: (grim) => (grim.first ? 'Not tonight.' : null),
    ask: () => askN(2, 'Which 2 players do you want to kill?'),
    outcome: (grim, holder, choices) => {
      const chosen = picked(grim, holder, choices);
      // Its DEAD reminders mark tonight's choices, for a regurgitation tomorrow night.
      const marks = [untoken('shabaloth', 'Dead'), ...chosen.map((s) => token(s.id, 'shabaloth', 'Dead', false))];
      const out = attack(grim, holder, 'shabaloth', chosen, true, marks);
      const back = shabalothBack(grim, holder);
      const notes = [...regurgitate(back), ...out.notes];
      // Bringing one back is the other way you might go (when there's no false answer to offer already).
      if (out.alt || !back.length || impaired(holder, 'shabaloth', grim)) return { ...out, notes };
      const up = back[0];
      return { ...out, notes, alt: { panels: [], effects: [...out.effects, { k: 'revive', seatId: up.id }, token(up.id, 'shabaloth', 'Alive', false)], label: `Also regurgitate ${up.name}`, tell: out.tell } };
    },
  },
  po: {
    idle: (grim) => (grim.first ? 'Not tonight.' : null),
    ask: (_grim, asker) =>
      hasToken(asker, 'po', '3 Attacks') ? askN(3, 'You chose no-one last time: which 3 players do you want to kill?') : ask1('Who do you want to kill? (Or no-one, to choose 3 next time.)', { optional: true }),
    outcome: (grim, holder, choices) => {
      const charged = hasToken(holder, 'po', '3 Attacks');
      const chosen = picked(grim, holder, choices);
      if (!chosen.length) {
        if (charged) return nothing('The Po must choose 3 players tonight (ask again).');
        // Even drunk or poisoned, choosing no-one charges it.
        return { to: [], panels: [], effects: [token(holder.id, 'po', '3 Attacks')], notes: ['The Po chose no-one: next time it acts, it chooses 3 players.'] };
      }
      return attack(grim, holder, 'po', chosen, true, charged ? [untoken('po', '3 Attacks', holder.id)] : []);
    },
  },
  zombuul: {
    // After its first death it registers as dead but still acts: a dead Zombuul at night is that one.
    wakesDead: true,
    idle: (grim) => {
      if (grim.first) return 'Not tonight.';
      // Its own "death" today counts; an execution of the already dead doesn't (that isn't a death).
      const day = seatsOf(
        grim,
        grim.diedToday.filter((id) => !grim.diedTonight.includes(id)),
      );
      return day.length ? `${names(day)} died today, so the Zombuul doesn’t wake.` : null;
    },
    ask: () => ask1('Who do you want to kill?'),
    outcome: (grim, holder, choices) => attack(grim, holder, 'zombuul', picked(grim, holder, choices), true),
    onDeath: (grim, holder, target) => {
      if (target.id !== holder.id || holder.dead) return null;
      const off = impaired(holder, 'zombuul', grim);
      if (off) return { notes: [`${holder.name} is the Zombuul and ${off}: it really dies, and good wins.`] };
      // Its DEAD reminder marks that the one false death is spent.
      return {
        effects: [token(holder.id, 'zombuul', 'Dead', false)],
        notes: [`${holder.name} is the Zombuul: the first time it dies it lives on, registering as dead. Say it died as usual; it keeps acting at night.`],
      };
    },
  },
};
