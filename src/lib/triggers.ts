import { getRole } from '../data';
import { isTraveller, seatAlignment, seatName, st } from '../state/host';
import type { GameState, Seat } from '../state/types';

/**
 * The Storyteller's rule triggers by day: things a character's ability makes happen there and then (the Virgin's
 * first nomination, the Witch's curse, the Fool's first death), worked out from the grimoire for the Storyteller to
 * confirm with one press, or wave off. Win conditions are in winCheck (state/host.ts).
 */
export interface Trigger {
  key: string;
  title: string;
  text: string;
  actions: { label: string; kind?: 'blood' | 'sapphire'; run: () => void }[];
}

/** Has the character and it works, as far as the tokens say (not drunk or poisoned, not just believing it). */
function sober(s: Seat | undefined, roleId: string): boolean {
  if (!s || s.roleId !== roleId) return false;
  if (s.reminders.some((r) => /sober/i.test(r.text))) return true;
  return !s.reminders.some((r) => /\b(poisoned|drunk)\b/i.test(r.text) && !['is the drunk', 'everyone is drunk'].includes(r.text.toLowerCase()));
}
const has = (s: Seat, roleId: string, text: string) => s.reminders.some((r) => r.roleId === roleId && r.text === text);
const team = (s: Seat | undefined) => (s && !isTraveller(s.roleId) ? getRole(s.roleId)?.team : undefined);

export function dayTriggers(g: GameState): Trigger[] {
  if (g.ended || !g.revealed) return [];
  const done = new Set(g.triggersDone ?? []);
  const out: Trigger[] = [];
  const seat = (id: string | null | undefined) => g.seats.find((s) => s.id === id);
  const name = (id: string | null | undefined) => seatName(g, id);
  const add = (t: Trigger) => {
    if (done.has(t.key)) return;
    // Every answer also marks it answered.
    out.push({ ...t, actions: t.actions.map((a) => ({ ...a, run: () => (a.run(), st.triggerDone(t.key)) })) });
  };
  const living = g.seats.filter((s) => s.roleId && !s.dead);

  // ---- nominations
  const nom = g.nomination;
  if (g.phase === 'day' && nom && nom.nominatorId) {
    const by = seat(nom.nominatorId);
    const of = seat(nom.nomineeId);
    const key = `${g.day}:${nom.nominatorId}>${nom.nomineeId}`;
    // The Virgin, the first time they're nominated.
    if (of?.roleId === 'virgin' && !has(of, 'virgin', 'No Ability') && by) {
      const used = () => st.addReminder(of.id, 'virgin', 'No Ability');
      const townsfolk = team(by) === 'townsfolk';
      const spy = by.roleId === 'spy';
      if (!sober(of, 'virgin')) {
        add({ key: `virgin:${key}`, title: 'The Virgin', text: `${name(of.id)} is the Virgin, but drunk or poisoned: nothing happens, and their ability is used up.`, actions: [{ label: 'Mark it used', run: used }] });
      } else if (townsfolk || spy) {
        add({
          key: `virgin:${key}`,
          title: 'The Virgin',
          text: `${name(by.id)} nominated the Virgin (${name(of.id)}) for the first time${spy ? ' and is the Spy, who might register as a Townsfolk' : ' and is a Townsfolk'}: ${name(by.id)} is executed immediately.`,
          actions: [
            { label: `Execute ${name(by.id)}`, kind: 'blood', run: () => (used(), st.closeNomination(), st.execute(by.id)) },
            ...(spy ? [{ label: 'Nothing happens', run: used }] : []),
          ],
        });
      } else {
        add({ key: `virgin:${key}`, title: 'The Virgin', text: `${name(by.id)} nominated the Virgin (${name(of.id)}) but isn’t a Townsfolk: nothing happens, and the Virgin’s ability is used up.`, actions: [{ label: 'Mark it used', run: used }] });
      }
    }
    // The Witch's curse: the cursed player nominates, and dies.
    const witch = g.seats.find((s) => s.roleId === 'witch' && !s.dead);
    if (by && has(by, 'witch', 'Cursed') && witch && !by.dead) {
      const works = sober(witch, 'witch') && living.length > 3;
      add({
        key: `witch:${key}`,
        title: 'The Witch',
        text: works
          ? `${name(by.id)} was cursed by the Witch and has nominated: they die.`
          : `${name(by.id)} was cursed and nominated, but the Witch ${living.length <= 3 ? 'has lost the ability with just 3 alive' : 'is drunk or poisoned'}: nothing happens.`,
        actions: works ? [{ label: `${name(by.id)} dies`, kind: 'blood', run: () => st.toggleDead(by.id) }] : [{ label: 'OK', run: () => {} }],
      });
    }
    // The Golem's one nomination: if the nominee isn't the Demon, they die.
    if (by?.roleId === 'golem' && !has(by, 'golem', 'May Not Nominate') && of) {
      const mark = () => st.addReminder(by.id, 'golem', 'May Not Nominate');
      const notDemon = team(of) !== 'demon' && sober(by, 'golem');
      add({
        key: `golem:${key}`,
        title: 'The Golem',
        text: notDemon
          ? `The Golem (${name(by.id)}) nominated ${name(of.id)}, who isn’t the Demon: ${name(of.id)} dies${of.roleId === 'recluse' ? ' (a Recluse might register as the Demon: your call)' : ''}.`
          : team(of) === 'demon'
            ? `The Golem nominated the Demon: nothing happens. The Golem may not nominate again.`
            : `The Golem is drunk or poisoned: nothing happens. The Golem may not nominate again.`,
        actions: notDemon ? [{ label: `${name(of.id)} dies`, kind: 'blood', run: () => (mark(), st.toggleDead(of.id)) }, { label: 'Nothing happens', run: mark }] : [{ label: 'OK', run: mark }],
      });
    }
  }

  // ---- executions that might not kill
  const ex = g.execution;
  const hanged = ex && seat(ex.seatId);
  if (g.phase === 'day' && ex && hanged && !ex.survives) {
    const key = `exec:${ex.id}`;
    const spare = () => st.survivesExecution(hanged.id);
    const why: string[] = [];
    if (sober(hanged, 'fool') && !has(hanged, 'fool', 'No Ability')) why.push('they are the Fool, and this is their first death');
    if (sober(hanged, 'sailor')) why.push('they are the Sailor, who can’t die (unless drunk)');
    if (has(hanged, 'devilsadvocate', 'Survives Execution') && g.seats.some((s) => sober(s, 'devilsadvocate') && !s.dead)) why.push('the Devil’s Advocate chose them last night');
    const tea = g.seats.find((s) => sober(s, 'tealady') && !s.dead);
    if (tea) {
      const i = g.seats.indexOf(tea);
      const n = g.seats.length;
      const near = (step: number) => {
        for (let d = 1; d < n; d++) {
          const s = g.seats[(((i + step * d) % n) + n) % n];
          if (!s.dead || s.id === hanged.id) return s;
        }
        return undefined;
      };
      const both = [near(-1), near(1)];
      if (both.some((s) => s?.id === hanged.id) && both.every((s) => s && seatAlignment(s) === 'good')) why.push('they neighbour the Tea Lady, and both her living neighbours are good');
    }
    if (why.length) {
      add({
        key,
        title: 'They might not die',
        text: `${name(hanged.id)} is being executed, but ${why.join('; ')}: they don’t die.`,
        actions: [
          { label: `${name(hanged.id)} survives`, kind: 'sapphire', run: () => (spare(), hanged.roleId === 'fool' && st.addReminder(hanged.id, 'fool', 'No Ability')) },
          { label: 'They die', run: () => {} },
        ],
      });
    } else if (seatAlignment(hanged) === 'good' && g.seats.some((s) => sober(s, 'pacifist') && !s.dead)) {
      add({ key, title: 'The Pacifist', text: `${name(hanged.id)} is good, and the Pacifist is in play: they might not die (your call).`, actions: [{ label: `${name(hanged.id)} survives`, kind: 'sapphire', run: spare }, { label: 'They die', run: () => {} }] });
    }
  }

  // ---- deaths that ask something of the player
  for (const s of g.seats) {
    if (!s.dead) continue;
    const died = [...g.deaths].reverse().find((d) => d.seatId === s.id);
    if (!died) continue;
    const key = `${s.id}:${died.at}`;
    if (s.roleId === 'klutz') {
      add({
        key: `klutz:${key}`,
        title: 'The Klutz',
        text: `${name(s.id)} was the Klutz: when they learn they died, they publicly choose 1 living player. If that player is evil, good loses${sober(s, 'klutz') ? '' : ' (they’re drunk or poisoned, so it may not count)'}.`,
        actions: [
          { label: 'They chose an evil player: evil wins', kind: 'blood', run: () => st.endGame('evil', 'The Klutz chose an evil player') },
          { label: 'They chose a good player', run: () => {} },
        ],
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the Savant's two statements

/** A true statement and a false one about the grimoire, for the Savant's daily visit (the Storyteller may reroll). */
export function savantStatements(g: GameState, savantId: string, rand: () => number = Math.random): [string, string] {
  const players = g.seats.filter((s) => s.roleId && !isTraveller(s.roleId) && s.id !== savantId);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length) % Math.max(1, xs.length)];
  const name = (s: Seat) => seatName(g, s.id);
  const role = (id: string | null | undefined) => getRole(id)?.name ?? 'nobody';
  const evil = (s: Seat) => seatAlignment(s) === 'evil';
  const count = (t: string) => g.seats.filter((s) => team(s) === t).length;
  const script = g.script.roles.filter((id) => ['townsfolk', 'outsider', 'minion', 'demon'].includes(getRole(id)?.team ?? ''));
  const i = g.seats.findIndex((s) => s.id === savantId);
  const demon = g.seats.find((s) => team(s) === 'demon');
  const steps = demon ? Math.min(Math.abs(g.seats.indexOf(demon) - i), g.seats.length - Math.abs(g.seats.indexOf(demon) - i)) : 0;
  // Each kind of statement, true or false.
  const kinds: ((truth: boolean) => string | null)[] = [
    (t) => {
      const s = pick(players);
      return s ? `${name(s)} is ${evil(s) === t ? 'evil' : 'good'}.` : null;
    },
    (t) => {
      const s = pick(players);
      if (!s) return null;
      const other = pick(script.filter((id) => id !== s.roleId));
      return `${name(s)} is the ${t ? role(s.roleId) : role(other)}.`;
    },
    (t) => {
      const real = count('outsider');
      const n = t ? real : pick([0, 1, 2, 3].filter((x) => x !== real));
      return `There ${n === 1 ? 'is 1 Outsider' : `are ${n} Outsiders`} in play.`;
    },
    (t) => {
      const two = [...players].sort(() => rand() - 0.5).slice(0, 2);
      if (two.length < 2) return null;
      const any = two.some(evil);
      return `Of ${name(two[0])} and ${name(two[1])}, ${any === t ? 'at least one is evil' : 'neither is evil'}.`;
    },
    (t) => {
      if (!demon) return null;
      const n = t ? steps : pick([1, 2, 3, 4].filter((x) => x !== steps));
      return `The Demon is ${n} seat${n === 1 ? '' : 's'} away from you.`;
    },
    (t) => {
      const real = g.seats.filter((s) => team(s) === 'minion' && !s.dead).length;
      const n = t ? real : pick([0, 1, 2, 3].filter((x) => x !== real));
      return `${n} Minion${n === 1 ? ' is' : 's are'} alive.`;
    },
  ];
  const make = (truth: boolean) => {
    for (let k = 0; k < 20; k++) {
      const s = pick(kinds)(truth);
      if (s) return s;
    }
    return truth ? 'You are the Savant.' : 'You are not the Savant.';
  };
  return [make(true), make(false)];
}
