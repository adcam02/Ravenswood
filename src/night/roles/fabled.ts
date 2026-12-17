import {
  hasToken,
  holdersOf,
  nothing,
  onlyAt,
  otherNumber,
  panel,
  pick,
  registerNotes,
  roleName,
  seatOf,
  teamOf,
  withToken,
  type Grim,
  type NightEffect,
  type NightRole,
  type NSeat,
} from '../kit.ts';

/**
 * Fabled and Loric: characters the Storyteller puts in play for the whole town. Nobody sits in them: the holder is
 * `fabledSeat(id)`, which can't be drunk or poisoned, so what they show is never "false info" to be swapped (their
 * outcomes have no `alt`, except where the Storyteller's own choice has a real alternative). Those that act at night
 * have a step; the rest have a rule only where they reach into the night through a hook (the Angel, the Hindu, the
 * Storm Catcher's protection, the Toymaker's sleeping Demon). Pure day or setup ones (the Djinn, Doomsayer, Ferryman,
 * Fiddler, Hell's Librarian, Sentinel, Deus ex Fiasco, Big Wig, Bootlegger, Gardener, God of Ug, Knaves, Pope,
 * Ventriloquist, Zenomancer) have none.
 */

/** Everyone who counts as a player for the game's end: not the Travellers. */
const playing = (grim: Grim) => grim.seats.filter((s) => s.team !== null && s.team !== 'traveller');

/** The Duchess's visitors today: marked VISITOR, or FALSE INFO for the one the Storyteller lies to. */
const visitorsOf = (grim: Grim): NSeat[] => grim.seats.filter((s) => hasToken(s, 'duchess', 'Visitor') || hasToken(s, 'duchess', 'False Info'));

const FINAL = 'Final Night: No Attack';
/** Living Demons still owing the Toymaker their night without an attack. */
const owingDemons = (grim: Grim) => grim.seats.filter((s) => s.team === 'demon' && !s.dead && hasToken(s, 'toymaker', FINAL));
/** A Demon's kill tonight could end the game: it would leave only 2 players alive. */
const finalNight = (grim: Grim) => playing(grim).filter((s) => !s.dead).length <= 3;

export const FABLED: Record<string, NightRole> = {
  // ---- Fabled
  angel: {
    idle: onlyAt('first'),
    outcome: () => nothing('Announce which players the Angel protects (the new players) and mark them PROTECTED: something bad might happen to whoever is most responsible for one of their deaths.'),
    // A protected player dying tonight: the Storyteller is reminded who is most responsible (what happens is theirs to decide).
    onDeath: (grim, _holder, target, how) => {
      if (!hasToken(target, 'angel', 'Protected')) return null;
      const who = holdersOf(grim, how.by).map((s) => s.name);
      return {
        notes: [
          `${target.name} is protected by the Angel: something bad might happen to whoever is most responsible for their death (the ${roleName(grim, how.by)}${who.length ? `, ${who.join(' & ')}` : ''}). Mark them SOMETHING BAD if so.`,
        ],
      };
    },
  },
  buddhist: {
    idle: onlyAt('first'),
    outcome: () => nothing('Announce which players the Buddhist affects: for the first 2 minutes of each day, veteran players may not talk.'),
  },
  duchess: {
    // Visitors are marked by day; they learn tonight, and the marks come off for the next day's visits.
    idle: (grim) => (grim.first ? 'Not tonight.' : visitorsOf(grim).length ? null : 'Nobody visited the Duchess today (nobody is marked VISITOR).'),
    outcome: (grim, _holder, _c, rand) => {
      const visitors = visitorsOf(grim);
      const evil = visitors.filter((s) => s.evil);
      const marked = visitors.find((s) => hasToken(s, 'duchess', 'False Info'));
      const liar = marked ?? pick(visitors, rand)!;
      const truth = evil.length;
      const lie = otherNumber(truth, visitors.length, rand);
      // Each visitor sees only their own number.
      const extra = Object.fromEntries(visitors.map((v) => [v.id, [panel({ signs: [`n${v === liar ? lie : truth}`] })]]));
      const effects: NightEffect[] = [
        { k: 'untoken', roleId: 'duchess', text: 'Visitor' },
        { k: 'untoken', roleId: 'duchess', text: 'False Info' },
      ];
      const notes = [
        `${truth} of the ${visitors.length} visitor${visitors.length === 1 ? '' : 's'} ${truth === 1 ? 'is' : 'are'} evil${evil.length ? ` (${evil.map((s) => s.name).join(' & ')})` : ''}: each is shown ${truth}, but ${liar.name} gets false info (${lie}).`,
        ...(marked ? [] : [`Nobody was marked FALSE INFO, so ${liar.name} was picked to get it. Work it out again for another.`]),
        ...registerNotes(grim, visitors, 'evil'),
        ...registerNotes(grim, visitors, 'good'),
      ];
      return { to: visitors.map((s) => s.id), panels: [panel({ card: 'selectedYou', roleIds: ['duchess'] })], extra, effects, notes };
    },
  },
  toymaker: {
    idle: (grim) => {
      if (grim.first) return null;
      if (!owingDemons(grim).length) return 'No living Demon is marked FINAL NIGHT: NO ATTACK.';
      return finalNight(grim) ? null : 'A Demon attack couldn’t end the game tonight.';
    },
    outcome: (grim) => {
      if (!grim.first) {
        return nothing(
          `${owingDemons(grim).map((s) => s.name).join(' & ')} is marked FINAL NIGHT: NO ATTACK and an attack could end the game (${playing(grim).filter((s) => !s.dead).length} players alive), so the Demon doesn’t wake tonight.`,
          'Take the reminder off once the Demon has chosen not to attack.',
        );
      }
      const demons = grim.seats.filter((s) => s.team === 'demon' && !s.dead);
      const n = playing(grim).length;
      return {
        to: [],
        panels: [],
        effects: demons.filter((d) => !hasToken(d, 'toymaker', FINAL)).map((d): NightEffect => ({ k: 'token', seatId: d.id, roleId: 'toymaker', text: FINAL })),
        notes: [
          'The Demon may choose not to attack, and must do so at least once: they’re marked FINAL NIGHT: NO ATTACK until they have (take it off then).',
          n < 7
            ? `Only ${n} players, but the Minions and the Demon still get their information (Minion info and Demon info): if those steps aren’t listed tonight, wake them by hand.`
            : 'The Minions and the Demon get their usual information.',
        ],
      };
    },
    // The Demon still owing its night without an attack doesn't wake when an attack could end the game.
    blocks: (grim, _holder, target, roleId) =>
      !grim.first && teamOf(grim, roleId) === 'demon' && target.roleId === roleId && hasToken(target, 'toymaker', FINAL) && finalNight(grim)
        ? `${target.name} is marked FINAL NIGHT: NO ATTACK and an attack could end the game (the Toymaker), so they don’t wake.`
        : null,
  },

  // ---- Loric
  stormcatcher: {
    idle: onlyAt('first'),
    outcome: (grim, _holder, _c, rand) => {
      // The Storyteller names the character: a STORMCAUGHT reminder already down is followed, or one is suggested.
      const marked = grim.seats.find((s) => hasToken(s, 'stormcatcher', 'Stormcaught'));
      const t = marked ?? pick(grim.seats.filter((s) => !s.evil && (s.team === 'townsfolk' || s.team === 'outsider')), rand);
      const evil = grim.seats.filter((s) => s.evil).map((s) => s.id);
      const taken = new Set(grim.seats.flatMap((s) => [s.roleId, s.shownRoleId]));
      const absent = pick(grim.script.filter((r) => (r.team === 'townsfolk' || r.team === 'outsider') && !taken.has(r.id)), rand);
      const unmark: NightEffect[] = marked ? [{ k: 'untoken', roleId: 'stormcatcher', text: 'Stormcaught' }] : [];
      const notInPlay = absent ? { panels: [panel({ card: 'notInPlay', roleIds: [absent.id] })], effects: unmark, label: `Name the ${absent.name} (not in play)` } : undefined;
      if (!t?.roleId) {
        return {
          to: evil,
          panels: notInPlay?.panels ?? [],
          effects: unmark,
          notes: ['No good character is in play to name: announce one that isn’t, and show the evil players THESE CHARACTERS ARE NOT IN PLAY and that character.'],
        };
      }
      return {
        to: evil,
        panels: [panel({ card: 'thisPlayerIs', roleIds: [t.roleId], seatIds: [t.id] })],
        effects: marked ? [] : [{ k: 'token', seatId: t.id, roleId: 'stormcatcher', text: 'Stormcaught', only: true }],
        notes: [
          `Announce the stormcaught character: the ${roleName(grim, t.roleId)}.${marked ? '' : ' (The Storyteller names any good character: work it out again for another.)'}`,
          `${t.name} can only die by execution, and the evil players learn it’s them.`,
          'If you name a character that isn’t in play, use Edit first: show the evil players THESE CHARACTERS ARE NOT IN PLAY and that character, and take the STORMCAUGHT reminder off.',
        ],
        alt: notInPlay,
      };
    },
    // Anything but an execution: every night death, and any day kill by a character's ability.
    protects: (grim, _holder, target, how) =>
      hasToken(target, 'stormcatcher', 'Stormcaught') && (how.night || teamOf(grim, how.by) !== null) ? 'is stormcaught and can only die by execution (the Storm Catcher)' : null,
  },
  tor: {
    // Waits for the night's deaths (it comes after them in the night order).
    late: true,
    idle: (grim) => (grim.first || grim.diedTonight.length ? null : 'Nobody died tonight.'),
    outcome: (grim) => {
      if (grim.first) return nothing('With the Tor, players don’t know their character or alignment: skip Minion info and Demon info (Pass them if they’re listed).');
      const dead = grim.diedTonight.map((id) => seatOf(grim, id)).filter((s): s is NSeat => Boolean(s));
      // Their real character (a Drunk learns they're the Drunk) and a thumb for their alignment.
      const card = (s: NSeat) => panel({ roleIds: s.roleId ? [s.roleId] : [], signs: [s.evil ? 'evil' : 'good'] });
      const notes = dead.map((s) => `${s.name} died tonight: they learn they’re the ${roleName(grim, s.roleId)}, ${s.evil ? 'evil' : 'good'}.`);
      if (dead.length === 1) return { to: [dead[0].id], panels: [panel({ ...card(dead[0]), card: 'youAre' })], effects: [], notes };
      return { to: dead.map((s) => s.id), panels: [panel({ card: 'youAre' })], extra: Object.fromEntries(dead.map((s) => [s.id, [card(s)]])), effects: [], notes };
    },
  },
  hindu: {
    // The first 4 to die come back at once as Travellers: the Storyteller chooses which Traveller, and counts anyone
    // already reincarnated (they're alive again, so the grimoire can't).
    onDeath: (grim, _holder, target) => {
      const before = grim.seats.filter((s) => s.dead).length;
      if (before >= 4) return null;
      return {
        notes: [
          `The Hindu: ${target.name} may be one of the first 4 players to die (${before} ${before === 1 ? 'is' : 'are'} dead now; add anyone already reincarnated). If so, they’re reincarnated at once as a Traveller of the same alignment (${target.evil ? 'evil' : 'good'}): bring them back and give them a Traveller by hand.`,
        ],
      };
    },
  },
};

// ---------------------------------------------------------------- for hooks the night doesn't have yet (see below)

/**
 * The Fibbin: why a good player's information tonight might be wrong (once per game, until its NO ABILITY reminder
 * is down), or null. Not called yet: nightOutcome would flag information to a good holder with this (offering the
 * false answer, with the Fibbin's NO ABILITY going down if it's chosen). No existing hook fits: `impairs` would also
 * stop their actions, and `falsifies` makes the false answer the default.
 */
export function fibbinMight(grim: Grim, holder: NSeat): string | null {
  if (!grim.fabled?.includes('fibbin') || holder.evil) return null;
  return withToken(grim, 'fibbin', 'No Ability').length ? null : 'might get incorrect information (the Fibbin, once per game)';
}

/**
 * The Spirit of Ivory: why a player can't turn evil now (there's already 1 extra evil player, marked NO MORE EVIL),
 * or null. Not called yet: rules that turn a good player evil (the Fang Gu's jump, the Cult Leader, the Goon, the
 * Bounty Hunter's Townsfolk, the Mezepheles) would check it before an `align` (or an evil `become`).
 */
export function noMoreEvil(grim: Grim): string | null {
  if (!grim.fabled?.includes('spiritofivory')) return null;
  return withToken(grim, 'spiritofivory', 'No More Evil').length ? 'There can’t be more than 1 extra evil player (the Spirit of Ivory).' : null;
}
