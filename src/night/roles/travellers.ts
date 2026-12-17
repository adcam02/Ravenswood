import {
  ask1,
  askYesNo,
  hasToken,
  impaired,
  nothing,
  onlyAt,
  otherCharacter,
  panel,
  pick,
  protectedFrom,
  registerNotes,
  roleName,
  seatOf,
  withToken,
  type Choice,
  type Grim,
  type NightEffect,
  type NightOutcome,
  type NightRole,
  type NSeat,
} from '../kit.ts';

/**
 * Travellers, from every edition and the Carousel. Only those with a night step (or whose ability reaches into the
 * night) have a rule: the Butcher, Gunslinger, Matron, Gangster, Judge, Beggar, Deviant, Scapegoat, Gnome, Bishop and
 * Voudon act by day.
 */

/** A Traveller's seat: no team in the night's rules, or the 'traveller' team as the game's grimoire gives it. */
const isTraveller = (s: NSeat) => s.team === null || s.team === 'traveller';

/** A character of this team for someone to become: one nobody has or thinks they have, if there is one. */
function freshCharacter(grim: Grim, team: string, rand: () => number, not: (string | null)[] = []) {
  const taken = new Set(grim.seats.flatMap((s) => [s.roleId, s.shownRoleId]));
  const options = grim.script.filter((r) => r.team === team && !not.includes(r.id));
  const fresh = options.filter((r) => !taken.has(r.id));
  return pick(fresh.length ? fresh : options, rand);
}

/** What a player might register as to someone learning their character (the Spy as good, the Recluse as evil). */
const mightRegister = (grim: Grim, s: NSeat) => [...new Set((['townsfolk', 'outsider', 'minion', 'demon'] as const).flatMap((w) => registerNotes(grim, [s], w)))];

/**
 * A token on another player's vote tomorrow (the Thief's, the Bureaucrat's). A drunk or poisoned holder's choice
 * does nothing, so no token goes down unless the Storyteller says otherwise.
 */
const voteToken =
  (roleId: string, text: string, says: (name: string) => string) =>
  (grim: Grim, holder: NSeat, choices: Record<string, Choice>): NightOutcome => {
    const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
    if (!t) return nothing('They chose nobody.');
    const effects: NightEffect[] = [{ k: 'token', seatId: t.id, roleId, text, only: true }];
    const off = impaired(holder, roleId, grim);
    if (off) return { to: [], panels: [], effects: [], notes: [`The ${roleName(grim, roleId)} ${off}, so nothing happens to ${t.name}’s vote.`], unreliable: off, alt: { panels: [], effects, label: 'Place it anyway' } };
    return { to: [], panels: [], effects, notes: [says(t.name)] };
  };

const SOBER = 'Sober & Healthy';
const TWICE = 'Acts Twice';

export const TRAVELLERS: Record<string, NightRole> = {
  thief: {
    nightly: ['Negative Vote'],
    ask: () => ask1('Whose vote counts against them tomorrow?', { notSelf: true }),
    outcome: voteToken('thief', 'Negative Vote', (n) => `${n}’s vote counts negatively tomorrow.`),
  },
  bureaucrat: {
    nightly: ['3 Votes'],
    ask: () => ask1('Whose vote counts three times tomorrow?', { notSelf: true }),
    outcome: voteToken('bureaucrat', '3 Votes', (n) => `${n}’s vote counts as 3 votes tomorrow.`),
  },

  barista: {
    // The Storyteller uses the Barista's ability: they choose the player and which of the two, and wake that player.
    // The Barista isn't asked anything.
    askers: () => [],
    nightly: [SOBER, TWICE],
    outcome: (grim, holder, _c, rand) => {
      const t = pick(
        grim.seats.filter((s) => !s.dead && s.id !== holder.id && !isTraveller(s)),
        rand,
      );
      if (!t) return nothing('Nobody else is alive for the Barista to choose.');
      const which = rand() < 0.5 ? SOBER : TWICE;
      const other = which === SOBER ? TWICE : SOBER;
      const shown = (w: string) => [panel({ card: 'selectedYou', roleIds: ['barista'], signs: [w === SOBER ? 'n1' : 'n2'] })];
      const token = (w: string): NightEffect[] => [{ k: 'token', seatId: t.id, roleId: 'barista', text: w, only: true }];
      const what = (w: string) => (w === SOBER ? 'is sober and healthy and gets true information until dusk (1 finger)' : 'has their ability work twice until dusk (2 fingers)');
      const notes = [`The Storyteller chooses the player and which. Suggested: ${t.name} (the ${roleName(grim, t.roleId)}) ${what(which)}. Work it out again for another.`];
      if (which === TWICE) notes.push(`If ${t.name}’s ability acts before dusk, let it work a second time (by hand: the night runs each step once).`);
      const off = impaired(holder, 'barista', grim);
      if (off) {
        return {
          to: [t.id],
          panels: shown(which),
          effects: [],
          notes: [...notes, `The Barista ${off}: ${t.name} is still woken and told, but nothing happens to them.`],
          unreliable: off,
          alt: { panels: shown(which), effects: token(which), label: 'Do it anyway' },
        };
      }
      return { to: [t.id], panels: shown(which), effects: token(which), notes, alt: { panels: shown(other), effects: token(other), label: other === SOBER ? 'Sober & healthy instead' : 'Acts twice instead' } };
    },
  },

  harlot: {
    idle: onlyAt('other'),
    // Once the Harlot has chosen, the chosen player answers too: this asks them as soon as the night can put a second
    // question within one step (it passes the answers so far). Until then the Storyteller asks them by hand.
    askers: (_grim, holder, choices?: Record<string, Choice>) => {
      const t = choices?.[holder.id]?.seatIds?.[0];
      return t && t !== holder.id ? [holder.id, t] : [holder.id];
    },
    ask: (_grim, asker, holder) =>
      asker.id === holder.id ? ask1('Which living player do you want to visit?', { only: 'alive' }) : askYesNo('The Harlot chose you. Will you let them learn your character? You both might die.'),
    outcome: (grim, holder, choices, rand) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('The Harlot chose nobody.');
      if (t.dead) return nothing(`${t.name} is dead: the Harlot chooses a living player, so nothing happens.`);
      const agreed = t.id === holder.id ? true : choices[t.id]?.answer;
      if (agreed === false) return nothing(`${t.name} said no: the Harlot learns nothing, and nobody dies.`);
      const off = impaired(holder, 'harlot', grim);
      const notes: string[] = [];
      if (agreed === undefined) notes.push(`Ask ${t.name} first: wake them by hand with THIS CHARACTER SELECTED YOU and the Harlot. Show the Harlot this only if they agree; if not, Pass (nobody dies).`);
      notes.push(`${t.name} is the ${roleName(grim, t.roleId)}.`, ...mightRegister(grim, t));
      if (off) notes.push(`The Harlot ${off}: nobody dies of it, and the character shown may be wrong.`);
      else {
        notes.push('They both might die: your choice (choose who dies below, and mark the other by hand).');
        for (const s of t.id === holder.id ? [holder] : [holder, t]) {
          const safe = protectedFrom(grim, s, { by: 'harlot', demon: false, night: true });
          if (safe) notes.push(`${s.name} ${safe}, so can’t die of it.`);
        }
      }
      const wrong = otherCharacter(grim, [t.roleId], rand);
      return {
        to: [holder.id],
        panels: [panel({ card: 'thisPlayerIs', seatIds: [t.id], roleIds: t.roleId ? [t.roleId] : [] })],
        effects: [],
        notes,
        unreliable: off ?? undefined,
        alt: wrong ? { panels: [panel({ card: 'thisPlayerIs', seatIds: [t.id], roleIds: [wrong.id] })], effects: [], label: `Show the ${wrong.name}` } : undefined,
        pickVictim: off ? undefined : true,
      };
    },
  },

  cacklejack: {
    // The Cacklejack's choice is made by day (marked NOT ME); tonight a different player changes character, as the
    // Storyteller chooses. NOT ME comes off here, not at dusk: it's placed by day for tonight.
    idle: (grim) => (grim.first ? 'Not tonight.' : withToken(grim, 'cacklejack', 'Not Me').length ? null : 'The Cacklejack chose nobody today (nobody is marked NOT ME).'),
    askers: () => [],
    outcome: (grim, holder, _c, rand) => {
      const clear: NightEffect = { k: 'untoken', roleId: 'cacklejack', text: 'Not Me' };
      const chosen = withToken(grim, 'cacklejack', 'Not Me');
      // (Someone whose team has another character on the script: the only Demon on it can't change Demon.)
      const t = pick(
        grim.seats.filter((s) => !s.dead && s.id !== holder.id && !isTraveller(s) && !chosen.includes(s) && grim.script.some((r) => r.team === s.team && r.id !== s.roleId)),
        rand,
      );
      const into = t && freshCharacter(grim, t.team!, rand, [t.roleId]);
      if (!t || !into) return { ...nothing('There’s no other player to change (or no character for them): nothing happens.'), effects: [clear] };
      const change: NightEffect[] = [{ k: 'become', seatId: t.id, roleId: into.id }];
      const notes = [
        `The Cacklejack chose ${chosen.map((s) => s.name).join(' & ')} today, so a different player changes character: the Storyteller chooses who, and into what. Suggested: ${t.name} (the ${roleName(grim, t.roleId)}) becomes the ${into.name}, keeping their alignment. Work it out again for another.`,
      ];
      const off = impaired(holder, 'cacklejack', grim);
      if (off) {
        return {
          to: [],
          panels: [],
          effects: [clear],
          notes: [...notes, `The Cacklejack ${off}, so nobody changes. (If you change them anyway, tell them their new character by hand.)`],
          unreliable: off,
          alt: { panels: [], effects: [...change, clear], label: 'Change them anyway' },
        };
      }
      return { to: [], panels: [], effects: [...change, clear], tell: [t.id], notes };
    },
  },

  bonecollector: {
    idle: (grim, holder) =>
      grim.first ? 'Not tonight.' : hasToken(holder, 'bonecollector', 'No Ability') ? 'They have used their ability.' : grim.seats.some((s) => s.dead) ? null : 'Nobody is dead to choose.',
    ask: () => ask1('Do you want a dead player to regain their ability until dusk? If so, choose them.', { only: 'dead', optional: true }),
    nightly: ['Has Ability'],
    outcome: (grim, holder, choices) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      if (!t) return nothing('The Bone Collector chose not to use their ability tonight.');
      if (!t.dead) return nothing(`${t.name} is alive: the Bone Collector chooses a dead player, so nothing happens.`);
      // Once per game: used up even if it does nothing (drunk or poisoned).
      const used: NightEffect = { k: 'token', seatId: holder.id, roleId: 'bonecollector', text: 'No Ability' };
      const back: NightEffect = { k: 'token', seatId: t.id, roleId: 'bonecollector', text: 'Has Ability' };
      const off = impaired(holder, 'bonecollector', grim);
      if (off) {
        return {
          to: [],
          panels: [],
          effects: [used],
          notes: [`The Bone Collector ${off}: their ability is used up, but ${t.name} doesn’t regain theirs.`],
          unreliable: off,
          alt: { panels: [], effects: [used, back], label: 'Give it back anyway' },
        };
      }
      return {
        to: [],
        panels: [],
        effects: [used, back],
        notes: [`${t.name} (the ${roleName(grim, t.roleId)}) has their ability again until dusk.`, `If it acts at night, wake ${t.name} for it when its turn comes tonight (by hand, if the night passes over them as dead).`],
      };
    },
  },

  apprentice: {
    // The Storyteller chooses the ability (the Apprentice isn't asked): a Townsfolk if they're good, a Minion if evil.
    idle: (grim, holder) => (!grim.first ? 'Not tonight.' : hasToken(holder, 'apprentice', 'Is The Apprentice') ? 'They have their ability already.' : null),
    askers: () => [],
    outcome: (grim, holder, _c, rand) => {
      const team = holder.evil ? 'minion' : 'townsfolk';
      const kind = holder.evil ? 'Minion' : 'Townsfolk';
      const gain = freshCharacter(grim, team, rand);
      if (!gain) return nothing(`No ${kind} on the script to give the Apprentice: choose one by hand.`);
      const mark: NightEffect = { k: 'token', seatId: holder.id, roleId: 'apprentice', text: 'Is The Apprentice' };
      const notes = [
        `${holder.name} is ${holder.evil ? 'evil' : 'good'}, so the Apprentice gains a ${kind} ability: the Storyteller chooses which. Suggested: the ${gain.name}. Work it out again for another.`,
        `They’re still a Traveller (marked IS THE APPRENTICE), with the ${gain.name}’s token in their seat.`,
      ];
      const off = impaired(holder, 'apprentice', grim);
      if (off) {
        // They're told it all the same, but only think they have it (like the Drunk).
        return {
          to: [],
          panels: [],
          effects: [mark, { k: 'shown', seatId: holder.id, roleId: gain.id }],
          tell: [holder.id],
          notes: [...notes, `The Apprentice ${off}: they’re shown the ${gain.name} but don’t gain its ability.`],
          unreliable: off,
          alt: { panels: [], effects: [mark, { k: 'become', seatId: holder.id, roleId: gain.id }], label: 'Gain it anyway' },
        };
      }
      return { to: [], panels: [], effects: [mark, { k: 'become', seatId: holder.id, roleId: gain.id }], tell: [holder.id], notes };
    },
  },
};
