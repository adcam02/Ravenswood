import {
  ask1,
  askCharacter,
  askN,
  askYesNo,
  believedRole,
  hasToken,
  holdersOf,
  impaired,
  killer,
  killOutcome,
  living,
  neighbours,
  nothing,
  onlyAt,
  panel,
  pick,
  players,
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

// ---------------------------------------------------------------- shared by this file's characters

const names = (list: NSeat[]) => list.map((s) => s.name).join(' & ') || 'nobody';
const the = (grim: Grim, id: string | null | undefined) => `the ${roleName(grim, id)}`;
const chosenSeats = (grim: Grim, c: Choice | undefined): NSeat[] => (c?.seatIds ?? []).map((id) => seatOf(grim, id)).filter((s): s is NSeat => Boolean(s));
const minionsOf = (grim: Grim) => grim.seats.filter((s) => s.team === 'minion');
const demonsOf = (grim: Grim) => grim.seats.filter((s) => s.team === 'demon');
/** Someone really has this character. */
const has = (grim: Grim, roleId: string) => grim.seats.some((s) => s.roleId === roleId);
/** Someone has it, alive, with their ability working (the Poppy Grower, the Magician the jinxes ask about). */
const working = (grim: Grim, roleId: string) => grim.seats.some((s) => s.roleId === roleId && !s.dead && !impaired(s, roleId, grim));
const onScript = (grim: Grim, roleId: string) => grim.script.some((r) => r.id === roleId);

/** Good characters on the script that nobody has or thinks they have (bluffs, the Boffin's ability). */
function notInPlayGood(grim: Grim, not: string[] = []): string[] {
  const used = new Set(grim.seats.flatMap((s) => [s.roleId, s.shownRoleId]));
  return grim.script.filter((r) => (r.team === 'townsfolk' || r.team === 'outsider') && !used.has(r.id) && !not.includes(r.id)).map((r) => r.id);
}

/**
 * A counter kept on the holder with reminders ("Night 2", "Day 3"): tonight's goes on, the others come off. Only the
 * tokens actually out are taken off, so the Storyteller isn't shown changes that do nothing.
 */
function counter(grim: Grim, holder: NSeat, roleId: string, word: 'Night' | 'Day', n: number, max: number): NightEffect[] {
  const out: NightEffect[] = [];
  for (let k = 1; k <= max; k++) if (k !== n && withToken(grim, roleId, `${word} ${k}`).length) out.push({ k: 'untoken', roleId, text: `${word} ${k}` });
  if (n >= 1 && n <= max && !hasToken(holder, roleId, `${word} ${n}`)) out.push({ k: 'token', seatId: holder.id, roleId, text: `${word} ${n}`, only: true });
  return out;
}

/** Living players something in play keeps safe from this kill, for when the Storyteller picks who dies. */
function safeFrom(grim: Grim, how: KillHow): string[] {
  return living(grim).flatMap((s) => {
    const why = protectedFrom(grim, s, how);
    return why ? [`${s.name} ${why}: they can’t die of it.`] : [];
  });
}

/**
 * "A player might die": the Storyteller picks who (or nobody). `off`: why it does nothing tonight (a drunk or
 * poisoned Demon), said in a full sentence. The picker doesn't check protections, so they're listed.
 */
function mightDie(grim: Grim, roleId: string, notes: string[], off?: { why: string; say: string }): NightOutcome {
  if (off) return { to: [], panels: [], effects: [], notes: [...notes, off.say], unreliable: off.why, pickVictim: true };
  return { to: [], panels: [], effects: [], notes: [...notes, 'Choose who dies below, or nobody.', ...safeFrom(grim, { by: roleId, demon: true, night: true })], pickVictim: true };
}

/** Puts two suggestions together: one step that does both (Riot's change of character and its jinxed choice). */
function merge(a: NightOutcome, b: NightOutcome): NightOutcome {
  return {
    ...a,
    ...b,
    to: [...new Set([...a.to, ...b.to])],
    panels: [...a.panels, ...b.panels],
    effects: [...a.effects, ...b.effects],
    notes: [...a.notes, ...b.notes],
    tell: a.tell?.length || b.tell?.length ? [...(a.tell ?? []), ...(b.tell ?? [])] : undefined,
    unreliable: b.unreliable ?? a.unreliable,
    alt: b.alt ?? a.alt,
    pickVictim: a.pickVictim || b.pickVictim,
  };
}

// ---- Riot's and the Leviathan's jinxes with the Banshee, Farmer, Ravenkeeper and Sage

const DEATHLESS = ['banshee', 'farmer', 'ravenkeeper', 'sage'];
/** With one of these in play, Riot or the Leviathan chooses a player each night* (instead of a kill they don't have). */
const choosesNightly = (grim: Grim) => !grim.first && grim.seats.some((s) => DEATHLESS.includes(s.roleId ?? ''));
const jinxAsk = () => ask1('Choose an alive good player you haven’t chosen before.', { only: 'alive' });

function jinxChoice(grim: Grim, holder: NSeat, roleId: string, choice: Choice | undefined, rand: () => number): NightOutcome {
  const who = roleName(grim, roleId);
  const t = seatOf(grim, choice?.seatIds?.[0]);
  if (!t) return nothing(`The ${who} chose nobody (they must choose a player each night, with this jinx).`);
  const head = `The ${who} chose ${t.name} (${the(grim, t.roleId)}). It has to be a different player from previous nights.`;
  const off = impaired(holder, roleId, grim);
  if (off) return { ...nothing(head, `The ${who} ${off}, so nothing happens to them.`), unreliable: off };
  const notes = [head, ...(t.evil ? [`${t.name} isn’t good: the jinx says an alive good player.`] : [])];
  if (t.roleId === 'banshee') {
    const k = killOutcome(grim, holder, roleId, [t.id], true);
    const died = k.effects.some((e) => e.k === 'kill' && e.seatId === t.id);
    return { ...k, notes: [...notes, ...k.notes, ...(died ? [`${t.name} dies and gains the Banshee’s ability: announce that the Demon killed them. From now on they may nominate twice a day and vote twice per nomination.`] : [])] };
  }
  if (t.roleId === 'farmer') return nothing(...notes, `${t.name} uses the Farmer’s ability without dying: an alive good player becomes a Farmer. Choose who, change their character and tell them, by hand.`);
  if (t.roleId === 'ravenkeeper') return nothing(...notes, `${t.name} uses the Ravenkeeper’s ability without dying: wake them to choose a player and learn that player’s character (by hand).`);
  if (t.roleId === 'sage') {
    // The Sage learns that the Demon is 1 of 2 players, as if the Demon had killed them.
    const others = shuffled(players(grim).filter((s) => s.id !== holder.id && s.id !== t.id), rand);
    const two = shuffled([holder, ...others.slice(0, 1)], rand).map((s) => s.id);
    const wrong = others.filter((s) => s.team !== 'demon').slice(0, 2).map((s) => s.id);
    return {
      to: [t.id],
      panels: [panel({ roleIds: ['sage'], seatIds: two, text: 'The Demon is one of these players.' })],
      effects: [],
      notes: [...notes, `${t.name} uses the Sage’s ability without dying: they learn the Demon (${holder.name}) is 1 of 2 players.`],
      unreliable: impaired(t, 'sage', grim) ?? undefined,
      alt: { panels: [panel({ roleIds: ['sage'], seatIds: wrong, text: 'The Demon is one of these players.' })], effects: [], label: 'Two players who aren’t the Demon' },
    };
  }
  return nothing(...notes, `${t.name} isn’t the Banshee, Farmer, Ravenkeeper or Sage, so nothing happens.`);
}

// ---- secret words and phrases (the Storyteller can change them before they're shown)

const WORDS = ['lantern', 'thimble', 'harvest', 'velvet', 'pickle', 'compass', 'meadow', 'biscuit', 'feather', 'marble', 'tangerine', 'umbrella', 'chimney', 'pebble', 'whistle', 'sapphire'];
const PHRASES = ['I smell a rat', 'mark my words', 'on the other hand', 'between you and me', 'for what it’s worth', 'to be perfectly honest', 'that rings a bell', 'cross my heart', 'I have a hunch', 'let’s not get ahead of ourselves', 'trust the process', 'mind your step'];

/** Shown a secret word or phrase on the first night (the Mezepheles, the Yaggababble), with another to give instead. */
function secret(holder: NSeat, list: string[], what: string, rule: string, rand: () => number): NightOutcome {
  const [word, other] = shuffled(list, rand);
  return {
    to: [holder.id],
    panels: [panel({ text: `Your secret ${what}: “${word}”` })],
    effects: [],
    notes: [`The secret ${what} is “${word}” (change it before showing, if you like). Keep it in mind: ${rule}`],
    alt: { panels: [panel({ text: `Your secret ${what}: “${other}”` })], effects: [], label: `A different ${what}` },
  };
}

// ---- the Boffin: the Demon has a good character's ability

/**
 * The Boffin's reminder on the Demon names the good character whose ability the Demon has (roles.json gives the
 * Boffin no reminder of its own, so the token's text is that character's name).
 */
const BOFFIN_BANNED = new Set(['drunk', 'heretic', 'ogre', 'politician']);
function lentAbilities(grim: Grim): { demon: NSeat; roleId: string }[] {
  return grim.seats.flatMap((s) =>
    s.reminders.filter((r) => r.roleId === 'boffin').flatMap((r) => {
      const id = grim.script.find((x) => x.name === r.text || x.id === r.text)?.id;
      return id ? [{ demon: s, roleId: id }] : [];
    }),
  );
}
/**
 * What the borrowed ability does to everyone else (a Soldier Demon is safe from the Demon, a Tea Lady Demon keeps
 * its neighbours alive): that character's own rule, with the Demon as its holder. Only while the Boffin is alive and
 * sober. `lending` stops the Boffin's own sobriety check from asking the Boffin again.
 */
let lending = false;
function viaBoffin<T>(grim: Grim, boffin: NSeat, fn: (rule: NightRole, as: NSeat) => T | null | undefined): T | null {
  if (lending || boffin.dead) return null;
  lending = true;
  try {
    if (impaired(boffin, 'boffin', grim)) return null;
    for (const { demon, roleId } of lentAbilities(grim)) {
      const rule = ruleFor(roleId);
      const got = rule && fn(rule, { ...demon, roleId, shownRoleId: null });
      if (got) return got;
    }
    return null;
  } finally {
    lending = false;
  }
}

// ---- the Xaan

/** X: as many Outsiders as are in play (the Xaan's setup), living or dead. */
const xaanX = (grim: Grim) => grim.seats.filter((s) => s.team === 'outsider').length;
/** It's night X (and the day after it, until dusk): the night's number, or the X token the Xaan's step put out. */
const xaanNight = (grim: Grim, holder: NSeat) => hasToken(holder, 'xaan', 'X') || (xaanX(grim) > 0 && grim.night === xaanX(grim));
let checkingXaan = false;

// ---- the Summoner

/** A player becomes an evil Demon of the Summoner's choice (and the jinxes that come with some Demons). */
function summon(grim: Grim, holder: NSeat, t: NSeat | undefined, demonId: string | undefined, base: NightEffect[]): NightOutcome {
  if (!t || !demonId) return { ...nothing(`The Summoner chose no ${!t ? 'player' : 'Demon'}: choose by hand.`), effects: base };
  const notes = [`${t.name} (${the(grim, t.roleId)}) becomes an evil ${roleName(grim, demonId)}.`];
  let effects: NightEffect[] = [{ k: 'become', seatId: t.id, roleId: demonId }, { k: 'align', seatId: t.id, evil: true }];
  let tell = [t.id];
  if (demonId === 'legion') {
    // The jinx: a summoned Legion makes every evil player Legion.
    const evil = [...new Set([t, ...players(grim).filter((s) => s.evil)])];
    effects = evil.flatMap((s): NightEffect[] => [{ k: 'become', seatId: s.id, roleId: 'legion' }, { k: 'align', seatId: s.id, evil: true }]);
    tell = evil.map((s) => s.id);
    notes.push(`Legion was summoned, so every evil player becomes Legion: ${names(evil)}.`);
  }
  if (demonId === 'lordoftyphon') notes.push('A summoned Lord of Typhon must neighbour a Minion, and its other neighbour becomes an evil Minion: do that by hand.');
  if (demonId === 'zombuul' && t.dead) notes.push(`${t.name} is dead: a summoned Zombuul has already “died once”.`);
  else if (t.dead) notes.push(`${t.name} is dead: a dead Demon (if no other Demon lives, good may win).`);
  if (demonsOf(grim).some((s) => !s.dead && s.id !== t.id)) notes.push('There is already a living Demon: with two, deaths tonight are arbitrary (you decide who dies).');
  const off = impaired(holder, 'summoner', grim);
  if (off) {
    return {
      to: [],
      panels: [],
      effects: base,
      notes: [`They chose ${t.name} to become the ${roleName(grim, demonId)}, but the Summoner ${off}, so nobody becomes the Demon.`],
      unreliable: off,
      alt: { panels: [], effects: [...base, ...effects], label: 'Make the Demon anyway' },
    };
  }
  return { to: [], panels: [], effects: [...base, ...effects], tell, notes };
}

// ---- Lil' Monsta

/** Who babysits Lil' Monsta now (the Is The Demon reminder). */
const babysitter = (grim: Grim) => withToken(grim, 'lilmonsta', 'Is The Demon')[0];

/** The Carousel's Minions and Demons (the experimental characters). */
export const CAROUSEL_EVIL: Record<string, NightRole> = {
  // ---- Minions
  mezepheles: {
    // The secret word is said by day: the Storyteller marks that player TURNS EVIL, and tonight they turn.
    idle: (grim, holder) => {
      if (grim.first) return null;
      if (withToken(grim, 'mezepheles', 'Turns Evil').some((s) => !s.evil)) return null;
      return hasToken(holder, 'mezepheles', 'No Ability') ? 'They have used their ability.' : 'No good player has said the secret word (mark them TURNS EVIL when one does).';
    },
    outcome: (grim, holder, _c, rand) => {
      if (grim.first) return secret(holder, WORDS, 'word', 'the 1st good player to say it turns evil that night (mark them TURNS EVIL).', rand);
      const pending = withToken(grim, 'mezepheles', 'Turns Evil').filter((s) => !s.evil);
      const t = pending[0];
      if (!t) return nothing('No good player carries TURNS EVIL: nothing happens.');
      const used: NightEffect[] = hasToken(holder, 'mezepheles', 'No Ability') ? [] : [{ k: 'token', seatId: holder.id, roleId: 'mezepheles', text: 'No Ability' }];
      const turn: NightEffect[] = [{ k: 'align', seatId: t.id, evil: true }];
      const notes = [`${t.name} said the secret word: they turn evil tonight, keeping their character, and are told.`, ...(pending.length > 1 ? [`Only the 1st good player to say it turns: ${names(pending.slice(1))} also carry TURNS EVIL.`] : [])];
      const off = impaired(holder, 'mezepheles', grim);
      if (off) {
        return { to: [], panels: [], effects: used, notes: [...notes, `The Mezepheles ${off}, so ${t.name} stays good (the word has been said, so the ability is used up).`], unreliable: off, alt: { panels: [], effects: [...turn, ...used], label: 'Turn them evil anyway' } };
      }
      return { to: [], panels: [], effects: [...turn, ...used], tell: [t.id], notes };
    },
  },

  harpy: {
    nightly: ['Mad', '2nd'],
    ask: () => askN(2, 'Choose 2 players, in order: tomorrow the 1st must be mad that the 2nd is evil, or one or both might die.'),
    outcome: (grim, holder, choices) => {
      const [a, b] = chosenSeats(grim, choices[holder.id]);
      if (!a || !b) return nothing('The Harpy has to choose 2 players.');
      const tokens: NightEffect[] = [
        { k: 'token', seatId: a.id, roleId: 'harpy', text: 'Mad', only: true },
        { k: 'token', seatId: b.id, roleId: 'harpy', text: '2nd', only: true },
      ];
      const off = impaired(holder, 'harpy', grim);
      const notes = [
        `${a.name} is woken and shown the Harpy, then ${b.name}.`,
        `Tomorrow, if ${a.name} isn’t mad that ${b.name} is evil, ${a.name} might die, and ${b.name} might too (your call).`,
        ...(a.dead ? [`${a.name} is dead.`] : []),
      ];
      return {
        to: [a.id],
        panels: [panel({ card: 'selectedYou', roleIds: ['harpy'], seatIds: [b.id], text: 'Tomorrow, be mad that this player is evil, or one or both of you might die.' })],
        effects: off ? [] : tokens,
        notes: off ? [...notes, `The Harpy ${off}: wake ${a.name} as usual, but nothing happens tomorrow, whatever they do.`] : notes,
        unreliable: off ?? undefined,
        alt: off ? { panels: [], effects: tokens, label: 'Place the tokens anyway' } : { panels: [], effects: [], label: 'Wake them, but place no tokens' },
      };
    },
  },

  fearmonger: {
    ask: () => ask1('Who do you want to choose? If you nominate and execute them, their team loses.'),
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('The Fearmonger chose nobody.');
      const before = withToken(grim, 'fearmonger', 'Fear')[0];
      const fresh = !before || before.id !== t.id;
      const token: NightEffect[] = [{ k: 'token', seatId: t.id, roleId: 'fearmonger', text: 'Fear', only: true }];
      const off = impaired(holder, 'fearmonger', grim);
      const notes = [
        `${t.name} (${the(grim, t.roleId)}): if the Fearmonger nominates and executes them, their team loses.`,
        fresh ? 'A new player: announce at dawn that the Fearmonger has chosen a player.' : `${t.name} was chosen last night too, so there’s no announcement.`,
      ];
      // The jinx: the Vizier wakes with the Fearmonger and learns who they chose (and can't execute them at once).
      const viziers = holdersOf(grim, 'vizier').filter((s) => !s.dead);
      const out: NightOutcome = {
        to: viziers.map((s) => s.id),
        panels: viziers.length ? [panel({ roleIds: ['fearmonger'], seatIds: [t.id], text: 'The Fearmonger chose this player: you can’t choose to execute them immediately.' })] : [],
        effects: off ? [] : token,
        notes: [...notes, ...(viziers.length ? [`${names(viziers)} (the Vizier) wakes with the Fearmonger and learns who they chose.`] : [])],
      };
      if (off) {
        return {
          ...out,
          notes: [...out.notes, `The Fearmonger ${off}, so the choice does nothing (announce it anyway if you like, so nobody can tell).`],
          unreliable: off,
          alt: { panels: [], effects: token, label: 'Place the token anyway' },
        };
      }
      return { ...out, alt: { panels: [], effects: [], label: 'Place no token' } };
    },
  },

  wizard: {
    // A wish is once per game: once a Wizard ? reminder is out, it's been made.
    idle: (grim) => (grim.seats.some((s) => hasToken(s, 'wizard', '?')) ? 'The Wizard has made their wish (a ? reminder is out): anything it still needs is up to you, by hand.' : null),
    ask: () => askYesNo('Do you want to make your wish now? (You’ll tell the Storyteller what it is.)'),
    outcome: (grim, holder, choices) => {
      if (!choices[holder.id]?.answer) return nothing('The Wizard isn’t making a wish tonight.');
      const off = impaired(holder, 'wizard', grim);
      const notes = [
        'The Wizard is making their once-per-game wish: ask them privately what it is. You decide whether it’s granted, what it costs and the clue it leaves, and do whatever that needs by hand.',
        'A ? reminder goes on the Wizard to show the wish is made: move it (and the other ?) to wherever the clue points.',
      ];
      const mark: NightEffect[] = [{ k: 'token', seatId: holder.id, roleId: 'wizard', text: '?' }];
      if (off) return { to: [], panels: [], effects: mark, notes: [...notes, `The Wizard ${off}, so the wish isn’t granted (it’s still used up).`], unreliable: off };
      return { to: [], panels: [], effects: mark, notes };
    },
  },

  widow: {
    idle: onlyAt('first'),
    ask: () => ask1('Who do you want to poison?'),
    outcome: (grim, holder, choices, rand) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      const off = impaired(holder, 'widow', grim);
      // The jinx: with the Poppy Grower's ability working, the Widow doesn't see the Grimoire.
      const sees = !working(grim, 'poppygrower');
      const known = withToken(grim, 'widow', 'Know')[0];
      const know = known ?? pick(grim.seats.filter((s) => !s.evil && s.team !== null && s.id !== holder.id && !s.dead), rand);
      const poison: NightEffect[] = t ? [{ k: 'token', seatId: t.id, roleId: 'widow', text: 'Poisoned', only: true }] : [];
      const knowToken: NightEffect[] = know && !known ? [{ k: 'token', seatId: know.id, roleId: 'widow', text: 'Know', only: true }] : [];
      const notes = [
        t ? `${t.name} (${the(grim, t.roleId)}) is poisoned, for as long as the Widow lives and is sober.` : 'The Widow chose nobody to poison.',
        know
          ? `${know.name} is the good player marked KNOW: once the Widow is asleep, wake ${know.name} and show them the Widow token (by hand: the game can’t show the Widow the Grimoire and them the token in one go).`
          : 'No good player to mark KNOW.',
        ...(know ? registerNotes(grim, [know], 'good') : []),
        ...(sees ? [] : ['The Poppy Grower has their ability, so the Widow doesn’t see the Grimoire (the jinx).']),
        ...(sees && has(grim, 'magician') ? ['The Magician is in play: take the Demon’s and the Magician’s character tokens out of what the Widow sees (the jinx).'] : []),
      ];
      return {
        to: sees ? [holder.id] : [],
        panels: [],
        grimoire: sees,
        effects: off ? knowToken : [...poison, ...knowToken],
        notes: off ? [...notes, `The Widow ${off}, so ${t ? `${t.name} isn’t poisoned` : 'nothing happens'}.`] : notes,
        unreliable: off ?? undefined,
        alt: off ? { panels: [], effects: [...poison, ...knowToken], label: 'Poison them anyway' } : { panels: [], effects: knowToken, label: 'Poison nobody' },
      };
    },
    // The jinx: if the Widow is (or has been) in play, the Damsel is poisoned.
    impairs: (_grim, _holder, target) => (target.roleId === 'damsel' ? 'is poisoned (a Widow is in play)' : null),
  },

  xaan: {
    nightly: ['X'],
    idle: (grim) => {
      const x = xaanX(grim);
      if (!x) return 'No Outsiders are in play, so there’s no night X.';
      return grim.night > x ? `Night X (night ${x}) has passed.` : null;
    },
    outcome: (grim, holder) => {
      const x = xaanX(grim);
      const n = grim.night;
      const effects = counter(grim, holder, 'xaan', 'Night', n, 3);
      if (n !== x) return { to: [], panels: [], effects, notes: [`X is ${x} (the Outsiders in play): on night ${x}, all Townsfolk are poisoned until dusk.`] };
      const off = impaired(holder, 'xaan', grim);
      const mark: NightEffect[] = hasToken(holder, 'xaan', 'X') ? [] : [{ k: 'token', seatId: holder.id, roleId: 'xaan', text: 'X', only: true }];
      const townsfolk = grim.seats.filter((s) => s.team === 'townsfolk');
      if (off) return { to: [], panels: [], effects: [...effects, ...mark], notes: [`Tonight is night X (${x}), but the Xaan ${off}, so the Townsfolk aren’t poisoned.`], unreliable: off };
      return { to: [], panels: [], effects: [...effects, ...mark], notes: [`Tonight is night X (${x}): all Townsfolk (${names(townsfolk)}) are poisoned until dusk, tonight and tomorrow.`] };
    },
    // On night X every Townsfolk is poisoned until dusk (while the Xaan lives and is sober). The Xaan's own sobriety
    // is asked only once at a time: a Townsfolk whose `impairs` asks about the Xaan in turn mustn't go round forever.
    impairs: (grim, holder, target) => {
      if (target.team !== 'townsfolk' || holder.dead || !xaanNight(grim, holder) || checkingXaan) return null;
      checkingXaan = true;
      try {
        return impaired(holder, 'xaan', grim) ? null : 'is poisoned (the Xaan’s night)';
      } finally {
        checkingXaan = false;
      }
    },
  },

  marionette: {
    idle: onlyAt('first'),
    informs: (grim) => (grim.first ? demonsOf(grim).filter((s) => !s.dead).map((s) => s.id) : []),
    outcome: (grim, holder) => {
      const demons = demonsOf(grim).filter((s) => !s.dead);
      if (!demons.length) return nothing('No Demon to tell yet: the Demon learns who the Marionette is.');
      const next = neighbours(grim, demons[0].id);
      const thinks = believedRole(holder);
      const notes = [
        `${holder.name} is the Marionette (they think they’re ${the(grim, thinks)}): ${names(demons)} learns who they are.`,
        ...(next.some((s) => s.id === holder.id) ? [] : [`${holder.name} doesn’t sit next to the Demon, but the Marionette must.`]),
      ];
      const other = next.find((s) => s.id !== holder.id) ?? grim.seats.find((s) => s.id !== holder.id && !demons.includes(s));
      // The jinx: with the Magician alive, the Demon doesn't learn which neighbour it is.
      if (grim.seats.some((s) => s.roleId === 'magician' && !s.dead)) {
        return {
          to: demons.map((s) => s.id),
          panels: [panel({ roleIds: ['marionette'], seatIds: next.map((s) => s.id), text: 'One of your neighbours is the Marionette.' })],
          effects: [],
          notes: [...notes, 'The Magician is alive, so the Demon doesn’t learn which neighbour is the Marionette (the jinx).'],
          alt: { panels: [panel({ card: 'thisPlayerIs', roleIds: ['marionette'], seatIds: [holder.id] })], effects: [], label: 'Point to the Marionette anyway' },
        };
      }
      return {
        to: demons.map((s) => s.id),
        panels: [panel({ card: 'thisPlayerIs', roleIds: ['marionette'], seatIds: [holder.id] })],
        effects: [],
        notes,
        alt: other ? { panels: [panel({ card: 'thisPlayerIs', roleIds: ['marionette'], seatIds: [other.id] })], effects: [], label: `Point to ${other.name} instead` } : undefined,
      };
    },
  },

  wraith: {
    // Nothing of its own: the Wraith may open their eyes whenever other evil players wake.
    outcome: (grim, holder) => {
      const evil = players(grim).filter((s) => s.evil && !s.dead && s.id !== holder.id);
      return nothing(
        `The Wraith may open their eyes at night: whenever you wake another evil player tonight (${names(evil)}), wake ${holder.name} as well, by hand (the game doesn’t wake them alongside yet).`,
      );
    },
  },

  summoner: {
    idle: (grim) => {
      if (grim.night > 3) return 'They have used their ability (the Demon was summoned on night 3).';
      // The Pukka's jinx: one summoned on the 2nd night is the Summoner's Demon.
      if (grim.night === 3 && has(grim, 'pukka')) return 'A Pukka was summoned last night: the Summoner’s ability is used.';
      return null;
    },
    ask: (grim) => {
      if (grim.night === 3) {
        // The jinx: with the Poppy Grower alive, the Summoner picks the Demon but not the player.
        if (grim.seats.some((s) => s.roleId === 'poppygrower' && !s.dead)) return askCharacter('Which Demon do you want to summon? (The Storyteller chooses who becomes it.)', { teams: ['demon'] });
        return { kind: 'players', count: 1, chars: 1, teams: ['demon'], prompt: 'Choose a player and a Demon: they become that evil Demon.' };
      }
      // The jinx: a Pukka may be summoned on the 2nd night instead.
      if (grim.night === 2 && onScript(grim, 'pukka')) return { kind: 'players', count: 1, chars: 1, teams: ['demon'], optional: true, prompt: 'You may summon a Pukka tonight instead of tomorrow: choose a player and the Pukka, or nobody.' };
      return null;
    },
    outcome: (grim, holder, choices, rand) => {
      const n = grim.night;
      const base = counter(grim, holder, 'summoner', 'Night', n, 3);
      const c = choices[holder.id];
      if (grim.first) {
        const set = (grim.bluffs ?? []).slice(0, 3);
        const bluffs = set.length ? set : shuffled(notInPlayGood(grim), rand).slice(0, 3);
        const others = shuffled(notInPlayGood(grim, bluffs), rand).slice(0, 3);
        return {
          to: [holder.id],
          panels: [panel({ card: 'notInPlay', roleIds: bluffs })],
          effects: base,
          notes: [set.length ? 'There’s no Demon, so the Summoner gets the three bluffs.' : 'No bluffs are set: these good characters aren’t in play (set them as the bluffs, so you remember what the Summoner was shown).'],
          alt: others.length ? { panels: [panel({ card: 'notInPlay', roleIds: others })], effects: base, label: 'Three other characters' } : undefined,
        };
      }
      if (n === 2) {
        const t = seatOf(grim, c?.seatIds?.[0]);
        if (!t) return { ...nothing(onScript(grim, 'pukka') ? 'The Summoner waits for the 3rd night.' : 'Night 2: the Summoner summons tomorrow night.'), effects: base };
        if (c?.roleIds?.[0] !== 'pukka') return { ...nothing(`Only a Pukka can be summoned on the 2nd night (they chose ${the(grim, c?.roleIds?.[0])}): nothing happens yet.`), effects: base };
        return summon(grim, holder, t, 'pukka', base);
      }
      if (n !== 3) return { ...nothing(), effects: base };
      const demon = c?.roleIds?.[0];
      if (!c?.seatIds?.length && demon) {
        // The Poppy Grower's jinx: the Storyteller picks who.
        const t = pick(living(grim).filter((s) => s.team !== null && !s.evil), rand);
        const out = summon(grim, holder, t, demon, base);
        return { ...out, notes: [...out.notes, `The Poppy Grower is alive, so you choose who becomes the Demon: ${t?.name ?? 'nobody'} is a suggestion (change it by hand if you like).`] };
      }
      return summon(grim, holder, seatOf(grim, c?.seatIds?.[0]), demon, base);
    },
  },

  vizier: {
    // The Storyteller declares the Vizier, except with the Investigator or Alsaahir in play (the jinxes).
    idle: (grim) => {
      if (!grim.first) return 'Not tonight.';
      const quiet = grim.seats.find((s) => s.roleId === 'investigator' || s.roleId === 'alsaahir');
      return quiet ? `Nobody is told: with ${the(grim, quiet.roleId)} in play, the Vizier isn’t declared.` : null;
    },
    outcome: (_grim, holder) => nothing(`Announce at dawn that ${holder.name} is the Vizier.`),
    // The Vizier can't die by day. Having lost their ability to the Courtier or the Preacher, they still can't (the jinxes).
    protects: (grim, holder, target, how) => {
      if (how.night || target.id !== holder.id || holder.dead) return null;
      const lost = holder.reminders.some((r) => r.roleId === 'courtier' || r.roleId === 'preacher');
      return !impaired(holder, 'vizier', grim) || lost ? 'is the Vizier, who can’t die during the day' : null;
    },
    // The jinx: with the Vizier in play, the Magician has no ability.
    impairs: (_grim, _holder, target) => (target.roleId === 'magician' ? 'has no ability (the Vizier is in play)' : null),
  },

  organgrinder: {
    nightly: ['Drunk'],
    ask: () => askYesNo('Do you want to be drunk until dusk? (If you are, voting is normal tomorrow.)'),
    outcome: (grim, holder, choices) => {
      const drunk = Boolean(choices[holder.id]?.answer);
      const off = impaired(holder, 'organgrinder', grim);
      const effects: NightEffect[] = drunk
        ? [{ k: 'token', seatId: holder.id, roleId: 'organgrinder', text: 'Drunk', only: true }]
        : hasToken(holder, 'organgrinder', 'Drunk')
          ? [{ k: 'untoken', roleId: 'organgrinder', text: 'Drunk', seatId: holder.id }]
          : [];
      const notes = [drunk ? 'The Organ Grinder chose to be drunk until dusk: tomorrow’s votes are open and counted aloud.' : 'The Organ Grinder chose to stay sober: tomorrow everyone votes with eyes closed and the tally is secret.'];
      if (off && !drunk) notes.push(`But the Organ Grinder ${off}, so voting is normal tomorrow anyway.`);
      return { to: [], panels: [], effects, notes, unreliable: off && !drunk ? off : undefined };
    },
  },

  boffin: {
    idle: onlyAt('first'),
    informs: (grim) => (grim.first ? demonsOf(grim).filter((s) => !s.dead).map((s) => s.id) : []),
    outcome: (grim, holder, _c, rand) => {
      const demons = demonsOf(grim);
      const pool = notInPlayGood(grim).filter((id) => !BOFFIN_BANNED.has(id));
      const placed = lentAbilities(grim)[0]?.roleId;
      const ability = placed ?? pick(pool, rand);
      if (!ability) return nothing('No good character is out of play to give the Demon: choose one by hand.');
      const other = pick(pool.filter((id) => id !== ability), rand);
      const mark = (id: string): NightEffect[] => demons.map((d) => ({ k: 'token', seatId: d.id, roleId: 'boffin', text: roleName(grim, id), only: true }));
      const show = (id: string) => [panel({ card: 'selectedYou', roleIds: ['boffin'] }), panel({ roleIds: [id], text: 'The Demon has this character’s ability.' })];
      const off = impaired(holder, 'boffin', grim);
      const notes = [
        demons.length
          ? `${names(demons)} (the Demon) has ${the(grim, ability)}’s ability, even if drunk or poisoned; the Boffin and the Demon both learn which. A Boffin reminder on the Demon says so.`
          : `There’s no Demon yet: when there is one, it has ${the(grim, ability)}’s ability.`,
        `If ${the(grim, ability)} has a night step, wake the Demon for it by hand (the game doesn’t yet).`,
        ...(off ? [`The Boffin ${off}, so the Demon doesn’t really have the ability (show it anyway, so nobody can tell).`] : []),
      ];
      return {
        to: [holder.id, ...demons.filter((d) => !d.dead).map((d) => d.id)],
        panels: show(ability),
        effects: mark(ability),
        notes,
        unreliable: off ?? undefined,
        alt: other ? { panels: show(other), effects: mark(other), label: `Give the ${roleName(grim, other)} instead` } : undefined,
      };
    },
    // The borrowed ability works for the Demon as it would for its own character.
    protects: (grim, holder, target, how) => viaBoffin(grim, holder, (r, as) => r.protects?.(grim, as, target, how)),
    impairs: (grim, holder, target) => (target.id === holder.id ? null : viaBoffin(grim, holder, (r, as) => r.impairs?.(grim, as, target))),
    falsifies: (grim, holder, target) => viaBoffin(grim, holder, (r, as) => r.falsifies?.(grim, as, target)),
    blocks: (grim, holder, target, roleId) => viaBoffin(grim, holder, (r, as) => r.blocks?.(grim, as, target, roleId)),
    onDeath: (grim, holder, target, how) => viaBoffin(grim, holder, (r, as) => r.onDeath?.(grim, as, target, how)),
  },

  // ---- Demons
  ojo: {
    idle: onlyAt('other'),
    ask: () => askCharacter('Which character do you want to kill?'),
    outcome: (grim, holder, choices) => {
      const char = choices[holder.id]?.roleIds?.[0];
      if (!char) return nothing('The Ojo chose no character.');
      const have = grim.seats.filter((s) => s.roleId === char);
      if (!have.length) {
        const off = impaired(holder, 'ojo', grim);
        if (off) return { ...nothing(`Nobody is ${the(grim, char)}, but the Ojo ${off}, so nobody dies: leave it on Nobody (unless you rule otherwise).`), unreliable: off, pickVictim: true };
        return { ...nothing(`Nobody is ${the(grim, char)}: you choose who dies (or nobody).`, ...safeFrom(grim, { by: 'ojo', demon: true, night: true })), pickVictim: true };
      }
      const out = killOutcome(grim, holder, 'ojo', have.map((s) => s.id), true);
      return { ...out, notes: [`The Ojo chose ${the(grim, char)}: ${names(have)}.`, ...out.notes] };
    },
  },

  yaggababble: {
    // Nobody is asked: the phrase is said by day, and the Storyteller counts.
    outcome: (grim, holder, _c, rand) => {
      if (grim.first) return secret(holder, PHRASES, 'phrase', 'for each time the Yaggababble says it publicly, a player might die that night.', rand);
      const off = impaired(holder, 'yaggababble', grim);
      return mightDie(
        grim,
        'yaggababble',
        ['For each time the Yaggababble said its secret phrase publicly today, a player might die: count them, and choose who (the picker takes one; mark any others dead by hand).'],
        off ? { why: off, say: `The Yaggababble ${off}, so nobody dies of it tonight: leave it on Nobody (unless you rule otherwise).` } : undefined,
      );
    },
  },

  lilmonsta: {
    // Nobody is dealt Lil' Monsta: the Storyteller keeps it, and a Minion babysits it (and "is the Demon").
    wakesDead: true,
    idle: (grim) => (living(grim, 'minion').length ? null : 'No living Minion to babysit Lil’ Monsta.'),
    // The jinx: with the Magician alive, the Storyteller chooses the babysitter, so nobody is asked.
    askers: (grim) => (grim.seats.some((s) => s.roleId === 'magician' && !s.dead) ? [] : living(grim, 'minion').map((s) => s.id)),
    ask: () => ask1('Who babysits Lil’ Monsta tonight (and is the Demon)? Agree it with the other Minions.', { only: 'alive' }),
    outcome: (grim, _holder, choices, rand) => {
      const votes = Object.values(choices).map((c) => c.seatIds?.[0]).filter((id): id is string => Boolean(id));
      const tally = new Map<string, number>();
      for (const id of votes) tally.set(id, (tally.get(id) ?? 0) + 1);
      const best = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const now = babysitter(grim);
      const notes: string[] = [];
      let sitter = seatOf(grim, best);
      if (!votes.length) {
        // The Storyteller's choice (the Magician's jinx), or nobody answered: keep the babysitter, or any living Minion.
        sitter = now && !now.dead && now.team === 'minion' ? now : pick(living(grim, 'minion'), rand);
        notes.push(`You choose who babysits${grim.seats.some((s) => s.roleId === 'magician' && !s.dead) ? ' (the Magician is alive: the jinx)' : ''}: ${sitter?.name ?? 'nobody'} is a suggestion.`);
      } else if (tally.size > 1) notes.push(`The Minions didn’t agree (${[...tally.keys()].map((id) => seatOf(grim, id)?.name).join(', ')}): ${sitter?.name} had the most. Settle it with them if you need to.`);
      if (!sitter) return nothing('Nobody babysits Lil’ Monsta: choose who by hand.');
      if (sitter.team !== 'minion') notes.push(`${sitter.name} isn’t a Minion: the Minions babysit Lil’ Monsta themselves.`);
      if (sitter.dead) notes.push(`${sitter.name} is dead: a dead babysitter means Lil’ Monsta is dead.`);
      if (has(grim, 'scarletwoman')) notes.push('If Lil’ Monsta dies with 5 or more players alive, the Scarlet Woman babysits it for the rest of the game (the jinx).');
      if (grim.seats.some((s) => s.roleId === 'poppygrower' && !s.dead)) notes.push('The Poppy Grower is alive: the Minions wake one at a time until one takes the Lil’ Monsta token (the jinx).');
      const told: NightOutcome = {
        to: [sitter.id],
        panels: [panel({ card: 'youAre', roleIds: ['lilmonsta'], text: 'You are babysitting Lil’ Monsta: you are the Demon.' })],
        effects: [{ k: 'token', seatId: sitter.id, roleId: 'lilmonsta', text: 'Is The Demon', only: true }],
        notes: [`${sitter.name} babysits Lil’ Monsta${now && now.id === sitter.id ? ' again' : ''}, and is the Demon.`, ...notes],
      };
      if (grim.first) return told;
      // Each night*, a player might die: the babysitter's ability tonight, so it fails if they're drunk or poisoned.
      const off = impaired(sitter, sitter.roleId ?? '', grim);
      const kill = mightDie(grim, 'lilmonsta', [], off ? { why: `${sitter.name} (babysitting) ${off}`, say: `${sitter.name}, babysitting, ${off}, so nobody dies tonight: leave it on Nobody (unless you rule otherwise).` } : undefined);
      return { ...merge(told, kill), unreliable: undefined };
    },
  },

  kazali: {
    ask: (grim) => {
      if (!grim.first) return ask1('Who do you want to kill?');
      const m = minionCount(grim);
      return { kind: 'players', count: m, chars: m, teams: ['minion'], notSelf: true, prompt: `Choose ${m === 1 ? 'a player and a Minion: they become that Minion' : `${m} players and ${m} Minions: each player becomes the Minion picked in the same order`}.` };
    },
    outcome: (grim, holder, choices) => (grim.first ? kazaliMinions(grim, holder, choices[holder.id]) : killer('kazali')(grim, holder, choices)),
  },

  legion: {
    registersAs: ['minion'],
    // Many players are Legion, but it acts once a night: the first living one stands for them all.
    idle: (grim, holder) => {
      if (grim.first) return 'Not tonight.';
      if (holder.dead) return null;
      const first = holdersOf(grim, 'legion').find((s) => !s.dead);
      return first && first.id !== holder.id ? `Legion acts once for all its players (see ${first.name}).` : null;
    },
    outcome: (grim) => {
      const legion = holdersOf(grim, 'legion').filter((s) => !s.dead);
      const sober = legion.filter((s) => !impaired(s, 'legion', grim));
      const off = sober.length ? null : impaired(legion[0], 'legion', grim);
      const notes = [`A player might die to Legion (${names(legion)}).`, ...(has(grim, 'minstrel') ? ['If Legion died by execution today, Legion keeps its ability despite the Minstrel (the jinx).'] : [])];
      return mightDie(grim, 'legion', notes, off ? { why: off, say: `Every living Legion ${off}, so nobody dies: leave it on Nobody (unless you rule otherwise).` } : undefined);
    },
  },

  lordoftyphon: {
    informs: (grim, holder) => (grim.first ? neighbours(grim, holder.id).map((s) => s.id) : []),
    ask: (grim) => (grim.first ? null : ask1('Who do you want to kill?')),
    outcome: (grim, holder, choices) => {
      if (!grim.first) return killer('lordoftyphon')(grim, holder, choices);
      // Its neighbours are Minions (evil sits in a line, with the Lord of Typhon in the middle): they're told so.
      const next = neighbours(grim, holder.id);
      const minions = next.filter((s) => s.team === 'minion' && s.roleId !== 'marionette');
      const notes = [
        ...(minions.length ? [`Wake ${names(minions)} and tell them their Minion character and that they’re evil.`] : []),
        ...next.filter((s) => s.roleId === 'marionette').map((s) => `${s.name} is the Marionette, who thinks they’re good: they aren’t told.`),
        ...next.filter((s) => s.team !== 'minion').map((s) => `${s.name} (${the(grim, s.roleId)}) isn’t a Minion, but the Lord of Typhon’s neighbours must be: make them a Minion by hand (evil characters sit in a line, with the Lord of Typhon in the middle).`),
      ];
      return { to: [], panels: [], effects: [], tell: minions.map((s) => s.id), notes };
    },
  },

  lleech: {
    ask: (grim) => (grim.first ? ask1('Choose your host: they are poisoned, and you die only when they do.', { notSelf: true }) : ask1('Who do you want to kill?')),
    outcome: (grim, holder, choices) => {
      if (!grim.first) return killer('lleech')(grim, holder, choices);
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('The Lleech chose no host: choose one by hand.');
      const off = impaired(holder, 'lleech', grim);
      return {
        to: [],
        panels: [],
        effects: [{ k: 'token', seatId: t.id, roleId: 'lleech', text: 'Poisoned', only: true }],
        notes: [
          `${t.name} (${the(grim, t.roleId)}) is the Lleech’s host: poisoned, and the Lleech dies if and only if they are dead.`,
          ...(off ? [`The Lleech ${off}: the token marks the host, but they aren’t really poisoned while the Lleech is (take it off by hand if so).`] : []),
        ],
        unreliable: off ?? undefined,
      };
    },
    // The Lleech can't die while its host lives.
    protects: (grim, holder, target) => {
      if (target.id !== holder.id || holder.dead || impaired(holder, 'lleech', grim)) return null;
      const host = withToken(grim, 'lleech', 'Poisoned').find((s) => s.id !== holder.id);
      return host && !host.dead ? `is the Lleech, who can’t die while their host (${host.name}) lives` : null;
    },
    // ... and dies with it.
    onDeath: (grim, holder, target) => {
      if (target.id === holder.id || holder.dead || !hasToken(target, 'lleech', 'Poisoned')) return null;
      const off = impaired(holder, 'lleech', grim);
      if (off) return { notes: [`${target.name} was the Lleech’s host, but the Lleech ${off}, so it doesn’t die with them (your call once it’s sober).`] };
      return { effects: [{ k: 'kill', seatId: holder.id, by: 'lleech' }], notes: [`${target.name} was the Lleech’s host, so the Lleech (${holder.name}) dies too.`] };
    },
  },

  alhadikhia: {
    idle: onlyAt('other'),
    nightly: ['1', '2', '3'],
    ask: () => askN(3, 'You may choose 3 players (everyone learns who): each chooses to live or die, but if all 3 live, all 3 die.', { optional: true }),
    outcome: (grim, holder, choices) => {
      const three = chosenSeats(grim, choices[holder.id]);
      if (!three.length) return nothing('The Al-Hadikhia chose nobody.');
      const tokens: NightEffect[] = three.slice(0, 3).map((s, i) => ({ k: 'token', seatId: s.id, roleId: 'alhadikhia', text: String(i + 1), only: true }));
      const notes = [
        `At dawn, tell everyone who the Al-Hadikhia chose: ${names(three)}.`,
        `Wake ${three.map((s) => s.name).join(', then ')}, one at a time, by hand: each nods to live or shakes their head to die. Anyone who chooses to die dies; if all three choose to live, all three die. A dead player who chooses to live comes back to life.`,
        ...(three.length < 3 ? ['They chose fewer than 3 players.'] : []),
      ];
      const off = impaired(holder, 'alhadikhia', grim);
      if (off) return { to: [], panels: [], effects: tokens, notes: [...notes, `The Al-Hadikhia ${off}, so their choices do nothing: nobody dies or comes back, whatever they choose (wake them anyway, so nobody can tell).`], unreliable: off, pickVictim: true };
      return { to: [], panels: [], effects: tokens, notes: [...notes, ...safeFrom(grim, { by: 'alhadikhia', demon: true, night: true })], pickVictim: true };
    },
  },

  riot: {
    idle: (grim) => (grim.first ? 'Not tonight.' : grim.night > 3 ? 'Day 3, the riot, has been.' : null),
    ask: (grim) => (choosesNightly(grim) ? jinxAsk() : null),
    outcome: (grim, holder, choices, rand) => {
      const n = grim.night;
      let out: NightOutcome = { to: [], panels: [], effects: counter(grim, holder, 'riot', 'Day', n, 3), notes: [] };
      if (n === 3) {
        // On day 3 the Minions become Riot. This must happen, so a drunk or poisoned Riot doesn't stop it.
        const minions = minionsOf(grim);
        out = {
          ...out,
          effects: [...out.effects, ...minions.map((s): NightEffect => ({ k: 'become', seatId: s.id, roleId: 'riot' }))],
          tell: minions.filter((s) => !s.dead).map((s) => s.id),
          notes: [
            ...(minions.length ? [`The Minions (${names(minions)}) become Riot: wake them and show them they are Riot.`] : ['There are no Minions to become Riot.']),
            'Tomorrow is day 3: nominees die, but nominate an alive player immediately. This must happen.',
          ],
        };
      } else out.notes.push(`Tomorrow is day ${n}. On day 3, the Minions become Riot.`);
      return choosesNightly(grim) ? merge(out, jinxChoice(grim, holder, 'riot', choices[holder.id], rand)) : out;
    },
  },

  leviathan: {
    ask: (grim) => (choosesNightly(grim) ? jinxAsk() : null),
    outcome: (grim, holder, choices, rand) => {
      const n = grim.night;
      const notes: string[] = [];
      const effects = counter(grim, holder, 'leviathan', 'Day', n, 5);
      if (grim.first) notes.push('Announce at dawn that the Leviathan is in play.');
      else if (n > 5) notes.push('Day 5 is over: evil wins (unless the game has already ended).');
      else notes.push(`Tomorrow is day ${n}${n === 5 ? ', the last: after it, evil wins' : ''}. You may announce that the Leviathan is in play.`);
      if (n === 5 && grim.seats.some((s) => s.roleId === 'mayor' && !s.dead)) notes.push('If the Leviathan and the Mayor are alive on day 5 and nobody is executed, good wins (the jinx).');
      // A good player executed today: marked with the reminder, and a second means evil wins.
      const hanged = seatOf(grim, grim.executedToday ?? grim.executed);
      if (hanged && !grim.first && !hanged.evil && hanged.team !== null && !hasToken(hanged, 'leviathan', 'Good Player Executed')) {
        const before = withToken(grim, 'leviathan', 'Good Player Executed').length;
        effects.push({ k: 'token', seatId: hanged.id, roleId: 'leviathan', text: 'Good Player Executed' });
        const off = impaired(holder, 'leviathan', grim);
        notes.push(
          before >= 1
            ? off
              ? `${hanged.name} is the 2nd good player executed, but the Leviathan ${off}, so evil doesn’t win of it.`
              : `${hanged.name} is the 2nd good player executed: evil wins.`
            : `${hanged.name} was a good player executed (the 1st): a 2nd and evil wins.`,
          ...registerNotes(grim, [hanged], 'evil'),
        );
      }
      const out: NightOutcome = { to: [], panels: [], effects, notes };
      return choosesNightly(grim) ? merge(out, jinxChoice(grim, holder, 'leviathan', choices[holder.id], rand)) : out;
    },
  },
};

// ---------------------------------------------------------------- the Kazali's first night

/** The Minions there would usually be for this many players (the Kazali makes that many). */
function minionCount(grim: Grim): number {
  const n = players(grim).length;
  return n >= 13 ? 3 : n >= 10 ? 2 : 1;
}

/** The Kazali chooses which players become which Minions; each is told, except a Marionette (who thinks they're good). */
function kazaliMinions(grim: Grim, holder: NSeat, c: Choice | undefined): NightOutcome {
  const seats = chosenSeats(grim, c).filter((s) => s.id !== holder.id);
  const chars = c?.roleIds ?? [];
  if (!seats.length) return nothing('The Kazali chose nobody: choose the Minions by hand.');
  const effects: NightEffect[] = [];
  const tell: string[] = [];
  const notes: string[] = [];
  seats.forEach((s, i) => {
    const to = chars[i];
    if (!to) return void notes.push(`No Minion was picked for ${s.name}: choose by hand.`);
    const was = believedRole(s);
    effects.push({ k: 'become', seatId: s.id, roleId: to }, { k: 'align', seatId: s.id, evil: true });
    if (to === 'marionette') {
      // The jinx: the Marionette enters play after the Demon, next to it, still thinking they're good.
      effects.push({ k: 'shown', seatId: s.id, roleId: was });
      notes.push(`${s.name} becomes the Marionette and still thinks they’re ${the(grim, was)} (they aren’t told).`);
      if (!neighbours(grim, holder.id).some((x) => x.id === s.id)) notes.push(`${s.name} doesn’t sit next to the Kazali, but the Marionette must.`);
    } else {
      tell.push(s.id);
      notes.push(`${s.name} (${the(grim, s.roleId)}) becomes ${the(grim, to)}, evil.`);
    }
    if (s.team === 'outsider') notes.push(`That’s one Outsider fewer (${the(grim, s.roleId)} leaves play).`);
    if (s.roleId === 'bountyhunter') notes.push('The Kazali made the Bounty Hunter a Minion, so no evil Townsfolk is created (the jinx).');
    if (s.evil) notes.push(`${s.name} was already evil.`);
  });
  const m = minionCount(grim);
  if (seats.length !== m) notes.push(`There are usually ${m} Minion${m === 1 ? '' : 's'} with ${players(grim).length} players; they chose ${seats.length}.`);
  return { to: [], panels: [], effects, tell, notes };
}
