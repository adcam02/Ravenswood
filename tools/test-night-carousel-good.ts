// Checks the automated night's Carousel Townsfolk and Outsiders (src/night/roles/carousel-good.ts): what each is asked,
// what should follow, the false answer, drunk or poisoned holders and the hooks that reach other characters.
// Run with: node --experimental-strip-types tools/test-night-carousel-good.ts
import { readFileSync } from 'node:fs';
import {
  idleWhy,
  impaired,
  killOutcome,
  NIGHT_ROLES,
  NIGHTLY_TOKENS,
  nightOutcome,
  protectedFrom,
  type Choice,
  type Grim,
  type NightEffect,
  type NightOutcome,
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

// Every character's team and name, from the game's own data.
const ROLES = JSON.parse(readFileSync(new URL('../src/data/roles.json', import.meta.url), 'utf8')) as { id: string; name: string; team: string }[];
const TEAM = Object.fromEntries(ROLES.map((r) => [r.id, r.team]));
const CORE = new Set(['townsfolk', 'outsider', 'minion', 'demon']);
const SCRIPT_IDS = [
  'steward', 'knight', 'noble', 'shugenja', 'pixie', 'bountyhunter', 'highpriestess', 'balloonist', 'general', 'preacher', 'villageidiot', 'king',
  'cultleader', 'acrobat', 'lycanthrope', 'engineer', 'nightwatchman', 'huntsman', 'princess', 'alchemist', 'amnesiac', 'farmer', 'choirboy',
  'banshee', 'poppygrower', 'magician', 'cannibal', 'chef', 'empath', 'monk', 'soldier', 'mayor', 'fisherman', 'investigator', 'washerwoman',
  'hatter', 'ogre', 'plaguedoctor', 'damsel', 'snitch', 'hermit', 'drunk', 'recluse', 'saint', 'lunatic',
  'poisoner', 'spy', 'scarletwoman', 'baron', 'widow', 'summoner', 'vizier',
  'imp', 'pukka', 'legion', 'nodashii', 'vortox',
];
const script = SCRIPT_IDS.map((id) => {
  const r = ROLES.find((x) => x.id === id)!;
  return { id, team: r.team as NonNullable<NSeat['team']>, name: r.name };
});

/**
 * A circle from "name:role" (optionally "name:role>shown", "+" dead, "!" poisoned, "*" the other alignment), clockwise.
 * Everyone evil is a Minion or Demon unless "*".
 */
function grim(spec: string[], o: Partial<Grim> = {}): Grim {
  const seats = spec.map((x) => {
    const [name, rest] = x.split(':');
    const [roleId, shown] = rest.replace(/[+!*]/g, '').split('>');
    const t = TEAM[roleId];
    const team = t && CORE.has(t) ? (t as NSeat['team']) : null;
    const evil = team === 'minion' || team === 'demon';
    return {
      id: name,
      name,
      roleId,
      shownRoleId: shown ?? null,
      team,
      evil: rest.includes('*') ? !evil : evil,
      dead: rest.includes('+'),
      reminders: rest.includes('!') ? [{ roleId: 'poisoner', text: 'Poisoned' }] : [],
    } satisfies NSeat;
  });
  return { seats, night: 1, first: true, script, executed: null, diedToday: [], diedTonight: [], ...o };
}
const night = (n: number, o: Partial<Grim> = {}): Partial<Grim> => ({ night: n, first: n === 1, ...o });
const seeded = (n = 1) => () => {
  n = (n * 16807) % 2147483647;
  return n / 2147483647;
};
const seat = (g: Grim, id: string) => g.seats.find((s) => s.id === id)!;
const tok = (g: Grim, id: string, roleId: string, text: string) => void seat(g, id).reminders.push({ roleId, text });
const out = (g: Grim, role: string, holder: string, choices: Record<string, Choice> = {}, r = seeded()): NightOutcome => NIGHT_ROLES[role].outcome!(g, seat(g, holder), choices, r);
const full = (g: Grim, role: string, holder: string, choices: Record<string, Choice> = {}, r = seeded()): NightOutcome => nightOutcome(role, g, seat(g, holder), choices, r);
const idle = (g: Grim, role: string, holder: string) => idleWhy(g, role, seat(g, holder));
const ask = (g: Grim, role: string, holder: string, asker = holder) => NIGHT_ROLES[role].ask?.(g, seat(g, asker), seat(g, holder)) ?? null;
const tokens = (effects: NightEffect[]) => effects.filter((e) => e.k === 'token').map((e) => (e.k === 'token' ? `${e.seatId}:${e.text}` : ''));
const kills = (effects: NightEffect[]) => effects.filter((e) => e.k === 'kill').map((e) => (e.k === 'kill' ? e.seatId : ''));
const has = (o: NightOutcome, re: RegExp) => o.notes.some((n) => re.test(n));
const isEvil = (g: Grim, id: string) => seat(g, id).evil;
const many = (n: number, fn: (r: () => number) => void) => {
  for (let i = 1; i <= n; i++) fn(seeded(i * 7919));
};

// ---------------------------------------------------------------- the Steward
{
  const g = grim(['A:imp', 'B:steward', 'C:chef', 'D:poisoner', 'E:empath']);
  eq(idle(g, 'steward', 'B'), null, 'Steward wakes on the first night');
  check(idle(grim(['A:imp', 'B:steward'], night(2)), 'steward', 'B') !== null, 'but not after');
  many(10, (r) => {
    const o = out(g, 'steward', 'B', {}, r);
    const shown = o.panels[0].seatIds[0];
    check(o.to[0] === 'B' && !isEvil(g, shown) && shown !== 'B', 'Steward is shown one good player (not themselves)');
    eq(tokens(o.effects), [`${shown}:Know`], 'KNOW goes on them');
    check(isEvil(g, o.alt!.panels[0].seatIds[0]), 'the false answer is an evil player');
  });
  const sick = grim(['A:imp', 'B:steward!', 'C:chef', 'D:poisoner']);
  check(Boolean(full(sick, 'steward', 'B').unreliable), 'a poisoned Steward’s info is flagged');
  check(has(out(grim(['A:imp', 'B:steward', 'C:recluse', 'D:chef']), 'steward', 'B'), /Recluse/), 'a Recluse is noted (might register as evil)');
  const paw = grim(['A:imp', 'B:steward', 'C:chef', 'D:lycanthrope']);
  tok(paw, 'C', 'lycanthrope', 'Faux Paw');
  many(5, (r) => check(out(paw, 'steward', 'B', {}, r).panels[0].seatIds[0] === 'D', 'the Faux Paw player registers as evil, so isn’t shown as good'));
}

// ---------------------------------------------------------------- the Knight
{
  const g = grim(['A:imp', 'B:knight', 'C:chef', 'D:poisoner', 'E:empath']);
  many(10, (r) => {
    const o = out(g, 'knight', 'B', {}, r);
    eq(o.panels[0].seatIds.length, 2, 'Knight is shown 2 players');
    check(!o.panels[0].seatIds.includes('A') && !o.panels[0].seatIds.includes('B'), 'neither is the Demon (nor the Knight)');
    eq(tokens(o.effects).length, 2, 'two KNOW tokens');
    check(o.alt!.panels[0].seatIds.includes('A'), 'the false answer includes the Demon');
  });
  check(has(out(grim(['A:imp', 'B:knight', 'C:recluse', 'D:chef']), 'knight', 'B'), /Recluse.*Demon/), 'a Recluse might register as the Demon');
  check(Boolean(full(grim(['A:imp', 'B:knight!', 'C:chef', 'D:empath']), 'knight', 'B').unreliable), 'poisoned Knight flagged');
}

// ---------------------------------------------------------------- the Noble
{
  const g = grim(['A:imp', 'B:noble', 'C:chef', 'D:poisoner', 'E:empath', 'F:monk']);
  many(10, (r) => {
    const o = out(g, 'noble', 'B', {}, r);
    const s = o.panels[0].seatIds;
    eq([s.length, s.filter((id) => isEvil(g, id)).length], [3, 1], 'Noble is shown 3 players, exactly 1 evil');
    const w = o.alt!.panels[0].seatIds;
    check(w.length === 3 && w.filter((id) => isEvil(g, id)).length !== 1, 'the false answer has 0 or 2 evil');
  });
  eq(out(grim(['A:imp', 'B:noble', 'C:chef']), 'noble', 'B').panels.length, 0, 'too few players: nothing to show');
}

// ---------------------------------------------------------------- the Shugenja
{
  const g = grim(['A:shugenja', 'B:chef', 'C:imp', 'D:empath', 'E:monk', 'F:mayor', 'G:soldier']);
  const o = out(g, 'shugenja', 'A');
  eq([o.panels[0].signs, o.alt!.panels[0].signs], [['clockwise'], ['anticlockwise']], 'the Demon 2 seats clockwise: clockwise (false: anticlockwise)');
  const acw = grim(['A:shugenja', 'B:chef', 'C:empath', 'D:monk', 'E:mayor', 'F:poisoner', 'G:soldier', 'H:imp']);
  eq(out(acw, 'shugenja', 'A').panels[0].signs, ['anticlockwise'], 'the nearest evil 1 seat anticlockwise');
  const tie = grim(['A:shugenja', 'B:imp', 'C:chef', 'D:poisoner']);
  check(has(out(tie, 'shugenja', 'A'), /either answer is true/), 'equidistant: arbitrary');
  check(Boolean(full(grim(['A:shugenja!', 'B:imp', 'C:chef', 'D:monk']), 'shugenja', 'A').unreliable), 'poisoned Shugenja flagged');
}

// ---------------------------------------------------------------- the Pixie
{
  const g = grim(['A:imp', 'B:pixie', 'C:chef', 'D:poisoner', 'E:empath']);
  const o = out(g, 'pixie', 'B');
  check(['chef', 'empath'].includes(o.panels[0].roleIds[0]), 'Pixie learns an in-play Townsfolk');
  const mad = o.effects[0].k === 'token' ? o.effects[0].seatId : '';
  eq(tokens(o.effects), [`${mad}:Mad`], 'MAD goes on that player');
  check(!['chef', 'empath', 'pixie'].includes(o.alt!.panels[0].roleIds[0]), 'the false answer is a Townsfolk not in play');
  tok(g, 'C', 'pixie', 'Mad');
  const k = killOutcome(grim(['A:imp', 'B:pixie', 'C:chef'], night(2)), seat(g, 'A'), 'imp', ['C'], true);
  check(!has(k, /MAD/), '(a fresh grim has no MAD)');
  const g2 = grim(['A:imp', 'B:pixie', 'C:chef'], night(2));
  tok(g2, 'C', 'pixie', 'Mad');
  check(has(killOutcome(g2, seat(g2, 'A'), 'imp', ['C'], true), /Pixie’s MAD player/), 'the MAD player killed: the Pixie may gain their ability');
  const g3 = grim(['A:imp', 'B:pixie!', 'C:chef'], night(2));
  tok(g3, 'C', 'pixie', 'Mad');
  check(!has(killOutcome(g3, seat(g3, 'A'), 'imp', ['C'], true), /Pixie’s MAD/), 'not if the Pixie is poisoned');
}

// ---------------------------------------------------------------- the Bounty Hunter
{
  const g = grim(['A:imp', 'B:bountyhunter', 'C:chef*', 'D:poisoner', 'E:empath']);
  const o = out(g, 'bountyhunter', 'B');
  const t = o.panels[0].seatIds[0];
  check(isEvil(g, t) && tokens(o.effects)[0] === `${t}:Know`, 'Bounty Hunter starts knowing 1 evil player (KNOW on them)');
  check(has(o, /C is the evil Townsfolk/), 'the evil Townsfolk is noted');
  check(!isEvil(g, o.alt!.panels[0].seatIds[0]), 'the false answer is good');
  check(has(out(grim(['A:imp', 'B:bountyhunter', 'C:chef']), 'bountyhunter', 'B'), /none is/), 'no evil Townsfolk yet: the Storyteller is told to make one');

  const n2 = grim(['A:imp', 'B:bountyhunter', 'C:chef', 'D:poisoner+', 'E:scarletwoman'], night(2, { diedToday: ['D'] }));
  tok(n2, 'D', 'bountyhunter', 'Know');
  eq(idle(n2, 'bountyhunter', 'B'), null, 'the known player died today: they learn another');
  const n2o = out(n2, 'bountyhunter', 'B');
  eq(n2o.panels[0].seatIds[0] !== 'D' && isEvil(n2, n2o.panels[0].seatIds[0]), true, 'a different evil player');
  const alive = grim(['A:imp', 'B:bountyhunter', 'C:chef', 'D:poisoner'], night(2));
  tok(alive, 'D', 'bountyhunter', 'Know');
  check(/alive/.test(idle(alive, 'bountyhunter', 'B') ?? ''), 'the known player alive: no wake');
  const old = grim(['A:imp', 'B:bountyhunter', 'C:chef', 'D:poisoner+'], night(3));
  tok(old, 'D', 'bountyhunter', 'Know');
  check(idle(old, 'bountyhunter', 'B') !== null, 'died before today: already done');
  check(NIGHT_ROLES.bountyhunter.late === true, 'asked late (the known player might die tonight)');
}

// ---------------------------------------------------------------- the High Priestess, Balloonist, General
{
  const g = grim(['A:imp', 'B:highpriestess', 'C:chef', 'D:poisoner'], night(2));
  const o = out(g, 'highpriestess', 'B');
  check(o.panels[0].seatIds.length === 1 && o.alt!.panels[0].seatIds[0] !== o.panels[0].seatIds[0] && has(o, /Your call/), 'High Priestess: the Storyteller’s choice, with another to give instead');
  eq(idle(g, 'highpriestess', 'B'), null, 'each night');

  const b = grim(['A:imp', 'B:balloonist', 'C:chef', 'D:poisoner', 'E:recluse'], night(2));
  tok(b, 'C', 'balloonist', 'Know');
  many(8, (r) => {
    const x = out(b, 'balloonist', 'B', {}, r);
    const shown = seat(b, x.panels[0].seatIds[0]);
    check(shown.team !== 'townsfolk', 'Balloonist: a different character type than last night');
    eq(tokens(x.effects), [`${shown.id}:Know`], 'KNOW moves to them');
  });
  const first = out(grim(['A:imp', 'B:balloonist', 'C:chef']), 'balloonist', 'B');
  check(first.panels[0].seatIds.length === 1, 'first night: anyone');

  eq(out(grim(['A:imp', 'B:general', 'C:chef']), 'general', 'B').panels[0].text !== '', true, 'General, first night: neither (in words)');
  eq(out(grim(['A:imp+', 'B:general', 'C:chef', 'D:monk'], night(3)), 'general', 'B').panels[0].signs, ['good'], 'the Demon dead: good is winning');
  const gen = out(grim(['A:imp', 'B:general', 'C:chef'], night(3)), 'general', 'B');
  check(has(gen, /Your judgement/) && Boolean(gen.alt), 'the Storyteller’s judgement, with another answer');
}

// ---------------------------------------------------------------- the Village Idiot
{
  const g = grim(['A:imp', 'B:villageidiot', 'C:chef', 'D:poisoner']);
  eq(ask(g, 'villageidiot', 'B')?.kind, 'players', 'Village Idiot chooses a player');
  const o = out(g, 'villageidiot', 'B', { B: { seatIds: ['A'] } });
  eq([o.panels[0].signs, o.alt!.panels[0].signs], [['evil'], ['good']], 'the Demon: evil (false: good)');
  eq(out(g, 'villageidiot', 'B', { B: { seatIds: ['C'] } }).panels[0].signs, ['good'], 'the Chef: good');
  const two = grim(['A:imp', 'B:villageidiot', 'C:chef', 'D:villageidiot']);
  const d = out(two, 'villageidiot', 'D', { D: { seatIds: ['A'] } });
  eq([tokens(d.effects), Boolean(d.unreliable)], [['D:Drunk'], true], 'two Village Idiots: one of them is drunk');
  eq(Boolean(out(two, 'villageidiot', 'B', { B: { seatIds: ['A'] } }).unreliable), false, 'the other is sober');
  check(has(out(grim(['A:imp', 'B:villageidiot', 'C:spy']), 'villageidiot', 'B', { B: { seatIds: ['C'] } }), /Spy.*good/), 'a Spy might register as good');
}

// ---------------------------------------------------------------- the King and the Choirboy
{
  const g = grim(['A:imp', 'B:king', 'C:chef', 'D:poisoner']);
  eq([idle(g, 'king', 'B'), NIGHT_ROLES.king.informs!(g, seat(g, 'B'))], [null, ['A']], 'first night: the Demon learns the King');
  const o = out(g, 'king', 'B');
  eq([o.to, o.panels[0].card, o.panels[0].roleIds, o.panels[0].seatIds], [['A'], 'thisPlayerIs', ['king'], ['B']], 'the Demon is shown "this player is the King"');
  const drunkKing = grim(['A:imp', 'B:drunk>king', 'C:chef']);
  const dk = out(drunkKing, 'king', 'B');
  check(Boolean(dk.unreliable) && dk.panels.length === 0 && dk.alt!.panels.length === 1, 'a Drunk who thinks they’re the King: the Demon isn’t told (unless the Storyteller says)');
  const few = grim(['A:imp', 'B:king', 'C:chef+', 'D:poisoner', 'E:monk'], night(2));
  check(/outnumber/.test(idle(few, 'king', 'B') ?? ''), 'fewer dead than living: no wake');
  const lots = grim(['A:imp', 'B:king', 'C:chef+', 'D:poisoner+'], night(3));
  eq(idle(lots, 'king', 'B'), null, 'dead equal the living: the King learns');
  const k = out(lots, 'king', 'B');
  eq(k.panels[0].roleIds, ['imp'], 'an alive character (the only other one alive)');
  check(!['imp', 'king'].includes(k.alt!.panels[0].roleIds[0]), 'false: a character not alive');

  const c = grim(['A:imp', 'B:king+', 'C:choirboy', 'D:poisoner'], night(2, { demonKills: ['B'], diedTonight: ['B'] }));
  eq(idle(c, 'choirboy', 'C'), null, 'the Demon killed the King: the Choirboy wakes');
  const co = out(c, 'choirboy', 'C');
  check(co.panels[0].seatIds[0] === 'A' && co.alt!.panels[0].seatIds[0] !== 'A', 'learns the Demon (false: someone else)');
  check(idle(grim(['A:imp', 'B:king+', 'C:choirboy'], night(2, { diedTonight: ['B'] })), 'choirboy', 'C') !== null, 'the King died some other way: no wake');
  check(NIGHT_ROLES.choirboy.late === true, 'Choirboy asked late');
}

// ---------------------------------------------------------------- the Preacher
{
  const g = grim(['A:imp', 'B:preacher', 'C:chef', 'D:poisoner'], night(2));
  const o = out(g, 'preacher', 'B', { B: { seatIds: ['D'] } });
  eq([o.to, o.panels[0].card, tokens(o.effects)], [['D'], 'selectedYou', ['D:No Ability']], 'a Minion chosen: they learn it, and NO ABILITY goes on');
  tok(g, 'D', 'preacher', 'No Ability');
  check(/Preacher/.test(impaired(seat(g, 'D'), 'poisoner', g) ?? ''), 'the chosen Minion has no ability');
  const deadP = grim(['A:imp', 'B:preacher+', 'C:chef', 'D:poisoner'], night(3));
  tok(deadP, 'D', 'preacher', 'No Ability');
  eq(impaired(seat(deadP, 'D'), 'poisoner', deadP), null, 'the Preacher dead: the ability comes back');
  const n = out(g, 'preacher', 'B', { B: { seatIds: ['C'] } });
  eq([n.to, n.effects], [[], []], 'not a Minion: nothing happens');
  const sick = grim(['A:imp', 'B:preacher!', 'C:chef', 'D:poisoner'], night(2));
  const p = out(sick, 'preacher', 'B', { B: { seatIds: ['D'] } });
  eq([p.effects, p.panels, tokens(p.alt!.effects), Boolean(p.unreliable)], [[], [], ['D:No Ability'], true], 'a poisoned Preacher: nothing (or anyway)');
}

// ---------------------------------------------------------------- the Cult Leader
{
  const g = grim(['A:imp', 'B:cultleader', 'C:poisoner', 'D:chef'], night(2));
  const o = out(g, 'cultleader', 'B');
  eq([o.effects, o.panels[0].signs], [[{ k: 'align', seatId: 'B', evil: true }], ['evil']], 'both neighbours evil: they turn evil, and learn it');
  eq(out(grim(['A:chef', 'B:cultleader', 'C:empath', 'D:imp']), 'cultleader', 'B').effects, [], 'both good: they stay good');
  const mix = out(grim(['A:imp', 'B:cultleader', 'C:chef']), 'cultleader', 'B');
  check(mix.effects.length === 0 && mix.alt?.effects[0]?.k === 'align' && has(mix, /your choice/), 'one each way: the Storyteller’s choice');
  const sick = out(grim(['A:imp', 'B:cultleader!', 'C:poisoner', 'D:chef']), 'cultleader', 'B');
  check(sick.effects.length === 0 && Boolean(sick.unreliable) && sick.alt?.effects[0]?.k === 'align', 'poisoned: they stay as they are');
  const skip = grim(['A:imp', 'B:cultleader', 'C:chef+', 'D:poisoner']);
  eq(out(skip, 'cultleader', 'B').effects, [{ k: 'align', seatId: 'B', evil: true }], 'dead neighbours are skipped (alive neighbours)');
}

// ---------------------------------------------------------------- the Acrobat
{
  check(idle(grim(['A:imp', 'B:acrobat']), 'acrobat', 'B') !== null, 'Acrobat: not the first night');
  const g = grim(['A:imp', 'B:acrobat', 'C:chef!', 'D:empath'], night(2));
  eq(ask(g, 'acrobat', 'B')?.kind, 'players', 'chooses a player');
  const o = out(g, 'acrobat', 'B', { B: { seatIds: ['C'] } });
  eq([tokens(o.effects), kills(o.effects)], [['C:Chosen'], ['B']], 'the chosen player is poisoned: the Acrobat dies');
  const ok = out(g, 'acrobat', 'B', { B: { seatIds: ['D'] } });
  eq([kills(ok.effects), ok.pickVictim], [[], true], 'sober for now: nobody yet (the Storyteller may still pick)');
  eq(kills(out(grim(['A:imp', 'B:acrobat', 'C:drunk'], night(2)), 'acrobat', 'B', { B: { seatIds: ['C'] } }).effects), ['B'], 'the Drunk counts as drunk');
  const sick = out(grim(['A:imp', 'B:acrobat!', 'C:chef!'], night(2)), 'acrobat', 'B', { B: { seatIds: ['C'] } });
  eq([kills(sick.effects), kills(sick.alt!.effects)], [[], ['B']], 'a poisoned Acrobat doesn’t die of it');
  const nd = grim(['A:imp', 'B:acrobat', 'E:empath', 'C:chef', 'D:nodashii', 'F:monk'], night(2));
  eq(kills(out(nd, 'acrobat', 'B', { B: { seatIds: ['C'] } }).effects), ['B'], 'poisoned by the No Dashii (no token) counts');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'acrobat' && t === 'Chosen'), 'CHOSEN comes off at the next dusk');
}

// ---------------------------------------------------------------- the Lycanthrope
{
  const g = grim(['A:imp', 'B:lycanthrope', 'C:chef', 'D:poisoner', 'E:empath'], night(2));
  tok(g, 'E', 'lycanthrope', 'Faux Paw');
  eq(ask(g, 'lycanthrope', 'B')?.only, 'alive', 'chooses an alive player');
  const o = out(g, 'lycanthrope', 'B', { B: { seatIds: ['C'] } });
  eq([kills(o.effects), tokens(o.effects)], [['C'], ['C:Dead']], 'a good player: they die (DEAD on them)');
  tok(g, 'C', 'lycanthrope', 'Dead');
  check(protectedFrom(g, seat(g, 'D'), { by: 'imp', demon: true, night: true }) !== null, 'and the Demon doesn’t kill tonight');
  eq(protectedFrom(g, seat(g, 'D'), { by: 'gossip', demon: false, night: true }), null, 'other kills still happen');
  const g2 = grim(['A:imp', 'B:lycanthrope', 'C:chef', 'D:poisoner', 'E:empath'], night(2));
  tok(g2, 'E', 'lycanthrope', 'Faux Paw');
  eq(kills(out(g2, 'lycanthrope', 'B', { B: { seatIds: ['D'] } }).effects), [], 'an evil player: nothing happens');
  const paw = out(g2, 'lycanthrope', 'B', { B: { seatIds: ['E'] } });
  check(kills(paw.effects).length === 0 && has(paw, /Faux Paw/), 'the Faux Paw player registers as evil: nothing happens');
  const sold = out(grim(['A:imp', 'B:lycanthrope', 'C:soldier'], night(2)), 'lycanthrope', 'B', { B: { seatIds: ['C'] } });
  eq(kills(sold.effects), ['C'], 'the Soldier only stops the Demon');
  const sick = out(grim(['A:imp', 'B:lycanthrope!', 'C:chef'], night(2)), 'lycanthrope', 'B', { B: { seatIds: ['C'] } });
  eq([kills(sick.effects), kills(sick.alt!.effects), tokens(sick.alt!.effects)], [[], ['C'], ['C:Dead']], 'poisoned: nobody dies (or anyway)');
  const rec = out(grim(['A:imp', 'B:lycanthrope', 'C:recluse'], night(2)), 'lycanthrope', 'B', { B: { seatIds: ['C'] } });
  check(kills(rec.effects).includes('C') && rec.alt?.effects.length === 0, 'a Recluse might register as evil and live');
  check(idle(grim(['A:imp', 'B:lycanthrope']), 'lycanthrope', 'B') !== null, 'not the first night');
}

// ---------------------------------------------------------------- the Engineer
{
  const g = grim(['A:imp', 'B:engineer', 'C:chef', 'D:poisoner']);
  const q = ask(g, 'engineer', 'B');
  check(q?.kind === 'character' && q.optional === true, 'Engineer may choose characters, or none');
  eq(out(g, 'engineer', 'B', { B: { roleIds: [] } }).effects, [], 'none: the ability is kept');
  const d = out(g, 'engineer', 'B', { B: { roleIds: ['pukka'] } });
  eq([d.effects, d.tell], [[{ k: 'token', seatId: 'B', roleId: 'engineer', text: 'No Ability', only: false }, { k: 'become', seatId: 'A', roleId: 'pukka' }], ['A']], 'the Demon becomes the Pukka, and is told');
  const m = out(g, 'engineer', 'B', { B: { roleIds: ['spy'] } });
  eq(m.effects.filter((e) => e.k === 'become'), [{ k: 'become', seatId: 'D', roleId: 'spy' }], 'the Minion becomes the Spy');
  tok(g, 'B', 'engineer', 'No Ability');
  check(idle(g, 'engineer', 'B') !== null, 'once per game');
  check(/Legion/.test(idle(grim(['A:legion', 'B:engineer']), 'engineer', 'B') ?? ''), 'the Legion jinx: no ability');
  const sick = out(grim(['A:imp', 'B:engineer!', 'C:chef']), 'engineer', 'B', { B: { roleIds: ['pukka'] } });
  eq([sick.effects.map((e) => e.k), sick.alt!.effects.map((e) => e.k), Boolean(sick.unreliable)], [['token'], ['token', 'become'], true], 'poisoned: used, but nobody changes');
}

// ---------------------------------------------------------------- the Nightwatchman
{
  const g = grim(['A:imp', 'B:nightwatchman', 'C:chef', 'D:empath'], night(2));
  const o = out(g, 'nightwatchman', 'B', { B: { seatIds: ['C'] } });
  eq([o.to, o.panels[0].card, o.panels[0].seatIds, tokens(o.effects)], [['C'], 'thisPlayerIs', ['B'], ['B:No Ability']], 'the chosen player learns who the Nightwatchman is');
  check(o.alt!.panels[0].seatIds[0] !== 'B', 'false: someone else');
  eq(out(g, 'nightwatchman', 'B', {}).effects, [], 'nobody chosen: kept');
  tok(g, 'B', 'nightwatchman', 'No Ability');
  check(idle(g, 'nightwatchman', 'B') !== null, 'once per game');
  const sick = out(grim(['A:imp', 'B:nightwatchman!', 'C:chef']), 'nightwatchman', 'B', { B: { seatIds: ['C'] } });
  eq([sick.panels, tokens(sick.effects), Boolean(sick.unreliable)], [[], ['B:No Ability'], true], 'poisoned: used up, nothing shown');
  const vx = out(grim(['A:vortox', 'B:nightwatchman', 'C:chef', 'D:empath']), 'nightwatchman', 'B', { B: { seatIds: ['C'] } });
  check(vx.preferAlt === true, 'the Vortox: the false answer');
}

// ---------------------------------------------------------------- the Huntsman and the Damsel
{
  const g = grim(['A:imp', 'B:huntsman', 'C:damsel', 'D:poisoner'], night(2));
  const o = out(g, 'huntsman', 'B', { B: { seatIds: ['C'] } });
  const become = o.effects.find((e) => e.k === 'become');
  check(become?.k === 'become' && become.seatId === 'C' && TEAM[become.roleId] === 'townsfolk' && !['huntsman'].includes(become.roleId), 'the Damsel becomes a not-in-play Townsfolk');
  eq([tokens(o.effects), o.tell], [['B:No Ability'], ['C']], 'used up; the Damsel is told');
  eq(out(g, 'huntsman', 'B', { B: { seatIds: ['D'] } }).effects.map((e) => e.k), ['token'], 'not the Damsel: just used up');
  const sick = out(grim(['A:imp', 'B:huntsman!', 'C:damsel']), 'huntsman', 'B', { B: { seatIds: ['C'] } });
  eq([sick.effects.map((e) => e.k), sick.alt!.effects.map((e) => e.k)], [['token'], ['token', 'become']], 'poisoned: the Damsel stays');

  const dm = grim(['A:imp', 'B:damsel', 'C:poisoner', 'D:baron']);
  eq([idle(dm, 'damsel', 'B'), NIGHT_ROLES.damsel.informs!(dm, seat(dm, 'B'))], [null, ['C', 'D']], 'Damsel: the Minions learn one is in play');
  const x = out(dm, 'damsel', 'B');
  check(x.to.length === 2 && x.panels[0].roleIds[0] === 'damsel' && x.alt!.panels[0].roleIds[0] !== 'damsel', 'shown the Damsel (false: another Outsider)');
  check(idle(grim(['A:imp', 'B:damsel'], night(2)), 'damsel', 'B') !== null, 'only the first night');
  const spy = grim(['A:imp', 'B:damsel', 'C:spy']);
  check(/Spy or Widow/.test(impaired(seat(spy, 'B'), 'damsel', spy) ?? ''), 'the Spy jinx: the Damsel is poisoned');
}

// ---------------------------------------------------------------- the Princess
{
  const g = grim(['A:imp', 'B:princess', 'C:chef+', 'D:poisoner'], night(2, { executed: 'C', executedToday: 'C', nominations: [{ by: 'B', of: 'C', voters: ['B', 'D'] }] }));
  eq(idle(g, 'princess', 'B'), null, 'the Princess nominated today’s executee on day 1');
  eq(tokens(out(g, 'princess', 'B').effects), ["A:Doesn't Kill"], 'DOESN’T KILL on the Demon');
  tok(g, 'A', 'princess', "Doesn't Kill");
  check(protectedFrom(g, seat(g, 'D'), { by: 'imp', demon: true, night: true }) !== null, 'the Demon doesn’t kill tonight');
  check(idle(grim(['A:imp', 'B:princess', 'C:chef+'], night(3, { executed: 'C', nominations: [{ by: 'B', of: 'C', voters: [] }] })), 'princess', 'B') !== null, 'only after their 1st day');
  check(idle(grim(['A:imp', 'B:princess', 'C:chef+'], night(2, { executed: 'C', nominations: [{ by: 'D', of: 'C', voters: [] }] })), 'princess', 'B') !== null, 'someone else nominated: nothing');
  const sick = grim(['A:imp', 'B:princess!', 'C:chef+'], night(2, { executed: 'C', nominations: [{ by: 'B', of: 'C', voters: [] }] }));
  const p = out(sick, 'princess', 'B');
  eq([tokens(p.effects), tokens(p.alt!.effects)], [[], ["A:Doesn't Kill"]], 'poisoned: the Demon kills as normal');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'princess' && t === "Doesn't Kill"), 'DOESN’T KILL comes off at the next dusk');
}

// ---------------------------------------------------------------- the Alchemist, Amnesiac, Magician
{
  const g = grim(['A:imp', 'B:alchemist', 'C:poisoner']);
  const o = out(g, 'alchemist', 'B');
  const m = o.panels[0].roleIds[0];
  check(o.panels[0].card === 'youAre' && TEAM[m] === 'minion' && m !== 'poisoner', 'Alchemist learns a not-in-play Minion ability');
  eq(tokens(o.effects), ['B:Is The Alchemist'], 'kept as a reminder on them');
  check(o.alt!.panels[0].roleIds[0] !== m, 'false: another Minion');
  check(idle(grim(['A:imp', 'B:alchemist'], night(2)), 'alchemist', 'B') !== null, 'only the first night');
  check(has(out(grim(['A:imp', 'B:amnesiac']), 'amnesiac', 'B'), /by hand/), 'Amnesiac: up to the Storyteller');
  check(idle(grim(['A:imp', 'B:magician']), 'magician', 'B') !== null, 'Magician has no step of their own');
}

// ---------------------------------------------------------------- the Farmer and the Banshee
{
  const g = grim(['A:imp', 'B:farmer+', 'C:chef', 'D:poisoner'], night(2, { diedTonight: ['B'], demonKills: ['B'] }));
  eq(idle(g, 'farmer', 'B'), null, 'the Farmer died tonight');
  const o = out(g, 'farmer', 'B');
  eq([o.effects, o.tell], [[{ k: 'become', seatId: 'C', roleId: 'farmer' }], ['C']], 'a living good player becomes a Farmer');
  check(idle(grim(['A:imp', 'B:farmer+', 'C:chef'], night(2, { diedToday: ['B'] })), 'farmer', 'B') !== null, 'died by day: nothing');
  const sick = out(grim(['A:imp', 'B:farmer+!', 'C:chef'], night(2, { diedTonight: ['B'] })), 'farmer', 'B');
  eq([sick.effects, sick.alt!.effects.length], [[], 1], 'poisoned: nobody becomes a Farmer');

  const b = grim(['A:imp', 'B:banshee+', 'C:chef'], night(2, { diedTonight: ['B'], demonKills: ['B'] }));
  eq(idle(b, 'banshee', 'B'), null, 'the Demon killed the Banshee');
  const bo = out(b, 'banshee', 'B');
  check(tokens(bo.effects)[0] === 'B:Has Ability' && has(bo, /announce/), 'HAS ABILITY, and it’s announced');
  check(idle(grim(['A:imp', 'B:banshee+'], night(2, { diedTonight: ['B'] })), 'banshee', 'B') !== null, 'died otherwise: nothing');
}

// ---------------------------------------------------------------- the Poppy Grower
{
  const g = grim(['A:imp', 'B:poppygrower', 'C:chef', 'D:poisoner']);
  eq(NIGHT_ROLES.poppygrower.informs!(g, seat(g, 'B')), ['A'], 'first night: the Demon is shown bluffs here');
  const o = out(g, 'poppygrower', 'B');
  eq([o.to, o.panels[0].card, o.panels[0].roleIds.length], [['A'], 'notInPlay', 3], 'three bluffs, the evil team kept apart');
  const sick = out(grim(['A:imp', 'B:poppygrower!', 'C:chef']), 'poppygrower', 'B');
  check(Boolean(sick.unreliable) && sick.panels.length === 0, 'poisoned: they learn each other as usual');
  check(/alive/.test(idle(grim(['A:imp', 'B:poppygrower', 'C:chef'], night(2)), 'poppygrower', 'B') ?? ''), 'alive: no wake');
  const died = grim(['A:imp', 'B:poppygrower+', 'C:chef', 'D:poisoner', 'E:magician'], night(2, { diedToday: ['B'] }));
  eq(idle(died, 'poppygrower', 'B'), null, 'died today: the evil team learns each other');
  const d = out(died, 'poppygrower', 'B');
  check(d.to.includes('A') && d.to.includes('D') && d.extra!.D[0].seatIds.includes('E'), 'Minion and Demon, with the Magician mixed in');
  const k = grim(['A:imp', 'B:poppygrower', 'C:chef'], night(2));
  eq(tokens(killOutcome(k, seat(k, 'A'), 'imp', ['B'], true).effects), ['B:Evil Wakes'], 'killed at night: EVIL WAKES');
  check(/Poppy/.test(idle(grim(['A:imp', 'B:spy', 'C:poppygrower'], night(2)), 'spy', 'B') ?? ''), 'the Spy jinx: no grimoire while the Poppy Grower lives');
}

// ---------------------------------------------------------------- the Ogre
{
  const g = grim(['A:imp', 'B:ogre', 'C:chef']);
  eq(ask(g, 'ogre', 'B')?.notSelf, true, 'Ogre chooses someone else');
  eq(out(g, 'ogre', 'B', { B: { seatIds: ['A'] } }).effects, [{ k: 'token', seatId: 'A', roleId: 'ogre', text: 'Friend', only: true }, { k: 'align', seatId: 'B', evil: true }], 'an evil friend: the Ogre turns evil');
  eq(out(g, 'ogre', 'B', { B: { seatIds: ['C'] } }).effects.map((e) => e.k), ['token'], 'a good friend: stays good');
  const sick = out(grim(['A:imp', 'B:ogre!']), 'ogre', 'B', { B: { seatIds: ['A'] } });
  check(sick.effects.some((e) => e.k === 'align'), 'even poisoned, it works');
  const drunk = out(grim(['A:imp', 'B:drunk>ogre']), 'ogre', 'B', { B: { seatIds: ['A'] } });
  check(!drunk.effects.some((e) => e.k === 'align') && Boolean(drunk.alt?.effects.some((e) => e.k === 'align')), 'the Drunk who thinks they’re the Ogre: no change');
  const rec = out(grim(['A:imp', 'B:ogre', 'C:recluse']), 'ogre', 'B', { B: { seatIds: ['C'] } });
  check(rec.alt?.panels[0].signs[0] === 'evil', 'the Recluse jinx: might turn them evil, and they learn it');
}

// ---------------------------------------------------------------- the Plague Doctor, Snitch, Hatter
{
  const g = grim(['A:imp', 'B:plaguedoctor+', 'C:chef'], night(2, { diedToday: ['B'] }));
  eq(idle(g, 'plaguedoctor', 'B'), null, 'the Plague Doctor died today');
  eq(tokens(out(g, 'plaguedoctor', 'B').effects), ['B:Storyteller Ability'], 'the Storyteller gains a Minion ability');
  check(has(out(g, 'plaguedoctor', 'B'), /Baron/), 'with the jinxes on the script');
  tok(g, 'B', 'plaguedoctor', 'Storyteller Ability');
  check(idle(g, 'plaguedoctor', 'B') !== null, 'only once');
  const pd = out(grim(['A:imp', 'B:plaguedoctor+!'], night(2, { diedToday: ['B'] })), 'plaguedoctor', 'B');
  eq([pd.effects, pd.alt!.effects.length], [[], 1], 'poisoned as they died: nothing');

  const s = grim(['A:imp', 'B:snitch', 'C:poisoner', 'D:spy', 'E:chef']);
  const so = out(s, 'snitch', 'B');
  eq([so.to, so.panels[0].card, so.panels[0].roleIds.length], [['C', 'D'], 'notInPlay', 3], 'each Minion gets 3 bluffs');
  check(!so.panels[0].roleIds.some((id) => s.seats.some((x) => x.roleId === id)), 'not in play');
  eq(full(grim(['A:imp', 'B:snitch!', 'C:poisoner']), 'snitch', 'B').unreliable, 'is poisoned', 'a poisoned Snitch is flagged');
  const sb = out(grim(['A:imp', 'B:snitch', 'C:poisoner'], { bluffs: ['chef', 'empath', 'monk'] }), 'snitch', 'B');
  eq(sb.panels[0].roleIds, ['chef', 'empath', 'monk'], 'the Demon’s bluffs, when chosen');

  const h = grim(['A:imp', 'B:hatter+', 'C:poisoner', 'D:chef'], night(2, { diedToday: ['B'] }));
  eq([idle(h, 'hatter', 'B'), NIGHT_ROLES.hatter.askers!(h, seat(h, 'B'))], [null, ['C', 'A']], 'Hatter: the Minions and Demon choose');
  eq(out(h, 'hatter', 'B', { A: { roleIds: ['pukka'] }, C: { roleIds: [] } }).effects, [{ k: 'become', seatId: 'A', roleId: 'pukka' }], 'the Demon becomes the Pukka');
}

// ---------------------------------------------------------------- the Cannibal and the Hermit
{
  const g = grim(['A:imp', 'B:cannibal', 'C:soldier+', 'D:chef'], night(3));
  tok(g, 'C', 'cannibal', 'Lunch');
  check(protectedFrom(g, seat(g, 'B'), { by: 'imp', demon: true, night: true }) !== null, 'Cannibal who ate the Soldier is safe from the Demon');
  const evil = grim(['A:imp', 'B:cannibal', 'C:poisoner+', 'D:chef'], night(3));
  tok(evil, 'C', 'cannibal', 'Lunch');
  check(/poisoned/.test(impaired(seat(evil, 'B'), 'cannibal', evil) ?? ''), 'ate an evil player: poisoned');
  const hm = grim(['A:imp', 'B:hermit', 'C:spy', 'D:chef']);
  eq(impaired(seat(hm, 'B'), 'hermit', hm), null, 'the Hermit isn’t poisoned by the Damsel’s jinx');
}

// ---------------------------------------------------------------- no rule for characters with no night step
check(!NIGHT_ROLES.heretic && !NIGHT_ROLES.politician && !NIGHT_ROLES.zealot && !NIGHT_ROLES.puzzlemaster, 'day-only characters have no night rule');

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
