// Checks the automated night's Sects & Violets characters (src/night/roles/snv.ts): their questions, when they sleep,
// the information and false answers, tokens, deaths and character changes, drunk or poisoned, and what each does to
// everyone else (the No Dashii's poison, the Vortox's lies, the Vigormortis's Minions, the Sweetheart's death).
// Run with: node --experimental-strip-types tools/test-night-snv.ts
import { readFileSync } from 'node:fs';
import {
  deathFollowOn,
  falsified,
  idleWhy,
  impaired,
  killOutcome,
  NIGHT_ROLES,
  NIGHTLY_TOKENS,
  nightOutcome,
  type Choice,
  type Grim,
  type NightEffect,
  type NSeat,
} from '../src/night/rules.ts';

let fails = 0;
let passes = 0;
const check = (ok: boolean, what: string) => {
  if (ok) passes++;
  else {
    fails++;
    console.log(`FAIL ${what}`);
  }
};
const eq = (a: unknown, b: unknown, what: string) => check(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

type Team = 'townsfolk' | 'outsider' | 'minion' | 'demon';
const ROLES = JSON.parse(readFileSync(new URL('../src/data/roles.json', import.meta.url), 'utf8')) as { id: string; name: string; team: string; edition?: string }[];
const TEAM = Object.fromEntries(ROLES.map((r) => [r.id, r.team]));
const CORE = ['townsfolk', 'outsider', 'minion', 'demon'];
const scriptOf = (keep: (r: (typeof ROLES)[number]) => boolean) => ROLES.filter((r) => CORE.includes(r.team) && keep(r)).map((r) => ({ id: r.id, team: r.team as Team, name: r.name }));
// Sects & Violets, with Trouble Brewing for the Recluse, the Spy and the Drunk.
const script = scriptOf((r) => r.edition === 'snv' || r.edition === 'tb');
const isGood = (id: string | undefined) => ['townsfolk', 'outsider'].includes(TEAM[id ?? '']);
const isEvil = (id: string | undefined) => ['minion', 'demon'].includes(TEAM[id ?? '']);

/** A circle from "name:role" ("name:role>shown", "+" dead, "!" poisoned, "~" the other alignment), clockwise. */
function grim(spec: string[], o: Partial<Grim> = {}): Grim {
  const seats = spec.map((x) => {
    const [name, rest] = x.split(':');
    const [roleId, shown] = rest.replace(/[+!~]/g, '').split('>');
    const t = TEAM[roleId];
    const team = CORE.includes(t) ? (t as Team) : null;
    const evil = (team === 'minion' || team === 'demon') !== rest.includes('~');
    return {
      id: name,
      name,
      roleId,
      shownRoleId: shown ?? null,
      team,
      evil,
      dead: rest.includes('+'),
      reminders: rest.includes('!') ? [{ roleId: 'poisoner', text: 'Poisoned' }] : [],
    } satisfies NSeat;
  });
  return { seats, night: 1, first: true, script, executed: null, diedToday: [], diedTonight: [], ...o };
}
const later = (o: Partial<Grim> = {}): Partial<Grim> => ({ first: false, night: 2, executedToday: 'nobody', ...o });
/** A random source that always gives the same sequence. */
const seeded = (n = 1) => () => {
  n = (n * 16807) % 2147483647;
  return n / 2147483647;
};
const seat = (g: Grim, id: string) => g.seats.find((s) => s.id === id)!;
const token = (g: Grim, id: string, roleId: string, text: string) => seat(g, id).reminders.push({ roleId, text });
const out = (g: Grim, role: string, holder: string, choices: Record<string, Choice> = {}, n = 1) => NIGHT_ROLES[role].outcome!(g, seat(g, holder), choices, seeded(n));
const full = (g: Grim, role: string, holder: string, choices: Record<string, Choice> = {}) => nightOutcome(role, g, seat(g, holder), choices, seeded());
const idle = (g: Grim, role: string, holder: string) => idleWhy(g, role, seat(g, holder));
const ask = (g: Grim, role: string, holder: string) => NIGHT_ROLES[role].ask!(g, seat(g, holder), seat(g, holder));
const sign = (o: { panels: { signs: string[] }[] }) => o.panels[0]?.signs[0];
const tokens = (effects: NightEffect[] | undefined) => (effects ?? []).map((e) => (e.k === 'token' ? `${e.seatId}:${e.text}` : e.k));

// ---------------------------------------------------------------- the Clockmaker
{
  const g = grim(['A:nodashii', 'B:clockmaker', 'C:witch', 'D:dreamer', 'E:oracle']);
  eq(idle(g, 'clockmaker', 'B'), null, 'Clockmaker wakes on the first night');
  eq(idle(grim(['A:nodashii', 'B:clockmaker'], later()), 'clockmaker', 'B'), 'Not tonight.', 'Clockmaker sleeps after the first night');
  eq(sign(out(g, 'clockmaker', 'B')), 'n2', 'Clockmaker: the Demon is 2 steps from its Minion');
  eq(sign(out(grim(['A:vortox', 'B:cerenovus', 'C:clockmaker', 'D:dreamer', 'E:oracle']), 'clockmaker', 'C')), 'n1', 'Clockmaker: a Minion next to the Demon is 1 step');
  eq(sign(out(grim(['A:vortox', 'B:clockmaker', 'C:dreamer', 'D:oracle', 'E:sage', 'F:pithag']), 'clockmaker', 'B')), 'n1', 'Clockmaker: the circle wraps round');
  eq(sign(out(grim(['A:witch', 'B:clockmaker', 'C:dreamer', 'D:vortox', 'E:cerenovus', 'F:sage', 'G:oracle']), 'clockmaker', 'B')), 'n1', 'Clockmaker: the nearest of two Minions counts');
  const o = out(g, 'clockmaker', 'B');
  check(o.alt !== undefined && sign(o.alt) !== 'n2', 'Clockmaker: a different number is ready as the false answer');
  check(out(grim(['A:vortox', 'B:clockmaker', 'C:recluse', 'D:witch', 'E:oracle']), 'clockmaker', 'B').notes.some((n) => /Recluse/.test(n)), 'Clockmaker: the Recluse might register as a Minion or the Demon');
  check(out(grim(['A:vortox', 'B:clockmaker', 'C:spy', 'D:dreamer', 'E:oracle']), 'clockmaker', 'B').notes.some((n) => /Spy/.test(n)), 'Clockmaker: the Spy might not register as a Minion');
  const drunk = out(grim(['A:nodashii', 'B:drunk>clockmaker', 'C:witch', 'D:dreamer', 'E:oracle']), 'clockmaker', 'B');
  check(drunk.unreliable === 'is the Drunk' && drunk.alt !== undefined, 'Clockmaker: the Drunk is flagged, with a false number ready');
  const sum = out(grim(['A:summoner', 'B:clockmaker', 'C:witch', 'D:dreamer', 'E:oracle']), 'clockmaker', 'B');
  check(sign(sum) === 'n2' && sum.notes.some((n) => /Summoner/.test(n)), 'Clockmaker: the Summoner registers as the Demon (a jinx)');
  const vx = full(grim(['A:vortox', 'B:clockmaker', 'C:witch', 'D:dreamer', 'E:oracle']), 'clockmaker', 'B');
  check(vx.preferAlt === true && /Vortox/.test(vx.unreliable ?? ''), 'Clockmaker: under the Vortox the false number is the one to give, from the first night');
}

// ---------------------------------------------------------------- the Snake Charmer
{
  const g = grim(['A:vortox', 'B:snakecharmer', 'C:witch', 'D:dreamer', 'E:oracle'], later());
  eq(idle(g, 'snakecharmer', 'B'), null, 'Snake Charmer wakes every night');
  eq(idle(grim(['A:nodashii', 'B:snakecharmer']), 'snakecharmer', 'B'), null, 'Snake Charmer wakes on the first night too');
  const q = ask(g, 'snakecharmer', 'B');
  check(q?.kind === 'players' && q.count === 1 && q.only === 'alive', 'Snake Charmer chooses a living player');
  const o = out(g, 'snakecharmer', 'B', { B: { seatIds: ['A'] } });
  eq(o.effects, [{ k: 'swap', a: 'B', b: 'A', alignments: true }, { k: 'token', seatId: 'A', roleId: 'snakecharmer', text: 'Poisoned' }], 'Snake Charmer charms the Demon: characters and alignments swap, the old Demon is poisoned');
  eq(o.tell, ['B', 'A'], 'Snake Charmer: both are told their new characters');
  eq(out(g, 'snakecharmer', 'B', { B: { seatIds: ['C'] } }).effects, [], 'Snake Charmer charms a Minion: nothing happens');
  eq(out(grim(['A:nodashii+', 'B:snakecharmer'], later()), 'snakecharmer', 'B', { B: { seatIds: ['A'] } }).effects, [], 'Snake Charmer: a dead Demon can’t be charmed');
  const sick = out(grim(['A:nodashii', 'B:snakecharmer!', 'C:witch'], later()), 'snakecharmer', 'B', { B: { seatIds: ['A'] } });
  eq([sick.effects, sick.unreliable, sick.alt?.effects.length, sick.tell], [[], 'is poisoned', 2, undefined], 'Snake Charmer poisoned: no swap (or anyway, if the Storyteller says)');
  eq(out(grim(['A:nodashii', 'B:drunk>snakecharmer', 'C:witch'], later()), 'snakecharmer', 'B', { B: { seatIds: ['A'] } }).effects, [], 'the Drunk who thinks they are the Snake Charmer swaps nobody');
  const beside = out(grim(['A:nodashii', 'B:snakecharmer', 'C:witch'], later()), 'snakecharmer', 'B', { B: { seatIds: ['A'] } });
  check(beside.effects.length === 0 && /No Dashii/.test(beside.unreliable ?? ''), 'a Snake Charmer beside the No Dashii is poisoned by it, so can’t swap');
  const after = grim(['A:snakecharmer', 'B:nodashii'], later());
  token(after, 'A', 'snakecharmer', 'Poisoned');
  eq(impaired(seat(after, 'A'), 'snakecharmer', after), 'is poisoned', 'the old Demon, now the Snake Charmer, is poisoned');
}

// ---------------------------------------------------------------- the Mathematician
{
  const g = grim(['A:vortox', 'B:mathematician', 'C:dreamer!', 'D:drunk>oracle', 'E:witch', 'F:sage'], later({ executedToday: 'F' }));
  eq([idle(g, 'mathematician', 'B'), idle(grim(['A:vortox', 'B:mathematician']), 'mathematician', 'B')], [null, null], 'Mathematician wakes every night, the first too');
  token(g, 'C', 'mathematician', 'Abnormal');
  token(g, 'F', 'mathematician', 'Abnormal');
  const o = out(g, 'mathematician', 'B');
  eq(sign(o), 'n2', 'Mathematician: two players marked ABNORMAL');
  eq([o.effects, o.alt?.effects], [[{ k: 'untoken', roleId: 'mathematician', text: 'Abnormal' }], [{ k: 'untoken', roleId: 'mathematician', text: 'Abnormal' }]], 'Mathematician: the ABNORMAL reminders come off, whichever answer is given');
  check(sign(o.alt!) !== 'n2', 'Mathematician: a different number as the false answer');
  const g2 = grim(['A:nodashii', 'B:dreamer', 'C:mathematician', 'D:drunk>oracle', 'E:witch', 'F:sage!'], later());
  const o2 = out(g2, 'mathematician', 'C');
  eq([sign(o2), o2.effects], ['n0', []], 'Mathematician: nobody marked, zero');
  const list = o2.notes.join(' ');
  check(/F \(is poisoned\)/.test(list) && /D \(is the Drunk\)/.test(list) && /B \(is poisoned \(a Townsfolk neighbour of the No Dashii\)\)/.test(list), 'Mathematician: the drunk and poisoned (the No Dashii’s neighbours too) are listed for the Storyteller');
  const vx = full(grim(['A:vortox', 'B:mathematician', 'C:dreamer', 'D:witch'], later()), 'mathematician', 'B');
  check(vx.preferAlt === true && vx.notes.some((n) => /Vortox/.test(n)), 'Mathematician under the Vortox: false, and the Vortox’s lies counted');
}

// ---------------------------------------------------------------- the Dreamer
{
  const g = grim(['A:vortox', 'B:dreamer', 'C:witch', 'D:clockmaker', 'E:oracle', 'F:thief', 'G:recluse', 'H:drunk>sage'], later({ executedToday: 'C' }));
  const q = ask(g, 'dreamer', 'B');
  check(q?.kind === 'players' && q.notSelf === true, 'Dreamer chooses a player, not themselves');
  for (let i = 1; i < 6; i++) {
    const good = out(g, 'dreamer', 'B', { B: { seatIds: ['D'] } }, i * 3).panels[0].roleIds;
    check(good.length === 2 && good.includes('clockmaker') && good.some(isEvil), `Dreamer (${i}): a good player shows their character and an evil one`);
    const evil = out(g, 'dreamer', 'B', { B: { seatIds: ['C'] } }, i * 3).panels[0].roleIds;
    check(evil.length === 2 && evil.includes('witch') && evil.some(isGood), `Dreamer (${i}): an evil player shows their character and a good one`);
    const alt = out(g, 'dreamer', 'B', { B: { seatIds: ['D'] } }, i * 3).alt!.panels[0].roleIds;
    check(alt.length === 2 && !alt.includes('clockmaker') && alt.some(isGood) && alt.some(isEvil), `Dreamer (${i}): the false answer is a good and an evil character, neither theirs`);
  }
  eq(out(g, 'dreamer', 'B', { B: { seatIds: ['H'] } }).panels[0].roleIds.includes('drunk'), true, 'Dreamer sees the Drunk as the Drunk');
  check(out(g, 'dreamer', 'B', { B: { seatIds: ['G'] } }).notes.some((n) => /Recluse/.test(n)), 'Dreamer: the Recluse might register as evil');
  const trav = out(g, 'dreamer', 'B', { B: { seatIds: ['F'] } });
  check(trav.to.length === 0 && trav.notes.some((n) => /Traveller/.test(n)), 'Dreamer can’t choose a Traveller');
  check(out(grim(['A:vortox', 'B:dreamer!', 'C:witch']), 'dreamer', 'B', { B: { seatIds: ['C'] } }).unreliable === 'is poisoned', 'Dreamer poisoned: flagged');
  eq(full(g, 'dreamer', 'B', { B: { seatIds: ['D'] } }).preferAlt, true, 'Dreamer under the Vortox: the false pair');
}

// ---------------------------------------------------------------- the Flowergirl and the Town Crier
{
  const base = ['A:nodashii', 'B:flowergirl', 'C:witch', 'D:towncrier', 'E:clockmaker', 'F:recluse', 'G:spy'];
  eq(idle(grim(base), 'flowergirl', 'B'), 'Not tonight.', 'Flowergirl sleeps on the first night');
  const voted = grim(base, later({ nominations: [{ by: 'E', of: 'C', voters: ['A', 'E'] }] }));
  eq(sign(out(voted, 'flowergirl', 'B')), 'yes', 'Flowergirl: the Demon voted');
  eq(sign(out(voted, 'flowergirl', 'B').alt!), 'no', 'Flowergirl: the false answer is no');
  const not = grim(base, later({ nominations: [{ by: 'E', of: 'C', voters: ['C', 'E', 'F'] }] }));
  eq(sign(out(not, 'flowergirl', 'B')), 'no', 'Flowergirl: the Demon didn’t vote');
  check(out(not, 'flowergirl', 'B').notes.some((n) => /Recluse/.test(n)), 'Flowergirl: a Recluse who voted might register as the Demon');
  eq(sign(out(grim(['A:nodashii+', 'B:flowergirl', 'C:witch'], later({ nominations: [{ by: 'C', of: 'B', voters: ['A'] }] })), 'flowergirl', 'B')), 'yes', 'Flowergirl: a dead Demon’s ghost vote counts');
  eq(sign(out(grim(base, later()), 'flowergirl', 'B')), 'no', 'Flowergirl: no nominations, no');
  eq(full(grim(['A:vortox', 'B:flowergirl', 'C:witch'], later({ nominations: [{ by: 'C', of: 'B', voters: ['A'] }] })), 'flowergirl', 'B').preferAlt, true, 'Flowergirl under the Vortox: false');

  eq(idle(grim(base), 'towncrier', 'D'), 'Not tonight.', 'Town Crier sleeps on the first night');
  eq(sign(out(grim(base, later({ nominations: [{ by: 'C', of: 'E', voters: [] }] })), 'towncrier', 'D')), 'yes', 'Town Crier: a Minion nominated');
  eq(sign(out(grim(base, later({ nominations: [{ by: 'A', of: 'E', voters: [] }, { by: null, of: 'C', voters: [] }] })), 'towncrier', 'D')), 'no', 'Town Crier: the Demon and the Storyteller nominating don’t count');
  const spy = out(grim(base, later({ nominations: [{ by: 'G', of: 'E', voters: [] }] })), 'towncrier', 'D');
  check(sign(spy) === 'yes' && spy.notes.some((n) => /Spy/.test(n)) && sign(spy.alt!) === 'no', 'Town Crier: the Spy nominated (who might not register as a Minion)');
  check(out(grim(base, later({ nominations: [{ by: 'F', of: 'E', voters: [] }] })), 'towncrier', 'D').notes.some((n) => /Recluse/.test(n)), 'Town Crier: a Recluse who nominated might register as a Minion');
  check(out(grim(['A:nodashii', 'B:flowergirl', 'C:witch', 'D:drunk>towncrier'], later()), 'towncrier', 'D').unreliable === 'is the Drunk', 'Town Crier: the Drunk is flagged');
}

// ---------------------------------------------------------------- the Oracle
{
  const g = grim(['A:nodashii', 'B:oracle', 'C:witch+', 'D:dreamer+', 'E:recluse+', 'F:sage'], later());
  eq(idle(grim(['A:nodashii', 'B:oracle']), 'oracle', 'B'), 'Not tonight.', 'Oracle sleeps on the first night');
  const o = out(g, 'oracle', 'B');
  eq(sign(o), 'n1', 'Oracle: 1 of the dead is evil');
  check(sign(o.alt!) !== 'n1', 'Oracle: a different number as the false answer');
  check(o.notes.some((n) => /Recluse/.test(n)), 'Oracle: a dead Recluse might register as evil');
  check(out(grim(['A:nodashii', 'B:oracle!', 'C:witch+'], later()), 'oracle', 'B').unreliable === 'is poisoned', 'Oracle poisoned: flagged');
}

// ---------------------------------------------------------------- the Seamstress
{
  const g = grim(['A:nodashii', 'B:seamstress', 'C:witch', 'D:dreamer', 'E:oracle', 'F:spy'], later());
  const q = ask(g, 'seamstress', 'B');
  check(q?.kind === 'players' && q.count === 2 && q.notSelf === true && q.optional === true, 'Seamstress might choose 2 players, not themselves');
  const used = [{ k: 'token', seatId: 'B', roleId: 'seamstress', text: 'No Ability' }];
  const same = out(g, 'seamstress', 'B', { B: { seatIds: ['D', 'E'] } });
  eq([sign(same), same.effects, same.alt?.effects], ['yes', used, used], 'Seamstress: two good players are the same alignment, and the ability is used up either way');
  eq(sign(out(g, 'seamstress', 'B', { B: { seatIds: ['C', 'E'] } })), 'no', 'Seamstress: a Minion and a Townsfolk aren’t');
  eq(sign(out(g, 'seamstress', 'B', { B: { seatIds: ['A', 'C'] } })), 'yes', 'Seamstress: two evil players are');
  check(out(g, 'seamstress', 'B', { B: { seatIds: ['F', 'E'] } }).notes.some((n) => /Spy/.test(n)), 'Seamstress: the Spy might register as good');
  eq(out(g, 'seamstress', 'B', { B: { seatIds: [] } }).effects, [], 'Seamstress choosing nobody keeps their ability');
  const drunk = out(grim(['A:nodashii', 'B:drunk>seamstress', 'C:witch', 'D:dreamer'], later()), 'seamstress', 'B', { B: { seatIds: ['C', 'D'] } });
  eq([drunk.unreliable, drunk.effects.length], ['is the Drunk', 1], 'Seamstress: the Drunk is flagged, and uses it up too');
  token(g, 'B', 'seamstress', 'No Ability');
  eq(idle(g, 'seamstress', 'B'), 'They have used their ability.', 'Seamstress sleeps once used');
  eq(idle(grim(['A:nodashii', 'B:seamstress']), 'seamstress', 'B'), null, 'Seamstress may use it on the first night');
}

// ---------------------------------------------------------------- the Philosopher
{
  const g = grim(['A:vortox', 'B:philosopher', 'C:witch', 'D:dreamer', 'E:oracle']);
  const q = ask(g, 'philosopher', 'B');
  check(q?.kind === 'character' && q.optional === true && JSON.stringify(q.teams) === '["townsfolk","outsider"]', 'Philosopher might choose a good character');
  eq(
    out(g, 'philosopher', 'B', { B: { roleIds: ['dreamer'] } }).effects,
    [
      { k: 'become', seatId: 'B', roleId: 'dreamer' },
      { k: 'token', seatId: 'B', roleId: 'philosopher', text: 'Is The Philosopher' },
      { k: 'token', seatId: 'D', roleId: 'philosopher', text: 'Drunk' },
    ],
    'Philosopher chooses the Dreamer: becomes it, marked IS THE PHILOSOPHER, and the real Dreamer is drunk',
  );
  eq(tokens(out(g, 'philosopher', 'B', { B: { roleIds: ['sage'] } }).effects), ['become', 'B:Is The Philosopher'], 'Philosopher chooses a character not in play: nobody is drunk');
  eq(out(g, 'philosopher', 'B', { B: { roleIds: [] } }).effects, [], 'Philosopher choosing nothing keeps the ability');
  const drunkDreamer = grim(['A:nodashii', 'B:dreamer', 'C:witch', 'D:dreamer']);
  token(drunkDreamer, 'D', 'philosopher', 'Drunk');
  eq(impaired(seat(drunkDreamer, 'D'), 'dreamer', drunkDreamer), 'is drunk', 'the Philosopher’s DRUNK reminder makes the real Dreamer drunk');
  const sick = out(grim(['A:nodashii', 'B:philosopher!', 'C:witch', 'D:dreamer']), 'philosopher', 'B', { B: { roleIds: ['dreamer'] } });
  eq(
    [sick.effects, sick.unreliable, tokens(sick.alt?.effects)],
    [[{ k: 'shown', seatId: 'B', roleId: 'dreamer' }, { k: 'token', seatId: 'B', roleId: 'philosopher', text: 'Is The Philosopher' }], 'is poisoned', ['become', 'B:Is The Philosopher', 'D:Drunk']],
    'Philosopher poisoned: gains nothing but thinks so (used up), or the ability anyway',
  );
  eq(tokens(out(grim(['A:nodashii', 'B:drunk>philosopher', 'C:witch']), 'philosopher', 'B', { B: { roleIds: ['oracle'] } }).effects), ['shown', 'B:Is The Philosopher'], 'the Drunk who thinks they are the Philosopher only thinks they gain it');
  check(out(grim(['A:vortox', 'B:philosopher', 'C:witch'], later()), 'philosopher', 'B', { B: { roleIds: ['clockmaker'] } }).notes.some((n) => /first-night/.test(n)), 'Philosopher gains a first-night ability later: the Storyteller gives it tonight');
  check(!out(g, 'philosopher', 'B', { B: { roleIds: ['clockmaker'] } }).notes.some((n) => /first-night/.test(n)), 'and on the first night it simply wakes later');
  const done = grim(['A:nodashii', 'B:philosopher'], later());
  token(done, 'B', 'philosopher', 'Is The Philosopher');
  eq(idle(done, 'philosopher', 'B'), 'They have used their ability.', 'Philosopher sleeps once used (even poisoned)');
}

// ---------------------------------------------------------------- the Juggler
{
  const g = grim(['A:nodashii', 'B:juggler', 'C:witch', 'D:dreamer', 'E:oracle'], later());
  eq(idle(grim(['A:nodashii', 'B:juggler']), 'juggler', 'B'), 'Not tonight.', 'Juggler sleeps on the first night');
  eq(idle(g, 'juggler', 'B'), null, 'Juggler wakes the night after their first day');
  const third = grim(['A:nodashii', 'B:juggler', 'C:witch'], later({ night: 3 }));
  check(idle(third, 'juggler', 'B') !== null, 'Juggler sleeps on later nights');
  token(third, 'C', 'juggler', 'Correct');
  eq(idle(third, 'juggler', 'B'), null, 'but wakes with CORRECT reminders out (a Juggler made later)');
  token(g, 'A', 'juggler', 'Correct');
  token(g, 'D', 'juggler', 'Correct');
  const o = out(g, 'juggler', 'B');
  eq([sign(o), o.effects], ['n2', [{ k: 'untoken', roleId: 'juggler', text: 'Correct' }]], 'Juggler: two right guesses, and the reminders come off');
  check(sign(o.alt!) !== 'n2' && o.alt!.effects.length === 1, 'Juggler: a false number, the reminders off too');
  const none = out(grim(['A:nodashii', 'B:juggler'], later()), 'juggler', 'B');
  check(sign(none) === 'n0' && none.notes.some((n) => /CORRECT/.test(n)), 'Juggler: no CORRECT reminders, zero (and the Storyteller is reminded to mark them)');
  check(idle(grim(['A:nodashii', 'B:juggler+'], later()), 'juggler', 'B') !== null, 'a dead Juggler sleeps');
  eq(full(grim(['A:vortox', 'B:juggler', 'C:witch'], later()), 'juggler', 'B').preferAlt, true, 'Juggler under the Vortox: false');
}

// ---------------------------------------------------------------- the Sage
{
  const g = grim(['A:nodashii', 'B:sage+', 'C:witch', 'D:dreamer', 'E:recluse', 'F:oracle'], later({ diedTonight: ['B'], diedToday: ['B'], demonKills: ['B'] }));
  eq(idle(g, 'sage', 'B'), null, 'Sage killed by the Demon tonight wakes (dead)');
  check(idle(grim(['A:nodashii', 'B:sage'], later()), 'sage', 'B') !== null, 'a living Sage sleeps');
  check(idle(grim(['A:nodashii', 'B:sage+'], later({ diedTonight: ['B'], diedToday: ['B'] })), 'sage', 'B') !== null, 'a Sage killed by something else sleeps');
  eq(idle(grim(['A:nodashii', 'B:sage']), 'sage', 'B'), 'Not tonight.', 'Sage sleeps on the first night');
  for (let i = 1; i < 5; i++) {
    const o = out(g, 'sage', 'B', {}, i * 5);
    const shown = o.panels[0].seatIds;
    check(shown.length === 2 && shown.includes('A') && !shown.includes('B'), `Sage (${i}): 2 players, 1 of them the Demon`);
    const alt = o.alt!.panels[0].seatIds;
    check(alt.length === 2 && !alt.includes('A') && !alt.includes('B'), `Sage (${i}): the false answer is 2 players, neither the Demon`);
  }
  check(out(g, 'sage', 'B').notes.some((n) => /Recluse/.test(n)), 'Sage: the Recluse might register as the Demon (a jinx)');
  eq(full(grim(['A:vortox', 'B:sage+', 'C:witch', 'D:dreamer'], later({ demonKills: ['B'] })), 'sage', 'B').preferAlt, true, 'Sage under the Vortox: the false pair');
}

// ---------------------------------------------------------------- the Sweetheart and the Klutz
{
  const base = ['A:nodashii', 'B:sweetheart', 'C:dreamer', 'D:witch', 'E:oracle'];
  const g = grim(base, later());
  check(killOutcome(g, seat(g, 'A'), 'nodashii', ['B'], true).notes.some((n) => /Sweetheart/.test(n)), 'killing the Sweetheart: someone will be drunk');
  check(idle(g, 'sweetheart', 'B') !== null, 'Sweetheart step: nothing while they live');
  const died = grim(['A:nodashii', 'B:sweetheart+', 'C:dreamer', 'D:witch', 'E:oracle'], later({ diedTonight: ['B'], diedToday: ['B'] }));
  eq(idle(died, 'sweetheart', 'B'), null, 'Sweetheart died tonight: their step comes up (dead)');
  const o = out(died, 'sweetheart', 'B');
  const t = o.effects[0];
  check(o.effects.length === 1 && t.k === 'token' && t.text === 'Drunk' && t.roleId === 'sweetheart' && ['C', 'E'].includes(t.seatId), 'Sweetheart: a living Townsfolk is made drunk (the Storyteller may choose another)');
  check(idle(grim(['A:nodashii', 'B:sweetheart+'], later()), 'sweetheart', 'B') !== null, 'Sweetheart who died long ago: nothing');
  token(died, 'C', 'sweetheart', 'Drunk');
  check(idle(died, 'sweetheart', 'B') !== null, 'Sweetheart: nothing once someone is drunk already');
  const sick = grim(['A:nodashii', 'B:sweetheart+!', 'C:dreamer', 'D:witch'], later({ diedToday: ['B'] }));
  const os = out(sick, 'sweetheart', 'B');
  eq([os.effects, os.unreliable, os.alt?.effects.length], [[], 'is poisoned', 1], 'Sweetheart poisoned when they died: nobody is drunk (or someone anyway)');
  eq(out(grim(['A:nodashii', 'B:drunk>sweetheart+', 'C:dreamer'], later({ diedToday: ['B'] })), 'sweetheart', 'B').effects, [], 'the Drunk who thinks they are the Sweetheart makes nobody drunk');
  const k = grim(['A:nodashii', 'B:klutz', 'C:dreamer', 'D:witch'], later());
  check(killOutcome(k, seat(k, 'A'), 'nodashii', ['B'], true).notes.some((n) => /Klutz/.test(n)), 'killing the Klutz: the Storyteller is reminded of their choice at dawn');
}

// ---------------------------------------------------------------- the Witch
{
  const g = grim(['A:nodashii', 'B:witch', 'C:dreamer', 'D:oracle', 'E:sage'], later());
  eq([idle(g, 'witch', 'B'), idle(grim(['A:nodashii', 'B:witch', 'C:sage', 'D:oracle']), 'witch', 'B')], [null, null], 'Witch wakes every night, the first too');
  eq(out(g, 'witch', 'B', { B: { seatIds: ['C'] } }).effects, [{ k: 'token', seatId: 'C', roleId: 'witch', text: 'Cursed', only: true }], 'Witch: CURSED moves to the player chosen');
  check(NIGHTLY_TOKENS.some(([r, x]) => r === 'witch' && x === 'Cursed'), 'Witch: CURSED lasts only the day after');
  const sick = out(grim(['A:nodashii', 'B:witch!', 'C:dreamer', 'D:oracle'], later()), 'witch', 'B', { B: { seatIds: ['C'] } });
  eq([sick.effects, sick.unreliable, sick.alt?.effects.length], [[], 'is poisoned', 1], 'Witch poisoned: nobody is cursed (or anyway)');
  check(/Just 3/.test(idle(grim(['A:nodashii', 'B:witch', 'C:dreamer', 'D:oracle+', 'E:sage+'], later()), 'witch', 'B') ?? ''), 'Witch: with just 3 alive, the ability is lost');
  eq(idle(grim(['A:nodashii', 'B:witch+', 'C:dreamer', 'D:oracle'], later()), 'witch', 'B'), 'B is dead.', 'a dead Witch sleeps');
}

// ---------------------------------------------------------------- the Cerenovus
{
  const g = grim(['A:nodashii', 'B:cerenovus', 'C:dreamer', 'D:oracle', 'E:sage'], later());
  const q = ask(g, 'cerenovus', 'B');
  check(q?.kind === 'players' && q.count === 1 && q.chars === 1 && JSON.stringify(q.teams) === '["townsfolk","outsider"]', 'Cerenovus chooses a player and a good character');
  const gob = { ...g, script: [...g.script, { id: 'goblin', team: 'minion' as const, name: 'Goblin' }] };
  check(ask(gob, 'cerenovus', 'B')?.teams?.includes('minion') === true, 'Cerenovus may choose the Goblin (a jinx) when it is on the script');
  const o = out(g, 'cerenovus', 'B', { B: { seatIds: ['C'], roleIds: ['clockmaker'] } });
  eq([o.to, o.panels[0].card, o.panels[0].roleIds, o.effects], [['C'], 'selectedYou', ['cerenovus', 'clockmaker'], [{ k: 'token', seatId: 'C', roleId: 'cerenovus', text: 'Mad' }]], 'Cerenovus: the player is woken, shown the Cerenovus and the character, and marked MAD');
  check(NIGHTLY_TOKENS.some(([r, x]) => r === 'cerenovus' && x === 'Mad'), 'Cerenovus: MAD lasts only the day after');
  eq(out(g, 'cerenovus', 'B', { B: { seatIds: ['C'], roleIds: ['witch'] } }).effects, [], 'Cerenovus: an evil character isn’t allowed');
  const sick = out(grim(['A:nodashii', 'B:cerenovus!', 'C:dreamer'], later()), 'cerenovus', 'B', { B: { seatIds: ['C'], roleIds: ['clockmaker'] } });
  eq([sick.to, sick.panels, sick.effects, sick.unreliable, sick.alt?.panels.length, sick.alt?.effects.length], [['C'], [], [], 'is poisoned', 1, 1], 'Cerenovus poisoned: nobody is mad (or woken anyway, if the Storyteller says)');
}

// ---------------------------------------------------------------- the Pit-Hag
{
  const g = grim(['A:nodashii', 'B:pithag', 'C:dreamer', 'D:oracle', 'E:sage', 'F:witch'], later());
  eq(idle(grim(['A:nodashii', 'B:pithag']), 'pithag', 'B'), 'Not tonight.', 'Pit-Hag sleeps on the first night');
  const q = ask(g, 'pithag', 'B');
  check(q?.kind === 'players' && q.count === 1 && q.chars === 1, 'Pit-Hag chooses a player and a character');
  const o = out(g, 'pithag', 'B', { B: { seatIds: ['C'], roleIds: ['clockmaker'] } });
  eq([o.effects, o.tell, o.pickVictim], [[{ k: 'become', seatId: 'C', roleId: 'clockmaker' }], ['C'], undefined], 'Pit-Hag: the Dreamer becomes the Clockmaker, and is told');
  eq(out(g, 'pithag', 'B', { B: { seatIds: ['C'], roleIds: ['witch'] } }).effects, [], 'Pit-Hag: a character in play, nothing happens');
  const demon = out(g, 'pithag', 'B', { B: { seatIds: ['C'], roleIds: ['vortox'] } });
  check(demon.pickVictim === true && demon.notes.some((n) => /arbitrary/.test(n)) && /staying good/.test(demon.notes[0]), 'Pit-Hag makes a Demon: deaths tonight are arbitrary, and they stay good');
  const drunk = out(g, 'pithag', 'B', { B: { seatIds: ['D'], roleIds: ['drunk'] } });
  const shown = drunk.effects[1];
  check(drunk.effects[0].k === 'become' && shown?.k === 'shown' && TEAM[shown.roleId ?? ''] === 'townsfolk' && !['dreamer', 'oracle', 'sage'].includes(shown.roleId ?? ''), 'Pit-Hag makes a Drunk, who thinks they are a Townsfolk not in play');
  check(out(g, 'pithag', 'B', { B: { seatIds: ['A'], roleIds: ['sage'] } }).notes.some((n) => /good wins/.test(n)) === false, 'Pit-Hag: the Sage is in play, so the Demon isn’t changed');
  check(out(g, 'pithag', 'B', { B: { seatIds: ['A'], roleIds: ['clockmaker'] } }).notes.some((n) => /good wins/.test(n)), 'Pit-Hag turns the only Demon into a Townsfolk: good wins');
  const sick = out(grim(['A:nodashii', 'B:pithag!', 'C:dreamer'], later()), 'pithag', 'B', { B: { seatIds: ['C'], roleIds: ['clockmaker'] } });
  eq([sick.effects, sick.unreliable, sick.alt?.effects], [[], 'is poisoned', [{ k: 'become', seatId: 'C', roleId: 'clockmaker' }]], 'Pit-Hag poisoned: nothing happens (or anyway)');
}

// ---------------------------------------------------------------- the Evil Twin
{
  const g = grim(['A:eviltwin', 'B:nodashii', 'C:dreamer', 'D:oracle', 'E:sage']);
  eq(idle(grim(['A:eviltwin', 'B:nodashii'], later()), 'eviltwin', 'A'), 'Not tonight.', 'Evil Twin only wakes on the first night');
  token(g, 'D', 'eviltwin', 'Twin');
  const o = out(g, 'eviltwin', 'A');
  eq([o.to, o.extra?.A?.[0].roleIds, o.extra?.A?.[0].seatIds, o.extra?.D?.[0].roleIds, o.extra?.D?.[0].seatIds], [['A', 'D'], ['oracle'], ['D'], ['eviltwin'], ['A']], 'Evil Twin and their twin each see the other’s character');
  eq(o.effects, [{ k: 'token', seatId: 'D', roleId: 'eviltwin', text: 'Twin', only: true }], 'Evil Twin: the TWIN reminder stays on the twin');
  for (let i = 1; i < 5; i++) {
    const p = out(grim(['A:eviltwin', 'B:nodashii', 'C:dreamer', 'D:oracle', 'E:sage']), 'eviltwin', 'A', {}, i * 11);
    check(['C', 'D', 'E'].includes(p.to[1]) && p.alt !== undefined, `Evil Twin (${i}): with no TWIN reminder, a good player is chosen`);
  }
  const good = out(grim(['A:eviltwin~', 'B:nodashii', 'C:dreamer', 'D:oracle']), 'eviltwin', 'A');
  eq(good.to[1], 'B', 'a good Evil Twin’s twin is an evil player');
  eq(full(grim(['A:eviltwin!', 'B:nodashii', 'C:dreamer']), 'eviltwin', 'A').unreliable, 'is poisoned', 'Evil Twin poisoned: flagged');
}

// ---------------------------------------------------------------- the No Dashii
{
  const g = grim(['A:clockmaker', 'B:nodashii', 'C:witch', 'D:dreamer', 'E:oracle', 'F:sweetheart'], later());
  eq(idle(grim(['A:clockmaker', 'B:nodashii']), 'nodashii', 'B'), 'Not tonight.', 'No Dashii sleeps on the first night');
  check(/No Dashii/.test(impaired(seat(g, 'A'), 'clockmaker', g) ?? ''), 'No Dashii poisons its Townsfolk neighbour on one side');
  check(/No Dashii/.test(impaired(seat(g, 'D'), 'dreamer', g) ?? ''), 'and the nearest Townsfolk the other way, skipping the Minion');
  eq(impaired(seat(g, 'E'), 'oracle', g), null, 'a Townsfolk further round is sober');
  check(/No Dashii/.test(full(g, 'dreamer', 'D', { D: { seatIds: ['C'] } }).unreliable ?? ''), 'the No Dashii’s neighbour’s information is flagged');
  const dead = grim(['A:clockmaker', 'B:nodashii+', 'C:witch', 'D:dreamer'], later());
  eq(impaired(seat(dead, 'A'), 'clockmaker', dead), null, 'a dead No Dashii poisons nobody');
  const sick = grim(['A:clockmaker', 'B:nodashii!', 'C:witch', 'D:dreamer'], later());
  eq(impaired(seat(sick, 'A'), 'clockmaker', sick), null, 'a poisoned No Dashii poisons nobody');
  const deadNext = grim(['A:clockmaker+', 'B:nodashii', 'C:dreamer'], later());
  check(/No Dashii/.test(impaired(seat(deadNext, 'A'), 'clockmaker', deadNext) ?? ''), 'a dead Townsfolk can still be the neighbour');
  eq(out(g, 'nodashii', 'B', { B: { seatIds: ['E'] } }).effects, [{ k: 'kill', seatId: 'E', by: 'nodashii' }], 'No Dashii kills');
}

// ---------------------------------------------------------------- the Vigormortis
{
  const g = grim(['A:vigormortis', 'B:dreamer', 'C:witch', 'D:oracle', 'E:sage'], later());
  eq(out(g, 'vigormortis', 'A', { A: { seatIds: ['D'] } }).effects, [{ k: 'kill', seatId: 'D', by: 'vigormortis' }], 'Vigormortis kills a Townsfolk');
  const m = out(g, 'vigormortis', 'A', { A: { seatIds: ['C'] } });
  const t = tokens(m.effects);
  check(t[0] === 'kill' && t[1] === 'C:Has Ability' && (t[2] === 'B:Poisoned' || t[2] === 'D:Poisoned') && t.length === 3, 'Vigormortis kills a Minion: they keep their ability, and a Townsfolk neighbour is poisoned');
  const kept = grim(['A:vigormortis', 'B:dreamer', 'C:witch+', 'D:oracle', 'E:sage'], later());
  token(kept, 'C', 'vigormortis', 'Has Ability');
  eq(idle(kept, 'witch', 'C'), null, 'a dead Witch killed by the Vigormortis still wakes');
  eq(out(kept, 'witch', 'C', { C: { seatIds: ['B'] } }).effects.length, 1, 'and still curses');
  const vsick = grim(['A:vigormortis!', 'B:dreamer', 'C:cerenovus+', 'D:oracle'], later());
  token(vsick, 'C', 'vigormortis', 'Has Ability');
  const vs = out(vsick, 'cerenovus', 'C', { C: { seatIds: ['B'], roleIds: ['sage'] } });
  check(vs.effects.length === 0 && /Vigormortis/.test(vs.unreliable ?? ''), 'a poisoned Vigormortis: its dead Minions’ abilities do nothing');
  const vdead = grim(['A:vigormortis+', 'B:dreamer', 'C:pithag+', 'D:oracle'], later());
  token(vdead, 'C', 'vigormortis', 'Has Ability');
  eq(idle(vdead, 'pithag', 'C'), 'C is dead.', 'once the Vigormortis is dead, its Minions’ abilities go');
  const self = killOutcome(g, seat(g, 'A'), 'vigormortis', ['A'], true).effects;
  check(self.some((e) => e.k === 'untoken' && e.text === 'Has Ability') && self.some((e) => e.k === 'untoken' && e.text === 'Poisoned'), 'the Vigormortis dying takes its Minions’ abilities and poison');
  eq(deathFollowOn(g, seat(g, 'D'), { by: 'vigormortis', demon: true, night: true }).effects, [], 'others dying changes nothing');
  const sick = out(grim(['A:vigormortis!', 'B:dreamer', 'C:witch', 'D:oracle'], later()), 'vigormortis', 'A', { A: { seatIds: ['C'] } });
  eq([sick.effects, tokens(sick.alt?.effects).slice(0, 2)], [[], ['kill', 'C:Has Ability']], 'Vigormortis poisoned: nobody dies (or anyway, with the Minion keeping their ability)');
}

// ---------------------------------------------------------------- the Vortox
{
  const g = grim(['A:vortox', 'B:oracle', 'C:witch+', 'D:dreamer', 'E:sweetheart'], later({ executedToday: 'C' }));
  const o = full(g, 'oracle', 'B');
  check(o.preferAlt === true && /Vortox/.test(o.unreliable ?? ''), 'Vortox: a Townsfolk’s information is false');
  eq(falsified(g, seat(g, 'E')), null, 'Vortox: an Outsider’s isn’t');
  eq(falsified(grim(['A:vortox+', 'B:oracle'], later()), seat(grim(['A:vortox+', 'B:oracle'], later()), 'B')), null, 'a dead Vortox makes nothing false');
  const sick = grim(['A:vortox!', 'B:oracle'], later());
  eq(falsified(sick, seat(sick, 'B')), null, 'a poisoned Vortox makes nothing false');
  const both = full(grim(['A:vortox', 'B:oracle!', 'C:witch+'], later()), 'oracle', 'B');
  check(/poisoned/.test(both.unreliable ?? '') && /Vortox/.test(both.unreliable ?? '') && both.preferAlt === true, 'a poisoned Townsfolk under the Vortox: both said');
  eq(out(g, 'vortox', 'A', { A: { seatIds: ['D'] } }).effects, [{ k: 'kill', seatId: 'D', by: 'vortox' }], 'Vortox kills');
  check(!out(g, 'vortox', 'A', { A: { seatIds: ['D'] } }).notes.some((n) => /evil wins/.test(n)), 'Vortox: after an execution, play on');
  check(out(grim(['A:vortox', 'B:oracle'], later({ executedToday: null })), 'vortox', 'A', { A: { seatIds: ['B'] } }).notes.some((n) => /evil wins/.test(n)), 'Vortox: a day without an execution, evil wins');
  // The No Dashii and the Vortox ask about each other without going round for ever.
  const two = grim(['A:vortox', 'B:clockmaker', 'C:nodashii', 'D:mathematician', 'E:witch'], later());
  check(/No Dashii/.test(full(two, 'mathematician', 'D').unreliable ?? '') && full(two, 'mathematician', 'D').preferAlt === true, 'two Demons’ hooks together: poisoned and false');
}

// ---------------------------------------------------------------- the Barber and the Fang Gu
{
  const g = grim(['A:fanggu', 'B:barber+', 'C:dreamer', 'D:witch', 'E:vortox'], later({ diedToday: ['B'] }));
  eq(out(g, 'barber', 'B', { A: { seatIds: ['C', 'D'] }, E: {} }).effects, [{ k: 'swap', a: 'C', b: 'D' }], 'Barber: the two chosen swap');
  check(out(g, 'barber', 'B', { A: { seatIds: ['C', 'E'] } }).notes.some((n) => /another Demon/.test(n)), 'Barber: not another Demon');
  check(!out(g, 'barber', 'B', { A: { seatIds: ['A', 'C'] } }).notes.some((n) => /another Demon/.test(n)), 'Barber: the Demon may swap itself');
  const drunk = out(grim(['A:fanggu', 'B:drunk>barber+', 'C:dreamer', 'D:witch'], later({ diedToday: ['B'] })), 'barber', 'B', { A: { seatIds: ['C', 'D'] } });
  eq([drunk.effects, drunk.tell, drunk.alt?.effects], [[], undefined, [{ k: 'swap', a: 'C', b: 'D' }]], 'the Drunk who thought they were the Barber: no haircut (or anyway)');
  const f = grim(['A:fanggu', 'B:sweetheart', 'C:dreamer', 'D:witch', 'E:oracle', 'F:sage'], later());
  eq(out(f, 'fanggu', 'A', { A: { seatIds: ['C'] } }).effects, [{ k: 'kill', seatId: 'C', by: 'fanggu' }], 'Fang Gu kills');
  eq(out(f, 'fanggu', 'A', { A: { seatIds: ['B'] } }).effects, [{ k: 'kill', seatId: 'A', by: 'fanggu' }], 'Fang Gu choosing an Outsider dies instead');
}

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
