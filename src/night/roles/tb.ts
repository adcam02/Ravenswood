import {
  aliveNeighbours,
  ask1,
  characterInfo,
  evilPairs,
  hasToken,
  impaired,
  killer,
  marker,
  numberInfo,
  oneOfTwo,
  onlyAt,
  registerNotes,
  roleName,
  seatOf,
  yesNoInfo,
  type Grim,
  type NightRole,
  type NSeat,
} from '../kit.ts';

/** The Demon who died today (or tonight), if one did: what the Scarlet Woman waits for. */
const deadDemon = (grim: Grim): NSeat | undefined => grim.seats.find((s) => s.team === 'demon' && s.dead && (grim.diedToday.includes(s.id) || grim.diedTonight.includes(s.id)));

/** Trouble Brewing. */
export const TB: Record<string, NightRole> = {
  // ---- Townsfolk
  washerwoman: { idle: onlyAt('first'), outcome: oneOfTwo('townsfolk', ['Townsfolk', 'Wrong']) },
  librarian: { idle: onlyAt('first'), outcome: oneOfTwo('outsider', ['Outsider', 'Wrong']) },
  investigator: { idle: onlyAt('first'), outcome: oneOfTwo('minion', ['Minion', 'Wrong']) },
  chef: {
    idle: onlyAt('first'),
    outcome: (grim, holder, _c, rand) => {
      const n = evilPairs(grim);
      return numberInfo(holder, n, 2, rand, [`${n} pair${n === 1 ? '' : 's'} of evil players sit together.`, ...registerNotes(grim, grim.seats, 'evil'), ...registerNotes(grim, grim.seats, 'good')], grim, 'chef');
    },
  },
  empath: {
    outcome: (grim, holder, _c, rand) => {
      const next = aliveNeighbours(grim, holder.id);
      const n = next.filter((s) => s.evil).length;
      return numberInfo(
        holder,
        n,
        Math.min(2, next.length),
        rand,
        [`Living neighbours: ${next.map((s) => `${s.name}${s.evil ? ' (evil)' : ''}`).join(' & ') || 'nobody'}.`, ...registerNotes(grim, next, 'evil'), ...registerNotes(grim, next, 'good')],
        grim,
        'empath',
      );
    },
  },
  fortuneteller: {
    ask: () => ({ kind: 'players', count: 2, prompt: 'Which 2 players do you want to check?' }),
    outcome: (grim, holder, choices) => {
      const picked = (choices[holder.id]?.seatIds ?? []).map((id) => seatOf(grim, id)).filter((s): s is NSeat => Boolean(s));
      const demon = picked.filter((s) => s.team === 'demon');
      const herring = picked.filter((s) => hasToken(s, 'fortuneteller', 'Red Herring'));
      const yes = demon.length > 0 || herring.length > 0;
      const why = demon.length ? `${demon[0].name} is the Demon.` : herring.length ? `${herring[0].name} is the red herring.` : 'Neither is the Demon or the red herring.';
      return yesNoInfo(holder, yes, [why, ...registerNotes(grim, picked, 'demon')], grim, 'fortuneteller');
    },
  },
  undertaker: {
    idle: (grim, holder) => (grim.first ? 'Not tonight.' : holder.dead ? `${holder.name} is dead.` : !grim.executed ? 'Nobody died by execution today.' : null),
    outcome: (grim, holder, _c, rand) => {
      const hanged = seatOf(grim, grim.executed ?? undefined);
      const out = characterInfo(
        grim,
        holder,
        hanged?.roleId,
        rand,
        [...(hanged ? [`${hanged.name} was the ${roleName(grim, hanged.roleId)}.`] : []), ...registerNotes(grim, hanged ? [hanged] : [], 'demon')],
        'undertaker',
      );
      return { ...out, effects: hanged ? [{ k: 'token', seatId: hanged.id, roleId: 'undertaker', text: 'Died Today', only: true }] : [] };
    },
    nightly: ['Died Today'],
  },
  monk: {
    ask: () => ask1('Who do you want to protect?', { notSelf: true }),
    nightly: ['Safe'],
    outcome: marker('monk', 'Safe', { noEffectIfImpaired: true }),
    protects: (grim, holder, target, how) =>
      how.demon && how.night && !holder.dead && !impaired(holder, 'monk', grim) && hasToken(target, 'monk', 'Safe') ? 'is safe tonight (the Monk)' : null,
  },
  ravenkeeper: {
    late: true,
    wakesDead: true,
    idle: (grim, holder) => (grim.first ? 'Not tonight.' : grim.diedTonight.includes(holder.id) ? null : 'Wakes only if they die tonight.'),
    ask: () => ask1('Whose character do you want to learn?'),
    outcome: (grim, holder, choices, rand) => {
      const t = seatOf(grim, choices[holder.id]?.seatIds?.[0]);
      return characterInfo(
        grim,
        holder,
        t?.roleId,
        rand,
        [...(t ? [`${t.name} is the ${roleName(grim, t.roleId)}.`] : []), ...registerNotes(grim, t ? [t] : [], 'demon'), ...registerNotes(grim, t ? [t] : [], 'townsfolk')],
        'ravenkeeper',
      );
    },
  },
  soldier: {
    protects: (grim, holder, target, how) => (how.demon && target.id === holder.id && !impaired(holder, 'soldier', grim) ? 'is the Soldier, safe from the Demon' : null),
  },

  // ---- Outsiders
  butler: {
    ask: () => ask1('Who is your master?', { notSelf: true }),
    outcome: marker('butler', 'Master'),
  },
  recluse: { registersAs: ['evil', 'minion', 'demon'] },

  // ---- Minions
  poisoner: {
    ask: () => ask1('Who do you want to poison?'),
    nightly: ['Poisoned'],
    outcome: marker('poisoner', 'Poisoned'),
  },
  scarletwoman: {
    // Becoming the Demon happens the moment the Demon dies (with 5 or more alive); tonight they're woken and told.
    idle: (grim, holder) => {
      if (grim.first) return 'Not tonight.';
      if (holder.dead) return `${holder.name} is dead.`;
      return deadDemon(grim) ? null : 'The Demon didn’t die today.';
    },
    outcome: (grim, holder) => {
      const demon = deadDemon(grim)!;
      const alive = grim.seats.filter((s) => !s.dead && s.team !== null).length + 1;
      const off = impaired(holder, 'scarletwoman', grim);
      const notes = [
        `${demon.name} (the ${roleName(grim, demon.roleId)}) died with ${alive} player${alive === 1 ? '' : 's'} alive.`,
        alive < 5 ? 'Fewer than 5 were alive, so the Scarlet Woman doesn’t become the Demon (you may leave this).' : `${holder.name} becomes the ${roleName(grim, demon.roleId)}.`,
      ];
      if (off) notes.push(`The Scarlet Woman ${off}, so nothing happens.`);
      if (alive < 5 || off) return { to: [], panels: [], effects: [], notes, unreliable: off ?? undefined, alt: { panels: [], effects: [{ k: 'become', seatId: holder.id, roleId: demon.roleId! }], label: 'Make them the Demon anyway' } };
      return { to: [], panels: [], effects: [{ k: 'become', seatId: holder.id, roleId: demon.roleId! }], tell: [holder.id], notes };
    },
  },
  spy: {
    registersAs: ['good', 'townsfolk', 'outsider'],
    // Seeing the grimoire is the Spy's ability, so the Spy (and only the Spy) is shown it.
    outcome: (grim, holder) => ({ to: [holder.id], panels: [], grimoire: true, effects: [], notes: [], unreliable: impaired(holder, 'spy', grim) ?? undefined }),
  },

  // ---- Demon
  imp: {
    idle: onlyAt('other'),
    ask: () => ask1('Who do you want to kill?'),
    outcome: killer('imp'),
  },
};
