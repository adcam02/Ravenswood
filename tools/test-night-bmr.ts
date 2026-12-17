// Checks the automated night's Bad Moon Rising characters (src/night/roles/bmr.ts): their questions, when they sleep,
// the information and false answers, tokens, deaths and character changes, drunk or poisoned, and what each does to
// everyone else (the Grandmother's death, the Sailor, Innkeeper, Tea Lady and Fool saving people, the Minstrel's
// drink, the Exorcist keeping the Demon asleep, the Goon's drink and change of side).
// Run with: node --experimental-strip-types tools/test-night-bmr.ts
import { readFileSync } from 'node:fs';
import { idleWhy, impaired, killOutcome, NIGHT_ROLES, NIGHTLY_TOKENS, nightOutcome, type Choice, type Grim, type NightEffect, type NSeat } from '../src/night/rules.ts';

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
// Bad Moon Rising, with Trouble Brewing for the Empath, the Monk, the Soldier and the Drunk.
const script = ROLES.filter((r) => CORE.includes(r.team) && (r.edition === 'bmr' || r.edition === 'tb')).map((r) => ({ id: r.id, team: r.team as Team, name: r.name }));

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
const later = (o: Partial<Grim> = {}): Partial<Grim> => ({ first: false, night: 2, ...o });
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
const fx = (effects: NightEffect[] | undefined) =>
  (effects ?? []).map((e) => (e.k === 'token' ? `${e.seatId}:${e.text}` : e.k === 'untoken' ? `-${e.seatId ?? '*'}:${e.text}` : e.k === 'kill' || e.k === 'revive' ? `${e.k} ${e.seatId}` : e.k === 'align' ? `${e.seatId} ${e.evil ? 'evil' : 'good'}` : e.k));
const kills = (effects: NightEffect[] | undefined) => (effects ?? []).filter((e) => e.k === 'kill').map((e) => (e as { seatId: string }).seatId);
const has = (notes: string[], re: RegExp) => notes.some((n) => re.test(n));
/** The Po (seat A) kills this player tonight: how every protection and reaction in play sees a Demon's kill. */
const poKills = (g: Grim, id: string) => out(g, 'po', 'A', { A: { seatIds: [id] } });

// ---------------------------------------------------------------- the Grandmother
{
  const g = grim(['A:pukka', 'B:grandmother', 'C:chambermaid', 'D:assassin', 'E:sailor']);
  eq(idle(g, 'grandmother', 'B'), null, 'Grandmother wakes on the first night');
  for (let i = 1; i < 5; i++) {
    const o = out(g, 'grandmother', 'B', {}, i);
    const child = o.panels[0].seatIds[0];
    check(['C', 'E'].includes(child) && o.panels[0].roleIds[0] === seat(g, child).roleId && o.panels[0].card === 'thisPlayerIs', `Grandmother (${i}): a good player and their character`);
    eq(fx(o.effects), [`${child}:Grandchild`], `Grandmother (${i}): the GRANDCHILD reminder goes on them`);
    check(o.alt !== undefined && o.alt.panels[0].seatIds[0] === child && o.alt.panels[0].roleIds[0] !== seat(g, child).roleId, `Grandmother (${i}): the false answer shows another character`);
  }
  const placed = grim(['A:pukka', 'B:grandmother', 'C:chambermaid', 'D:assassin', 'E:sailor']);
  token(placed, 'E', 'grandmother', 'Grandchild');
  const o = out(placed, 'grandmother', 'B');
  eq([o.panels[0].seatIds, o.effects], [['E'], []], 'Grandmother: a grandchild already marked is followed');
  eq(out(grim(['A:pukka', 'B:drunk>grandmother', 'C:chambermaid']), 'grandmother', 'B').unreliable, 'is the Drunk', 'Grandmother: the Drunk is flagged');

  const n = (dead = false, tonight = false) => {
    const x = grim(['A:po', 'B:grandmother', 'C:chambermaid', 'D:assassin', `E:empath${dead ? '+' : ''}`], later({ diedTonight: tonight ? ['E'] : [] }));
    token(x, 'E', 'grandmother', 'Grandchild');
    return x;
  };
  eq(idle(grim(['A:po', 'B:grandmother'], later()), 'grandmother', 'B'), 'Nobody wakes: there is no grandchild.', 'Grandmother: no grandchild, no step');
  eq(idle(n(), 'grandmother', 'B'), 'Nobody wakes: the grandchild hasn’t died tonight.', 'Grandmother: the grandchild alive, no step');
  eq(idle(n(true, true), 'grandmother', 'B'), null, 'Grandmother: the grandchild died tonight, her step comes');
  // The Demon's kill takes her with the grandchild (killOutcome asks every onDeath).
  eq(kills(poKills(n(), 'E').effects), ['E', 'B'], 'Grandmother dies when the Demon kills the grandchild');
  eq(kills(out(n(), 'assassin', 'D', { D: { seatIds: ['E'] } }).effects), ['E'], 'Grandmother lives when a Minion kills the grandchild');
  const sick = n();
  token(sick, 'B', 'poisoner', 'Poisoned');
  const p = poKills(sick, 'E');
  check(kills(p.effects).join() === 'E' && has(p.notes, /Grandmother.*poisoned/), 'Grandmother poisoned: she doesn’t die with the grandchild');
  const late = n(true, true);
  eq(kills(out(late, 'grandmother', 'B').effects), [], 'Grandmother’s step: a grandchild not killed by the Demon (as far as the game knows) kills nobody');
  check(out(late, 'grandmother', 'B').pickVictim === true, 'Grandmother’s step: the Storyteller may choose her if the Demon did it');
  eq(kills(out({ ...late, demonKills: ['E'] }, 'grandmother', 'B').effects), ['B'], 'Grandmother’s step: the Demon killed the grandchild, she dies');
}

// ---------------------------------------------------------------- the Sailor
{
  const g = grim(['A:po', 'B:sailor', 'C:chambermaid', 'D:assassin', 'E:empath'], later());
  eq([idle(grim(['A:po', 'B:sailor']), 'sailor', 'B'), idle(g, 'sailor', 'B')], [null, null], 'Sailor wakes every night, the first too');
  const q = ask(g, 'sailor', 'B');
  check(q?.kind === 'players' && q.count === 1 && q.only === 'alive' && !q.notSelf, 'Sailor chooses a living player (themselves allowed)');
  eq(fx(out(g, 'sailor', 'B', { B: { seatIds: ['C'] } }).effects), ['C:Drunk'], 'Sailor drinks with a Townsfolk: they’re drunk');
  eq(fx(out(g, 'sailor', 'B', { B: { seatIds: ['D'] } }).effects), ['B:Drunk'], 'Sailor drinks with a Minion: the Sailor is drunk');
  eq(fx(out(g, 'sailor', 'B', { B: { seatIds: ['B'] } }).effects), ['B:Drunk'], 'Sailor chooses themselves: drunk');
  const sick = out(grim(['A:po', 'B:sailor!', 'C:chambermaid'], later()), 'sailor', 'B', { B: { seatIds: ['C'] } });
  eq([sick.effects, sick.unreliable, fx(sick.alt?.effects)], [[], 'is poisoned', ['C:Drunk']], 'Sailor poisoned: nobody drunk (or anyway)');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'sailor' && t === 'Drunk'), 'Sailor: DRUNK comes off at dusk');
  eq(kills(poKills(g, 'B').effects), [], 'Sailor can’t die');
  const drunk = grim(['A:po', 'B:sailor', 'C:chambermaid'], later());
  token(drunk, 'B', 'sailor', 'Drunk');
  eq(kills(poKills(drunk, 'B').effects), ['B'], 'a drunk Sailor can die');
  eq(kills(poKills(grim(['A:po', 'B:sailor!', 'C:chambermaid'], later()), 'B').effects), ['B'], 'a poisoned Sailor can die');
}

// ---------------------------------------------------------------- the Chambermaid
{
  const g = grim(['A:po', 'B:chambermaid', 'C:empath', 'D:soldier', 'E:monk', 'F:assassin'], later());
  eq(idle(g, 'chambermaid', 'B'), null, 'Chambermaid wakes every night');
  const q = ask(g, 'chambermaid', 'B');
  check(q?.kind === 'players' && q.count === 2 && q.notSelf === true && q.only === 'alive', 'Chambermaid chooses 2 living players, not themselves');
  const o = out(g, 'chambermaid', 'B', { B: { seatIds: ['C', 'D'] } });
  eq(sign(o), 'n1', 'Chambermaid: the Empath woke, the Soldier didn’t');
  check(o.alt !== undefined && sign(o.alt) !== 'n1', 'Chambermaid: a different number as the false answer');
  eq(sign(out(g, 'chambermaid', 'B', { B: { seatIds: ['C', 'E'] } })), 'n2', 'Chambermaid: the Empath and the Monk both woke');
  eq(sign(out({ ...g, woke: ['D'] } as Grim, 'chambermaid', 'B', { B: { seatIds: ['C', 'D'] } })), 'n1', 'Chambermaid: a record of who woke is followed');
  eq(out(g, 'chambermaid', 'B', { B: { seatIds: ['C', 'B'] } }).to, [], 'Chambermaid can’t choose themselves');
  eq(idle(grim(['A:po', 'B:chambermaid', 'C:empath+', 'D:soldier+'], later()), 'chambermaid', 'B'), 'Fewer than 2 other players are alive.', 'Chambermaid: fewer than 2 others alive, no step');
  eq(out(grim(['A:po', 'B:chambermaid!', 'C:empath', 'D:soldier'], later()), 'chambermaid', 'B', { B: { seatIds: ['C', 'D'] } }).unreliable, 'is poisoned', 'Chambermaid poisoned: flagged');
  const goon = out(grim(['A:po', 'B:chambermaid', 'C:empath', 'D:goon'], later()), 'chambermaid', 'B', { B: { seatIds: ['C', 'D'] } });
  check(fx(goon.effects).join() === 'B:Drunk' && /Goon/.test(goon.unreliable ?? ''), 'Chambermaid choosing the Goon is drunk, so the number may be wrong');
}
// An Assassin who has used their ability sleeps.
{
  const g = grim(['A:po', 'B:chambermaid', 'C:empath', 'F:assassin'], later());
  token(g, 'F', 'assassin', 'No Ability');
  eq(sign(out(g, 'chambermaid', 'B', { B: { seatIds: ['F', 'C'] } })), 'n1', 'Chambermaid: an Assassin with no ability left didn’t wake, the Empath did');
}

// ---------------------------------------------------------------- the Innkeeper
{
  const g = grim(['A:po', 'B:innkeeper', 'C:chambermaid', 'D:assassin', 'E:empath'], later());
  eq(idle(grim(['A:po', 'B:innkeeper']), 'innkeeper', 'B'), 'Not tonight.', 'Innkeeper sleeps on the first night');
  eq(ask(g, 'innkeeper', 'B')?.kind === 'players' && ask(g, 'innkeeper', 'B')?.count, 2, 'Innkeeper chooses 2 players');
  const o = out(g, 'innkeeper', 'B', { B: { seatIds: ['C', 'E'] } });
  const f = fx(o.effects);
  check(f[0] === 'C:Safe' && f[1] === 'E:Safe' && ['C:Drunk', 'E:Drunk'].includes(f[2]) && f.length === 3, 'Innkeeper: both safe, one drunk');
  eq((o.effects[0] as { only?: boolean }).only, true, 'Innkeeper: last night’s SAFE reminders move');
  const sick = out(grim(['A:po', 'B:innkeeper!', 'C:chambermaid', 'E:empath'], later()), 'innkeeper', 'B', { B: { seatIds: ['C', 'E'] } });
  eq([sick.effects, sick.unreliable, sick.alt?.effects.length], [[], 'is poisoned', 3], 'Innkeeper poisoned: nobody safe or drunk (or anyway)');
  const safe = grim(['A:po', 'B:innkeeper', 'C:chambermaid', 'D:assassin'], later());
  token(safe, 'C', 'innkeeper', 'Safe');
  eq(kills(poKills(safe, 'C').effects), [], 'Innkeeper: a SAFE player can’t die tonight');
  const drunkInn = grim(['A:po', 'B:innkeeper', 'C:chambermaid'], later());
  token(drunkInn, 'C', 'innkeeper', 'Safe');
  token(drunkInn, 'B', 'innkeeper', 'Drunk');
  eq(kills(poKills(drunkInn, 'C').effects), ['C'], 'Innkeeper who made themselves drunk protects nobody');
  check(['Safe', 'Drunk'].every((t) => NIGHTLY_TOKENS.some(([r, x]) => r === 'innkeeper' && x === t)), 'Innkeeper: SAFE and DRUNK come off at dusk');
}

// ---------------------------------------------------------------- the Gambler
{
  const g = grim(['A:po', 'B:gambler', 'C:chambermaid', 'D:assassin', 'E:empath'], later());
  eq(idle(grim(['A:po', 'B:gambler']), 'gambler', 'B'), 'Not tonight.', 'Gambler sleeps on the first night');
  const q = ask(g, 'gambler', 'B');
  check(q?.kind === 'players' && q.count === 1 && q.chars === 1, 'Gambler chooses a player and a character');
  eq(kills(out(g, 'gambler', 'B', { B: { seatIds: ['D'], roleIds: ['assassin'] } }).effects), [], 'Gambler guesses right: lives');
  eq(kills(out(g, 'gambler', 'B', { B: { seatIds: ['D'], roleIds: ['godfather'] } }).effects), ['B'], 'Gambler guesses wrong: dies');
  const sick = out(grim(['A:po', 'B:gambler!', 'D:assassin'], later()), 'gambler', 'B', { B: { seatIds: ['D'], roleIds: ['godfather'] } });
  eq([kills(sick.effects), kills(sick.alt?.effects)], [[], ['B']], 'Gambler poisoned: a wrong guess doesn’t kill (or anyway)');
}

// ---------------------------------------------------------------- the Tea Lady
{
  const g = grim(['A:po', 'B:chambermaid', 'C:tealady', 'D:empath', 'E:assassin'], later());
  eq(kills(poKills(g, 'B').effects), [], 'Tea Lady: a good neighbour can’t die (both neighbours good)');
  eq(kills(poKills(g, 'C').effects), ['C'], 'Tea Lady herself can die');
  eq(kills(poKills(grim(['A:po', 'B:chambermaid', 'C:tealady', 'D:assassin'], later()), 'B').effects), ['B'], 'Tea Lady: an evil neighbour, no protection');
  eq(kills(poKills(grim(['A:po', 'B:chambermaid', 'C:tealady!', 'D:empath', 'E:assassin'], later()), 'B').effects), ['B'], 'Tea Lady poisoned: no protection');
  eq(kills(poKills(grim(['A:po', 'B:chambermaid', 'C:tealady', 'D:assassin+', 'E:empath'], later()), 'B').effects), [], 'Tea Lady: dead neighbours are skipped');
  const gamb = grim(['X:chambermaid', 'B:gambler', 'C:tealady', 'D:empath', 'A:po'], later());
  eq(kills(out(gamb, 'gambler', 'B', { B: { seatIds: ['A'], roleIds: ['shabaloth'] } }).effects), [], 'Tea Lady saves a wrong Gambler too');
}

// ---------------------------------------------------------------- the Fool
{
  const g = grim(['A:po', 'B:fool', 'C:chambermaid'], later());
  const o = poKills(g, 'B');
  eq([kills(o.effects), fx(o.effects)], [[], ['B:No Ability']], 'Fool doesn’t die the first time, and the ability is used');
  const used = grim(['A:po', 'B:fool', 'C:chambermaid'], later());
  token(used, 'B', 'fool', 'No Ability');
  eq(kills(poKills(used, 'B').effects), ['B'], 'Fool dies the second time');
  eq(kills(poKills(grim(['A:po', 'B:fool!', 'C:chambermaid'], later()), 'B').effects), ['B'], 'Fool poisoned dies');
  const inn = grim(['A:po', 'B:fool', 'C:innkeeper'], later());
  token(inn, 'B', 'innkeeper', 'Safe');
  eq(poKills(inn, 'B').effects, [], 'Fool kept safe by the Innkeeper keeps their ability');
  eq(kills(killOutcome(g, seat(g, 'A'), 'po', ['B'], true).effects), [], 'Fool: any killer’s kill is stopped (killOutcome asks)');
}

// ---------------------------------------------------------------- the Exorcist
{
  const g = grim(['A:po', 'B:exorcist', 'C:chambermaid', 'D:assassin'], later());
  eq(idle(grim(['A:po', 'B:exorcist']), 'exorcist', 'B'), 'Not tonight.', 'Exorcist sleeps on the first night');
  eq(ask(g, 'exorcist', 'B')?.count, 1, 'Exorcist chooses a player');
  const o = out(g, 'exorcist', 'B', { B: { seatIds: ['A'] } });
  eq([o.to, o.panels[0].card, o.panels[0].seatIds, fx(o.effects)], [['A'], 'selectedYou', ['B'], ['A:Chosen']], 'Exorcist chooses the Demon: it learns who the Exorcist is');
  const miss = out(g, 'exorcist', 'B', { B: { seatIds: ['D'] } });
  eq([miss.to, fx(miss.effects)], [[], ['D:Chosen']], 'Exorcist chooses a Minion: nothing but the reminder');
  const again = grim(['A:po', 'B:exorcist', 'C:chambermaid'], later());
  token(again, 'C', 'exorcist', 'Chosen');
  eq(out(again, 'exorcist', 'B', { B: { seatIds: ['C'] } }).effects, [], 'Exorcist can’t choose last night’s player');
  const sick = out(grim(['A:po', 'B:exorcist!', 'C:chambermaid'], later()), 'exorcist', 'B', { B: { seatIds: ['A'] } });
  eq([sick.panels, sick.unreliable, sick.alt?.panels[0].card, fx(sick.effects)], [[], 'is poisoned', 'selectedYou', ['A:Chosen']], 'Exorcist poisoned: the Demon isn’t told (or anyway)');
  const chosen = grim(['A:po', 'B:exorcist', 'C:chambermaid'], later());
  token(chosen, 'A', 'exorcist', 'Chosen');
  check(/Exorcist chose A/.test(idle(chosen, 'po', 'A') ?? ''), 'Exorcist: the chosen Demon doesn’t wake');
  const sickEx = grim(['A:po', 'B:exorcist!', 'C:chambermaid'], later());
  token(sickEx, 'A', 'exorcist', 'Chosen');
  eq(idle(sickEx, 'po', 'A'), null, 'Exorcist poisoned: the Demon wakes');
  const deadEx = grim(['A:po', 'B:exorcist+', 'C:chambermaid'], later());
  token(deadEx, 'A', 'exorcist', 'Chosen');
  eq(idle(deadEx, 'po', 'A'), null, 'Exorcist dead: last night’s choice doesn’t stop the Demon');
  const lun = grim(['A:po', 'B:exorcist', 'C:lunatic>po', 'D:assassin'], later());
  eq(out(lun, 'exorcist', 'B', { B: { seatIds: ['C'] } }).to, ['C'], 'Exorcist chooses the Lunatic: they see the Exorcist');
  token(lun, 'C', 'exorcist', 'Chosen');
  check(/Lunatic/.test(idle(lun, 'lunatic', 'C') ?? '') && idle(lun, 'po', 'A') === null, 'Exorcist chose the Lunatic: they sleep, the real Demon wakes');
  // The Pukka still wakes (as a step) for its poisoned player to die, but poisons nobody.
  const pk = grim(['A:pukka', 'B:exorcist', 'C:chambermaid', 'D:empath'], later());
  token(pk, 'A', 'exorcist', 'Chosen');
  check(/Pukka doesn’t wake/.test(idle(pk, 'pukka', 'A') ?? ''), 'Exorcist chose the Pukka with nobody poisoned: no step');
  token(pk, 'C', 'pukka', 'Poisoned');
  eq([idle(pk, 'pukka', 'A'), ask(pk, 'pukka', 'A')], [null, null], 'Exorcist chose the Pukka: its step stays for the poisoned player, with no question');
  const po = out(pk, 'pukka', 'A', { A: { seatIds: ['D'] } });
  eq([kills(po.effects), fx(po.effects).includes('D:Poisoned')], [['C'], false], 'Exorcised Pukka: last night’s player dies, nobody new is poisoned');
}

// ---------------------------------------------------------------- the Gossip
{
  const g = grim(['A:po', 'B:gossip', 'C:chambermaid', 'D:assassin'], later());
  eq(idle(grim(['A:po', 'B:gossip']), 'gossip', 'B'), 'Not tonight.', 'Gossip: nothing on the first night');
  eq(NIGHT_ROLES.gossip.ask, undefined, 'Gossip isn’t asked anything');
  const o = out(g, 'gossip', 'B');
  eq([o.to, o.effects, o.pickVictim], [[], [], true], 'Gossip: the Storyteller chooses who dies, if the statement was true');
  const marked = grim(['A:po', 'B:gossip', 'C:chambermaid', 'D:assassin'], later());
  token(marked, 'C', 'gossip', 'Dead');
  eq(kills(out(marked, 'gossip', 'B').effects), ['C'], 'Gossip: the player marked by day dies');
  const sick = grim(['A:po', 'B:gossip!', 'C:chambermaid'], later());
  token(sick, 'C', 'gossip', 'Dead');
  const s = out(sick, 'gossip', 'B');
  eq([kills(s.effects), s.unreliable, kills(s.alt?.effects)], [[], 'is poisoned', ['C']], 'Gossip poisoned: nobody dies (or anyway)');
  const sailor = grim(['A:po', 'B:gossip', 'C:sailor'], later());
  token(sailor, 'C', 'gossip', 'Dead');
  eq(kills(out(sailor, 'gossip', 'B').effects), [], 'Gossip: the Sailor still can’t die');
}

// ---------------------------------------------------------------- the Courtier
{
  const g = grim(['A:po', 'B:courtier', 'C:empath', 'D:assassin'], later());
  eq([idle(grim(['A:po', 'B:courtier']), 'courtier', 'B'), idle(g, 'courtier', 'B')], [null, null], 'Courtier wakes every night until they use it');
  const q = ask(g, 'courtier', 'B');
  check(q?.kind === 'character' && q.optional === true, 'Courtier might choose a character');
  const o = out(g, 'courtier', 'B', { B: { roleIds: ['empath'] } });
  eq(fx(o.effects), ['B:No Ability', 'C:Drunk 1'], 'Courtier: the Empath is drunk, the ability is used');
  eq(out(g, 'courtier', 'B', {}).effects, [], 'Courtier chooses nothing: keeps the ability');
  eq(fx(out(g, 'courtier', 'B', { B: { roleIds: ['monk'] } }).effects), ['B:No Ability'], 'Courtier chooses a character not in play: used up');
  const sick = out(grim(['A:po', 'B:courtier!', 'C:empath'], later()), 'courtier', 'B', { B: { roleIds: ['empath'] } });
  eq([fx(sick.effects), sick.unreliable, fx(sick.alt?.effects)], [['B:No Ability'], 'is poisoned', ['B:No Ability', 'C:Drunk 1']], 'Courtier poisoned: used, nobody drunk (or anyway)');
  const drunkDrunk = grim(['A:po', 'B:courtier', 'C:drunk>empath'], later());
  eq(fx(out(drunkDrunk, 'courtier', 'B', { B: { roleIds: ['empath'] } }).effects), ['B:No Ability'], 'Courtier: the Drunk who thinks they are the Empath isn’t the Empath');
  const c = grim(['A:po', 'B:courtier', 'C:empath', 'D:assassin'], later());
  token(c, 'B', 'courtier', 'No Ability');
  token(c, 'C', 'courtier', 'Drunk 1');
  eq(impaired(seat(c, 'C'), 'empath', c), 'is drunk', 'Courtier’s DRUNK makes the Empath drunk');
  eq([idle(c, 'courtier', 'B'), ask(c, 'courtier', 'B')], [null, null], 'Courtier used, drunkenness counting: a step with no question');
  eq(fx(out(c, 'courtier', 'B').effects), ['-C:Drunk 1', 'C:Drunk 2'], 'Courtier: DRUNK 1 becomes DRUNK 2');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'courtier' && t === 'Drunk 3'), 'Courtier: DRUNK 3 comes off at dusk');
  const done = grim(['A:po', 'B:courtier', 'C:empath'], later());
  token(done, 'B', 'courtier', 'No Ability');
  eq(idle(done, 'courtier', 'B'), 'They have used their ability.', 'Courtier used, nothing counting: no step');
  const dead = grim(['A:po', 'B:courtier+', 'C:empath'], later());
  token(dead, 'B', 'courtier', 'No Ability');
  token(dead, 'C', 'courtier', 'Drunk 2');
  eq([idle(dead, 'courtier', 'B'), fx(out(dead, 'courtier', 'B').effects)], [null, ['-*:Drunk 1', '-*:Drunk 2']], 'Courtier dead: the drunkenness ends');
}

// ---------------------------------------------------------------- the Professor
{
  const g = grim(['A:po', 'B:professor', 'C:empath+', 'D:assassin+', 'E:chambermaid'], later());
  eq(idle(grim(['A:po', 'B:professor']), 'professor', 'B'), 'Not tonight.', 'Professor sleeps on the first night');
  const q = ask(g, 'professor', 'B');
  check(q?.only === 'dead' && q.optional === true, 'Professor might choose a dead player');
  eq(fx(out(g, 'professor', 'B', { B: { seatIds: ['C'] } }).effects), ['B:No Ability', 'revive C', 'C:Alive'], 'Professor: a dead Townsfolk comes back');
  eq(fx(out(g, 'professor', 'B', { B: { seatIds: ['D'] } }).effects), ['B:No Ability'], 'Professor: a dead Minion doesn’t, and the ability is used');
  eq(out(g, 'professor', 'B', { B: { seatIds: ['E'] } }).effects, [], 'Professor must choose a dead player');
  eq(out(g, 'professor', 'B').effects, [], 'Professor chooses nobody: keeps the ability');
  const sick = out(grim(['A:po', 'B:professor!', 'C:empath+'], later()), 'professor', 'B', { B: { seatIds: ['C'] } });
  eq([fx(sick.effects), fx(sick.alt?.effects)], [['B:No Ability'], ['B:No Ability', 'revive C', 'C:Alive']], 'Professor poisoned: used, nobody back (or anyway)');
  const used = grim(['A:po', 'B:professor', 'C:empath+'], later());
  token(used, 'B', 'professor', 'No Ability');
  eq(idle(used, 'professor', 'B'), 'They have used their ability.', 'Professor: once per game');
  const fool = grim(['A:po', 'B:professor', 'C:fool+'], later());
  token(fool, 'C', 'fool', 'No Ability');
  eq(fx(out(fool, 'professor', 'B', { B: { seatIds: ['C'] } }).effects), ['B:No Ability', 'revive C', 'C:Alive'], 'Professor: a once-per-game ability already used stays used');
}

// ---------------------------------------------------------------- the Minstrel
{
  const g = grim(['A:po', 'B:minstrel', 'C:empath', 'D:assassin+', 'E:chambermaid'], later({ executed: 'D' }));
  check(/Minstrel/.test(impaired(seat(g, 'C'), 'empath', g) ?? ''), 'Minstrel: after a Minion is executed, everyone is drunk');
  check(/Minstrel/.test(impaired(seat(g, 'A'), 'po', g) ?? ''), 'Minstrel: the Demon too');
  eq(impaired(seat(g, 'B'), 'minstrel', g), null, 'Minstrel: not the Minstrel');
  eq(full(g, 'chambermaid', 'E', { E: { seatIds: ['C', 'A'] } }).unreliable?.includes('Minstrel'), true, 'Minstrel: information is flagged');
  eq(kills(poKills(g, 'C').effects), [], 'Minstrel: the drunk Demon kills nobody');
  const town = grim(['A:po', 'B:minstrel', 'C:empath', 'D:monk+'], later({ executed: 'D' }));
  eq(impaired(seat(town, 'C'), 'empath', town), null, 'Minstrel: a Townsfolk executed, nothing');
  const sick = grim(['A:po', 'B:minstrel!', 'C:empath', 'D:assassin+'], later({ executed: 'D' }));
  eq(impaired(seat(sick, 'C'), 'empath', sick), null, 'Minstrel poisoned: nothing');
  token(g, 'B', 'minstrel', 'Everyone Is Drunk');
  eq(impaired(seat(g, 'B'), 'minstrel', g), null, 'Minstrel: their own reminder doesn’t make them drunk');
}

// ---------------------------------------------------------------- the Tinker
{
  const g = grim(['A:po', 'B:tinker', 'C:empath'], later());
  eq(idle(grim(['A:po', 'B:tinker']), 'tinker', 'B'), 'Not tonight.', 'Tinker: no step on the first night');
  const o = out(g, 'tinker', 'B');
  eq([o.effects, o.pickVictim], [[], true], 'Tinker: the Storyteller may kill them');
  const sick = out(grim(['A:po', 'B:tinker!', 'C:empath'], later()), 'tinker', 'B');
  eq([sick.pickVictim, sick.unreliable, kills(sick.alt?.effects)], [undefined, 'is poisoned', ['B']], 'Tinker poisoned: can’t die of it (or anyway)');
}

// ---------------------------------------------------------------- the Moonchild
{
  eq(idle(grim(['A:po', 'B:moonchild+']), 'moonchild', 'B'), 'Not tonight.', 'Moonchild: no step on the first night');
  check(/didn’t die today/.test(idle(grim(['A:po', 'B:moonchild+'], later()), 'moonchild', 'B') ?? ''), 'Moonchild: dead a while, no step');
  eq(idle(grim(['A:po', 'B:moonchild+'], later({ diedToday: ['B'] })), 'moonchild', 'B'), null, 'Moonchild died today: the step comes (dead)');
  const g = grim(['A:po', 'B:moonchild+', 'C:empath', 'D:assassin'], later());
  token(g, 'C', 'moonchild', 'Dead');
  eq(idle(g, 'moonchild', 'B'), null, 'Moonchild: a player marked, the step comes');
  eq(fx(out(g, 'moonchild', 'B').effects), ['-*:Dead', 'kill C'], 'Moonchild chose a good player: they die');
  const evil = grim(['A:po', 'B:moonchild+', 'C:empath', 'D:assassin'], later());
  token(evil, 'D', 'moonchild', 'Dead');
  eq(kills(out(evil, 'moonchild', 'B').effects), [], 'Moonchild chose an evil player: nobody dies');
  const day = out(grim(['A:po', 'B:moonchild+', 'C:empath'], later({ diedToday: ['B'] })), 'moonchild', 'B');
  eq(day.pickVictim, true, 'Moonchild: nobody marked, the Storyteller chooses');
}

// ---------------------------------------------------------------- the Goon
{
  const g = grim(['A:po', 'B:goon', 'C:empath', 'D:assassin'], later());
  const o = poKills(g, 'B');
  eq([kills(o.effects), fx(o.effects), o.tell], [[], ['A:Drunk', 'B evil'], ['B']], 'Goon: the Po is drunk, kills nobody, and the Goon turns evil');
  check(o.alt !== undefined && kills(o.alt.effects).includes('B'), 'Goon: kill anyway is offered');
  const taken = grim(['A:po', 'B:goon', 'C:sailor'], later());
  token(taken, 'C', 'goon', 'Drunk');
  eq(kills(poKills(taken, 'B').effects), ['B'], 'Goon: only the first to choose them each night');
  eq(kills(poKills(grim(['A:po', 'B:goon!', 'C:sailor'], later()), 'B').effects), ['B'], 'Goon poisoned: no drink');
  const s = out(grim(['A:po', 'B:goon~', 'C:sailor'], later()), 'sailor', 'C', { C: { seatIds: ['B'] } });
  eq([fx(s.effects), s.tell], [['C:Drunk', 'B good'], ['B']], 'Goon: the Sailor choosing them is drunk, and an evil Goon turns good');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'goon' && t === 'Drunk'), 'Goon: DRUNK comes off at dusk');
}

// ---------------------------------------------------------------- the Lunatic
{
  const g = grim(['A:po', 'B:lunatic>zombuul', 'C:empath', 'D:goon'], later());
  eq(idle(g, 'lunatic', 'B'), null, 'Lunatic wakes as the Demon they think they are');
  eq(idle(grim(['A:po', 'B:lunatic>zombuul', 'C:empath+'], later({ diedToday: ['C'] })), 'lunatic', 'B'), 'C died today, so the Zombuul doesn’t wake.', 'Lunatic as the Zombuul sleeps after a death today');
  eq(ask(g, 'lunatic', 'B')?.count, 1, 'Lunatic is asked what their Demon is asked');
  const o = out(g, 'lunatic', 'B', { B: { seatIds: ['C'] } });
  eq([o.to, fx(o.effects), kills(o.effects)], [['A'], ['C:Chosen'], []], 'Lunatic: nobody dies, the Demon is told');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'lunatic' && t === 'Chosen'), 'Lunatic: CHOSEN comes off at dusk');
  const goon = out(grim(['A:po', 'B:lunatic>po', 'C:goon~'], later()), 'lunatic', 'B', { B: { seatIds: ['C'] } });
  eq([fx(goon.effects), goon.tell], [['C:Chosen', 'B:Drunk', 'C good'], ['C']], 'Lunatic choosing the Goon: drunk, and an evil Goon turns good');
}

// ---------------------------------------------------------------- the Godfather
{
  const g = grim(['A:po', 'B:godfather', 'C:goon', 'D:tinker', 'E:empath']);
  const o = out(g, 'godfather', 'B');
  eq([o.to, [...o.panels[0].roleIds].sort()], [['B'], ['goon', 'tinker']], 'Godfather learns the Outsiders in play');
  check(o.alt !== undefined && !o.alt.panels[0].roleIds.includes('goon'), 'Godfather: other Outsiders as the false answer');
  const n = grim(['A:po', 'B:godfather', 'C:goon', 'D:tinker+', 'E:empath'], later());
  eq(idle(n, 'godfather', 'B'), 'No Outsider died today.', 'Godfather: no Outsider died today, no step');
  const died = { ...n, diedToday: ['D'] };
  eq(idle(died, 'godfather', 'B'), null, 'Godfather: an Outsider died today');
  eq(kills(out(died, 'godfather', 'B', { B: { seatIds: ['E'] } }).effects), ['E'], 'Godfather kills');
  const sick = out(grim(['A:po', 'B:godfather!', 'D:tinker+', 'E:empath'], later({ diedToday: ['D'] })), 'godfather', 'B', { B: { seatIds: ['E'] } });
  eq([kills(sick.effects), kills(sick.alt?.effects)], [[], ['E']], 'Godfather poisoned: nobody dies (or anyway)');
}

// ---------------------------------------------------------------- the Devil's Advocate
{
  const g = grim(['A:po', 'B:devilsadvocate', 'C:empath', 'D:chambermaid+'], later());
  eq([idle(grim(['A:po', 'B:devilsadvocate']), 'devilsadvocate', 'B'), idle(g, 'devilsadvocate', 'B')], [null, null], 'Devil’s Advocate wakes every night');
  eq(ask(g, 'devilsadvocate', 'B')?.only, 'alive', 'Devil’s Advocate chooses a living player');
  eq(fx(out(g, 'devilsadvocate', 'B', { B: { seatIds: ['C'] } }).effects), ['C:Survives Execution'], 'Devil’s Advocate protects');
  eq(out(g, 'devilsadvocate', 'B', { B: { seatIds: ['D'] } }).effects, [], 'Devil’s Advocate: not a dead player');
  const again = grim(['A:po', 'B:devilsadvocate', 'C:empath'], later());
  token(again, 'C', 'devilsadvocate', 'Survives Execution');
  eq(out(again, 'devilsadvocate', 'B', { B: { seatIds: ['C'] } }).effects, [], 'Devil’s Advocate: not last night’s player');
  const sick = out(grim(['A:po', 'B:devilsadvocate!', 'C:empath'], later()), 'devilsadvocate', 'B', { B: { seatIds: ['C'] } });
  eq([fx(sick.effects), fx(sick.alt?.effects)], [['-*:Survives Execution'], ['C:Survives Execution']], 'Devil’s Advocate poisoned: nobody protected (or anyway)');
  const dead = grim(['A:po', 'B:devilsadvocate+', 'C:empath'], later());
  eq(idle(dead, 'devilsadvocate', 'B'), 'B is dead.', 'Devil’s Advocate dead: no step');
  token(dead, 'C', 'devilsadvocate', 'Survives Execution');
  eq([idle(dead, 'devilsadvocate', 'B'), ask(dead, 'devilsadvocate', 'B'), fx(out(dead, 'devilsadvocate', 'B').effects)], [null, null, ['-*:Survives Execution']], 'Devil’s Advocate dead: the protection comes off');
}

// ---------------------------------------------------------------- the Assassin
{
  const g = grim(['A:po', 'B:assassin', 'C:sailor', 'D:fool', 'E:empath'], later());
  eq(idle(grim(['A:po', 'B:assassin']), 'assassin', 'B'), 'Not tonight.', 'Assassin sleeps on the first night');
  eq(ask(g, 'assassin', 'B')?.optional, true, 'Assassin might choose a player');
  eq(fx(out(g, 'assassin', 'B', { B: { seatIds: ['C'] } }).effects), ['B:No Ability', 'kill C'], 'Assassin kills the Sailor, who couldn’t die');
  eq(fx(out(g, 'assassin', 'B', { B: { seatIds: ['D'] } }).effects), ['B:No Ability', 'kill D'], 'Assassin kills the Fool, without using the Fool’s ability');
  const safe = grim(['A:po', 'B:assassin', 'C:empath', 'D:innkeeper'], later());
  token(safe, 'C', 'innkeeper', 'Safe');
  eq(kills(out(safe, 'assassin', 'B', { B: { seatIds: ['C'] } }).effects), ['C'], 'Assassin: the Innkeeper’s SAFE doesn’t help');
  eq(out(g, 'assassin', 'B').effects, [], 'Assassin chooses nobody: keeps the ability');
  const sick = out(grim(['A:po', 'B:assassin!', 'C:empath'], later()), 'assassin', 'B', { B: { seatIds: ['C'] } });
  eq([fx(sick.effects), fx(sick.alt?.effects)], [['B:No Ability'], ['B:No Ability', 'kill C']], 'Assassin poisoned: used, nobody dies (or anyway)');
  const used = grim(['A:po', 'B:assassin', 'C:empath'], later());
  token(used, 'B', 'assassin', 'No Ability');
  eq(idle(used, 'assassin', 'B'), 'They have used their ability.', 'Assassin: once per game');
}

// ---------------------------------------------------------------- the Pukka
{
  const g = grim(['A:pukka', 'B:empath', 'C:chambermaid', 'D:assassin']);
  eq(idle(g, 'pukka', 'A'), null, 'Pukka wakes on the first night');
  eq(fx(out(g, 'pukka', 'A', { A: { seatIds: ['B'] } }).effects), ['B:Poisoned'], 'Pukka poisons');
  const n = grim(['A:pukka', 'B:empath', 'C:chambermaid', 'D:assassin'], later());
  token(n, 'B', 'pukka', 'Poisoned');
  eq(impaired(seat(n, 'B'), 'empath', n), 'is poisoned', 'Pukka’s poison poisons');
  eq(fx(out(n, 'pukka', 'A', { A: { seatIds: ['C'] } }).effects), ['kill B', '-B:Poisoned', 'C:Poisoned'], 'Pukka: last night’s player dies then is healthy; the new one is poisoned');
  const sick = grim(['A:pukka!', 'B:empath', 'C:chambermaid'], later());
  token(sick, 'B', 'pukka', 'Poisoned');
  const s = out(sick, 'pukka', 'A', { A: { seatIds: ['C'] } });
  eq([s.effects, s.unreliable, fx(s.alt?.effects)], [[], 'is poisoned', ['kill B', '-B:Poisoned', 'C:Poisoned']], 'Pukka poisoned: nothing (or anyway)');
  const monk = grim(['A:pukka', 'B:empath', 'C:monk'], later());
  token(monk, 'B', 'pukka', 'Poisoned');
  token(monk, 'B', 'monk', 'Safe');
  eq(kills(out(monk, 'pukka', 'A', { A: { seatIds: ['C'] } }).effects), [], 'Pukka: the Monk’s SAFE stops the poison’s death');
  const gm = grim(['A:pukka', 'B:empath', 'C:grandmother'], later());
  token(gm, 'B', 'pukka', 'Poisoned');
  token(gm, 'B', 'grandmother', 'Grandchild');
  eq(kills(out(gm, 'pukka', 'A', { A: { seatIds: ['C'] } }).effects), ['B', 'C'], 'Pukka: the grandchild’s death takes the Grandmother');
}

// ---------------------------------------------------------------- the Shabaloth
{
  const g = grim(['A:shabaloth', 'B:empath', 'C:chambermaid', 'D:assassin', 'E:sailor'], later());
  eq(idle(grim(['A:shabaloth', 'B:empath']), 'shabaloth', 'A'), 'Not tonight.', 'Shabaloth sleeps on the first night');
  eq(ask(g, 'shabaloth', 'A')?.count, 2, 'Shabaloth chooses 2 players');
  const o = out(g, 'shabaloth', 'A', { A: { seatIds: ['B', 'C'] } });
  eq(fx(o.effects), ['-*:Dead', 'B:Dead', 'C:Dead', 'kill B', 'kill C'], 'Shabaloth kills both, marking them');
  eq(o.alt, undefined, 'Shabaloth: nobody to regurgitate, nothing else offered');
  eq(kills(out(g, 'shabaloth', 'A', { A: { seatIds: ['B', 'E'] } }).effects), ['B'], 'Shabaloth: the Sailor can’t die');
  const back = grim(['A:shabaloth', 'B:empath+', 'C:chambermaid', 'D:assassin', 'E:sailor'], later());
  token(back, 'B', 'shabaloth', 'Dead');
  const r = out(back, 'shabaloth', 'A', { A: { seatIds: ['C', 'D'] } });
  check(has(r.notes, /regurgitate/) && fx(r.alt?.effects).includes('revive B') && fx(r.alt?.effects).includes('B:Alive'), 'Shabaloth: last night’s dead may be regurgitated (offered)');
  const sick = out(grim(['A:shabaloth!', 'B:empath', 'C:chambermaid'], later()), 'shabaloth', 'A', { A: { seatIds: ['B', 'C'] } });
  eq([kills(sick.effects), kills(sick.alt?.effects), sick.unreliable], [[], ['B', 'C'], 'is poisoned'], 'Shabaloth poisoned: nobody dies (or anyway)');
}

// ---------------------------------------------------------------- the Po
{
  const g = grim(['A:po', 'B:empath', 'C:chambermaid', 'D:assassin', 'E:monk'], later());
  eq(idle(grim(['A:po', 'B:empath']), 'po', 'A'), 'Not tonight.', 'Po sleeps on the first night');
  const q = ask(g, 'po', 'A');
  check(q?.count === 1 && q.optional === true, 'Po may choose a player');
  eq(kills(poKills(g, 'B').effects), ['B'], 'Po kills');
  eq(fx(out(g, 'po', 'A', {}).effects), ['A:3 Attacks'], 'Po chooses no-one: 3 next time');
  const charged = grim(['A:po', 'B:empath', 'C:chambermaid', 'D:assassin', 'E:monk'], later());
  token(charged, 'A', 'po', '3 Attacks');
  eq(ask(charged, 'po', 'A')?.count, 3, 'Po charged chooses 3');
  eq(fx(out(charged, 'po', 'A', { A: { seatIds: ['B', 'C', 'E'] } }).effects), ['-A:3 Attacks', 'kill B', 'kill C', 'kill E'], 'Po kills 3');
  const sick = grim(['A:po!', 'B:empath', 'C:chambermaid'], later());
  eq([kills(poKills(sick, 'B').effects), kills(poKills(sick, 'B').alt?.effects)], [[], ['B']], 'Po poisoned: nobody dies (or anyway)');
  eq(fx(out(sick, 'po', 'A', {}).effects), ['A:3 Attacks'], 'Po poisoned choosing no-one still charges');
  const gch = grim(['A:po', 'B:goon', 'C:empath', 'D:assassin', 'E:monk'], later());
  token(gch, 'A', 'po', '3 Attacks');
  const goon = out(gch, 'po', 'A', { A: { seatIds: ['C', 'B', 'E'] } });
  eq([kills(goon.effects), fx(goon.effects).includes('A:Drunk')], [['C'], true], 'Po’s 3 kills stop at the Goon: those chosen before still die');
}

// ---------------------------------------------------------------- the Zombuul
{
  const g = grim(['A:zombuul', 'B:empath', 'C:chambermaid', 'D:assassin'], later());
  eq(idle(grim(['A:zombuul', 'B:empath']), 'zombuul', 'A'), 'Not tonight.', 'Zombuul sleeps on the first night');
  eq(idle(g, 'zombuul', 'A'), null, 'Zombuul: nobody died today, it wakes');
  eq(idle(grim(['A:zombuul', 'B:empath+'], later({ diedToday: ['B'] })), 'zombuul', 'A'), 'B died today, so the Zombuul doesn’t wake.', 'Zombuul: someone died today, no step');
  eq(idle(grim(['A:zombuul', 'B:empath+'], later({ diedToday: ['B'], diedTonight: ['B'] })), 'zombuul', 'A'), null, 'Zombuul: deaths tonight don’t count');
  eq(idle(grim(['A:zombuul+', 'B:empath'], later()), 'zombuul', 'A'), null, 'Zombuul registering as dead still wakes');
  eq(kills(out(g, 'zombuul', 'A', { A: { seatIds: ['B'] } }).effects), ['B'], 'Zombuul kills');
  const gf = out(grim(['A:zombuul', 'B:godfather', 'C:tinker+'], later({ diedToday: ['C'] })), 'godfather', 'B', { B: { seatIds: ['A'] } });
  check(fx(gf.effects).join() === 'kill A,A:Dead' && has(gf.notes, /lives on/), 'Zombuul’s first death: it lives on, registering as dead (DEAD reminder)');
  const sick = out(grim(['A:zombuul!', 'B:godfather', 'C:tinker+'], later({ diedToday: ['C'] })), 'godfather', 'B', { B: { seatIds: ['A'] } });
  check(has(sick.notes, /really dies/), 'Zombuul poisoned: it really dies');
}

// ---------------------------------------------------------------- nothing in play: information isn't flagged
{
  const g = grim(['A:po', 'B:chambermaid', 'C:empath', 'D:soldier'], later());
  eq(full(g, 'chambermaid', 'B', { B: { seatIds: ['C', 'D'] } }).unreliable, undefined, 'Chambermaid sober: not flagged');
}

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
