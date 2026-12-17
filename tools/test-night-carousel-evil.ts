// Checks the automated night's Carousel Minions and Demons (src/night/roles/carousel-evil.ts): what each is asked,
// what should follow, the false answer, drunk or poisoned holders and the hooks that reach other characters.
// Run with: node --experimental-strip-types tools/test-night-carousel-evil.ts
import { readFileSync } from 'node:fs';
import {
  fabledSeat,
  idleWhy,
  impaired,
  killOutcome,
  NIGHT_ROLES,
  NIGHTLY_TOKENS,
  nightOutcome,
  protectedFrom,
  registerNotes,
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
const ROLES = JSON.parse(readFileSync(new URL('../src/data/roles.json', import.meta.url), 'utf8')) as { id: string; name: string; team: NSeat['team'] | 'traveller' | 'fabled' | 'loric' }[];
const TEAM = Object.fromEntries(ROLES.map((r) => [r.id, r.team]));
const CORE = new Set(['townsfolk', 'outsider', 'minion', 'demon']);
const SCRIPT_IDS = [
  'washerwoman', 'chef', 'empath', 'monk', 'soldier', 'mayor', 'investigator', 'alsaahir', 'magician', 'poppygrower', 'sage', 'banshee', 'farmer', 'ravenkeeper',
  'bountyhunter', 'minstrel', 'courtier', 'fortuneteller', 'undertaker', 'king', 'slayer', 'virgin',
  'butler', 'drunk', 'recluse', 'saint', 'damsel', 'lunatic', 'barber',
  'poisoner', 'spy', 'scarletwoman', 'baron', 'godfather',
  'mezepheles', 'harpy', 'fearmonger', 'wizard', 'widow', 'xaan', 'marionette', 'wraith', 'summoner', 'vizier', 'organgrinder', 'boffin', 'psychopath', 'goblin', 'boomdandy',
  'imp', 'ojo', 'yaggababble', 'lilmonsta', 'kazali', 'legion', 'lordoftyphon', 'lleech', 'alhadikhia', 'riot', 'leviathan', 'pukka', 'zombuul',
];
const script = SCRIPT_IDS.map((id) => {
  const r = ROLES.find((x) => x.id === id)!;
  return { id, team: r.team as NonNullable<NSeat['team']>, name: r.name };
});
const scriptWithout = (...ids: string[]) => script.filter((r) => !ids.includes(r.id));

/** A circle from "name:role" (optionally "name:role>shown", "+dead", "!Poisoned"), clockwise. Everyone evil is a Minion or Demon. */
function grim(spec: string[], o: Partial<Grim> = {}): Grim {
  const seats = spec.map((x) => {
    const [name, rest] = x.split(':');
    const [roleId, shown] = rest.replace(/[+!]/g, '').split('>');
    const t = TEAM[roleId];
    const team = t && CORE.has(t) ? (t as NSeat['team']) : null;
    return {
      id: name,
      name,
      roleId,
      shownRoleId: shown ?? null,
      team,
      evil: team === 'minion' || team === 'demon',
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
const out = (g: Grim, role: string, holder: string | NSeat, choices: Record<string, Choice> = {}, r = seeded()): NightOutcome =>
  NIGHT_ROLES[role].outcome!(g, typeof holder === 'string' ? seat(g, holder) : holder, choices, r);
const idle = (g: Grim, role: string, holder: string) => idleWhy(g, role, seat(g, holder));
const ask = (g: Grim, role: string, holder: string, asker = holder) => NIGHT_ROLES[role].ask?.(g, seat(g, asker), seat(g, holder)) ?? null;
const tokens = (effects: NightEffect[]) => effects.filter((e) => e.k === 'token').map((e) => (e.k === 'token' ? `${e.seatId}:${e.text}` : ''));
const has = (o: NightOutcome, re: RegExp) => o.notes.some((n) => re.test(n));

// ---------------------------------------------------------------- the Mezepheles
{
  const g = grim(['A:imp', 'B:mezepheles', 'C:chef', 'D:empath', 'E:monk']);
  eq(idle(g, 'mezepheles', 'B'), null, 'Mezepheles wakes on the first night');
  const o = out(g, 'mezepheles', 'B');
  check(o.to[0] === 'B' && /secret word/.test(o.panels[0].text), 'Mezepheles is shown a secret word');
  check(o.alt !== undefined && o.alt.panels[0].text !== o.panels[0].text, 'with a different word to give instead');

  const quiet = grim(['A:imp', 'B:mezepheles', 'C:chef'], night(2));
  check(/secret word/.test(idle(quiet, 'mezepheles', 'B') ?? ''), 'Mezepheles sleeps until a good player says the word');
  tok(quiet, 'B', 'mezepheles', 'No Ability');
  eq(idle(quiet, 'mezepheles', 'B'), 'They have used their ability.', 'and once used, for good');

  const said = grim(['A:imp', 'B:mezepheles', 'C:chef', 'D:empath'], night(2));
  tok(said, 'C', 'mezepheles', 'Turns Evil');
  eq(idle(said, 'mezepheles', 'B'), null, 'a good player marked TURNS EVIL: the step happens');
  const s = out(said, 'mezepheles', 'B');
  eq([s.effects, s.tell], [[{ k: 'align', seatId: 'C', evil: true }, { k: 'token', seatId: 'B', roleId: 'mezepheles', text: 'No Ability' }], ['C']], 'they turn evil (and are told); the Mezepheles has no ability left');

  const sick = grim(['A:imp', 'B:mezepheles!', 'C:chef', 'D:empath'], night(2));
  tok(sick, 'C', 'mezepheles', 'Turns Evil');
  const p = out(sick, 'mezepheles', 'B');
  check(Boolean(p.unreliable) && !p.effects.some((e) => e.k === 'align') && Boolean(p.alt?.effects.some((e) => e.k === 'align')) && !p.tell, 'a poisoned Mezepheles: they stay good (or turn anyway, if the Storyteller says)');

  const deadMez = grim(['A:imp', 'B:mezepheles+', 'C:chef'], night(2));
  tok(deadMez, 'C', 'mezepheles', 'Turns Evil');
  check(/dead/.test(idle(deadMez, 'mezepheles', 'B') ?? ''), 'a dead Mezepheles has no ability');
}

// ---------------------------------------------------------------- the Harpy
{
  const g = grim(['A:imp', 'B:harpy', 'C:chef', 'D:empath', 'E:monk'], night(2));
  const q = ask(g, 'harpy', 'B');
  check(q?.kind === 'players' && q.count === 2, 'Harpy chooses 2 players');
  const o = out(g, 'harpy', 'B', { B: { seatIds: ['C', 'D'] } });
  eq([o.to, o.panels[0].card, o.panels[0].roleIds, o.panels[0].seatIds], [['C'], 'selectedYou', ['harpy'], ['D']], 'the 1st is woken, shown the Harpy and pointed to the 2nd');
  eq(tokens(o.effects), ['C:Mad', 'D:2nd'], 'MAD and 2ND go on');
  const sick = grim(['A:imp', 'B:harpy!', 'C:chef', 'D:empath'], night(2));
  const p = nightOutcome('harpy', sick, seat(sick, 'B'), { B: { seatIds: ['C', 'D'] } }, seeded());
  eq([p.to, p.effects, tokens(p.alt!.effects), Boolean(p.unreliable)], [['C'], [], ['C:Mad', 'D:2nd'], true], 'a poisoned Harpy: the 1st is still woken, but no madness (unless the Storyteller says)');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'harpy' && t === 'Mad') && NIGHTLY_TOKENS.some(([r, t]) => r === 'harpy' && t === '2nd'), 'MAD and 2ND come off at the next dusk');
  eq(idle(grim(['A:imp', 'B:harpy']), 'harpy', 'B'), null, 'Harpy wakes on the first night too');
}

// ---------------------------------------------------------------- the Fearmonger
{
  const g = grim(['A:imp', 'B:fearmonger', 'C:chef', 'D:empath', 'E:monk']);
  const o = out(g, 'fearmonger', 'B', { B: { seatIds: ['C'] } });
  eq(tokens(o.effects), ['C:Fear'], 'Fearmonger: FEAR on the player chosen');
  check(has(o, /announce at dawn/), 'a new player: everyone is told the Fearmonger has chosen');
  const again = grim(['A:imp', 'B:fearmonger', 'C:chef', 'D:empath'], night(2));
  tok(again, 'C', 'fearmonger', 'Fear');
  check(has(out(again, 'fearmonger', 'B', { B: { seatIds: ['C'] } }), /no announcement/), 'the same player again: no announcement');
  check(has(out(again, 'fearmonger', 'B', { B: { seatIds: ['D'] } }), /announce at dawn/), 'a different player: announced');
  const sick = grim(['A:imp', 'B:fearmonger!', 'C:chef'], night(2));
  const p = out(sick, 'fearmonger', 'B', { B: { seatIds: ['C'] } });
  eq([p.effects, tokens(p.alt!.effects), Boolean(p.unreliable)], [[], ['C:Fear'], true], 'a poisoned Fearmonger’s choice does nothing');
  const viz = grim(['A:imp', 'B:fearmonger', 'C:chef', 'D:vizier', 'E:monk'], night(2));
  const v = out(viz, 'fearmonger', 'B', { B: { seatIds: ['C'] } });
  eq([v.to, v.panels[0].seatIds], [['D'], ['C']], 'the Vizier jinx: the Vizier learns who the Fearmonger chose');
}

// ---------------------------------------------------------------- the Wizard
{
  const g = grim(['A:imp', 'B:wizard', 'C:chef'], night(2));
  eq(idle(g, 'wizard', 'B'), null, 'Wizard wakes until the wish is made');
  eq(ask(g, 'wizard', 'B')?.kind, 'yesno', 'asked whether to wish');
  eq(out(g, 'wizard', 'B', { B: { answer: false } }).effects, [], 'no wish: nothing');
  const y = out(g, 'wizard', 'B', { B: { answer: true } });
  check(tokens(y.effects)[0] === 'B:?' && has(y, /privately/), 'a wish: the Storyteller hears it privately, and a ? goes out');
  tok(g, 'C', 'wizard', '?');
  check(idle(g, 'wizard', 'B') !== null, 'once a ? is out, the Wizard has wished');
  const sick = grim(['A:imp', 'B:wizard!', 'C:chef'], night(2));
  const p = out(sick, 'wizard', 'B', { B: { answer: true } });
  check(Boolean(p.unreliable) && has(p, /isn’t granted/), 'a poisoned Wizard’s wish isn’t granted');
}

// ---------------------------------------------------------------- the Widow
{
  const g = grim(['A:imp', 'B:widow', 'C:chef', 'D:empath', 'E:monk']);
  eq(ask(g, 'widow', 'B')?.kind, 'players', 'Widow chooses a player');
  const o = nightOutcome('widow', g, seat(g, 'B'), { B: { seatIds: ['C'] } }, seeded());
  const know = o.effects.find((e) => e.k === 'token' && e.text === 'Know');
  eq([o.to, o.grimoire, tokens(o.effects)[0]], [['B'], true, 'C:Poisoned'], 'Widow sees the Grimoire and poisons the player chosen');
  check(know !== undefined && know.k === 'token' && !seat(g, know.seatId).evil && know.seatId !== 'B', 'and a good player is marked KNOW');
  check(has(o, /show them the Widow token/), 'the Storyteller is told to show them the Widow');
  eq(idle(grim(['A:imp', 'B:widow'], night(2)), 'widow', 'B'), 'Not tonight.', 'Widow only wakes on their 1st night');
  const marked = grim(['A:imp', 'B:widow', 'C:chef', 'D:empath', 'E:monk']);
  tok(marked, 'E', 'widow', 'Know');
  eq(out(marked, 'widow', 'B', { B: { seatIds: ['B'] } }).effects, [{ k: 'token', seatId: 'B', roleId: 'widow', text: 'Poisoned', only: true }], 'a KNOW already placed stays; the Widow may poison themself');
  const sick = grim(['A:imp', 'B:widow!', 'C:chef', 'D:empath']);
  const p = out(sick, 'widow', 'B', { B: { seatIds: ['C'] } });
  check(Boolean(p.unreliable) && !tokens(p.effects).includes('C:Poisoned') && tokens(p.alt!.effects).includes('C:Poisoned'), 'a poisoned Widow poisons nobody (unless the Storyteller says)');
  const poppy = grim(['A:imp', 'B:widow', 'C:poppygrower', 'D:empath']);
  const pp = out(poppy, 'widow', 'B', { B: { seatIds: ['D'] } });
  eq([pp.grimoire, pp.to], [false, []], 'the Poppy Grower jinx: the Widow doesn’t see the Grimoire');
  check(has(out(grim(['A:imp', 'B:widow', 'C:magician', 'D:chef']), 'widow', 'B', { B: { seatIds: ['D'] } }), /Magician/), 'the Magician jinx is pointed out');
  const damsel = grim(['A:imp', 'B:widow', 'C:damsel', 'D:chef']);
  check(/Widow/.test(impaired(seat(damsel, 'C'), 'damsel', damsel) ?? ''), 'the Damsel jinx: with a Widow in play the Damsel is poisoned');
  eq(impaired(seat(damsel, 'D'), 'chef', damsel), null, 'and nobody else is');
}

// ---------------------------------------------------------------- the Xaan
{
  // Two Outsiders: night X is night 2.
  const g1 = grim(['A:imp', 'B:xaan', 'C:chef', 'D:saint', 'E:butler', 'F:empath']);
  eq(idle(g1, 'xaan', 'B'), null, 'Xaan’s step happens on the first night');
  eq(tokens(out(g1, 'xaan', 'B').effects), ['B:Night 1'], 'night 1: NIGHT 1 on the Xaan');
  eq(impaired(seat(g1, 'C'), 'chef', g1), null, 'not night X: the Townsfolk are fine');
  const g2 = grim(['A:imp', 'B:xaan', 'C:chef', 'D:saint', 'E:butler', 'F:empath'], night(2));
  tok(g2, 'B', 'xaan', 'Night 1');
  const o = out(g2, 'xaan', 'B');
  eq(o.effects, [{ k: 'untoken', roleId: 'xaan', text: 'Night 1' }, { k: 'token', seatId: 'B', roleId: 'xaan', text: 'Night 2', only: true }, { k: 'token', seatId: 'B', roleId: 'xaan', text: 'X', only: true }], 'night 2 = X: the night token moves on and X goes on');
  check(/Xaan/.test(impaired(seat(g2, 'C'), 'chef', g2) ?? ''), 'on night X every Townsfolk is poisoned');
  eq(impaired(seat(g2, 'D'), 'saint', g2), null, 'but not the Outsiders');
  const empath = nightOutcome('empath', g2, seat(g2, 'F'), {}, seeded());
  check(/Xaan/.test(empath.unreliable ?? ''), 'a Townsfolk’s information on night X is flagged');
  const sick = grim(['A:imp', 'B:xaan!', 'C:chef', 'D:saint', 'E:butler'], night(2));
  eq(impaired(seat(sick, 'C'), 'chef', sick), null, 'a poisoned Xaan poisons nobody');
  check(Boolean(out(sick, 'xaan', 'B').unreliable), 'and its step says so');
  const day = grim(['A:imp', 'B:xaan', 'C:chef', 'D:saint', 'E:butler'], night(3));
  tok(day, 'B', 'xaan', 'X');
  check(/Xaan/.test(impaired(seat(day, 'C'), 'chef', day) ?? ''), 'the X token keeps the Townsfolk poisoned until it comes off at dusk');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'xaan' && t === 'X'), 'X comes off at the next dusk');
  check(/passed/.test(idle(grim(['A:imp', 'B:xaan', 'C:chef', 'D:saint', 'E:butler'], night(3)), 'xaan', 'B') ?? ''), 'after night X the Xaan does nothing');
  check(/no night X/.test(idle(grim(['A:imp', 'B:xaan', 'C:chef']), 'xaan', 'B') ?? ''), 'no Outsiders: no night X');
  const deadX = grim(['A:imp', 'B:xaan+', 'C:chef', 'D:saint', 'E:butler'], night(2));
  eq(impaired(seat(deadX, 'C'), 'chef', deadX), null, 'a dead Xaan poisons nobody');
}

// ---------------------------------------------------------------- the Marionette
{
  const g = grim(['A:imp', 'B:marionette>washerwoman', 'C:chef', 'D:empath', 'E:monk']);
  const o = out(g, 'marionette', 'B');
  eq([o.to, o.panels[0].card, o.panels[0].roleIds, o.panels[0].seatIds], [['A'], 'thisPlayerIs', ['marionette'], ['B']], 'the Demon learns who the Marionette is');
  eq(NIGHT_ROLES.marionette.informs!(g, seat(g, 'B')), ['A'], 'the Demon is told before any question of its own');
  eq(o.alt?.panels[0].seatIds, ['E'], 'or is pointed to its other neighbour');
  check(/Marionette/.test(out(g, 'washerwoman', 'B').unreliable ?? ''), 'the Marionette who thinks they’re the Washerwoman gets unreliable information');
  eq(idle(grim(['A:imp', 'B:marionette>chef'], night(2)), 'marionette', 'B'), 'Not tonight.', 'only on the first night');
  const mag = grim(['A:imp', 'B:marionette>chef', 'C:magician', 'D:empath', 'E:monk']);
  const m = out(mag, 'marionette', 'B');
  eq([...m.panels[0].seatIds].sort(), ['B', 'E'], 'the Magician jinx: the Demon learns only that a neighbour is the Marionette');
  check(has(out(grim(['A:imp', 'B:chef', 'C:marionette>empath', 'D:monk']), 'marionette', 'C'), /must/), 'a Marionette away from the Demon is pointed out');
}

// ---------------------------------------------------------------- the Wraith
{
  const g = grim(['A:imp', 'B:wraith', 'C:chef', 'D:poisoner'], night(2));
  const o = out(g, 'wraith', 'B');
  check(o.effects.length === 0 && o.to.length === 0 && has(o, /A & D/), 'the Wraith: the Storyteller is told to wake them with the other evil players');
  eq(ask(g, 'wraith', 'B'), null, 'the Wraith is asked nothing');
  check(idle(grim(['A:imp', 'B:wraith+', 'C:chef'], night(2)), 'wraith', 'B') !== null, 'a dead Wraith doesn’t wake');
}

// ---------------------------------------------------------------- the Summoner
{
  const g = grim(['A:summoner', 'B:chef', 'C:empath', 'D:monk', 'E:saint'], { bluffs: ['soldier', 'mayor', 'slayer'] });
  const o = out(g, 'summoner', 'A');
  eq([o.to, o.panels[0].card, o.panels[0].roleIds, tokens(o.effects)], [['A'], 'notInPlay', ['soldier', 'mayor', 'slayer'], ['A:Night 1']], 'first night: the Summoner gets the three bluffs');
  const none = out(grim(['A:summoner', 'B:chef', 'C:empath', 'D:monk']), 'summoner', 'A');
  check(none.panels[0].roleIds.length === 3 && none.panels[0].roleIds.every((id) => !['chef', 'empath', 'monk'].includes(id) && ['townsfolk', 'outsider'].includes(TEAM[id] ?? '')), 'no bluffs set: three good characters not in play');
  check(none.alt !== undefined && none.alt.panels[0].roleIds.every((id) => !none.panels[0].roleIds.includes(id)), 'with three others to show instead');
  const n2 = grim(['A:summoner', 'B:chef', 'C:empath', 'D:monk'], { ...night(2), script: scriptWithout('pukka') });
  tok(n2, 'A', 'summoner', 'Night 1');
  eq([ask(n2, 'summoner', 'A'), out(n2, 'summoner', 'A').effects], [null, [{ k: 'untoken', roleId: 'summoner', text: 'Night 1' }, { k: 'token', seatId: 'A', roleId: 'summoner', text: 'Night 2', only: true }]], 'night 2: nobody asked, the night token moves on');
  const n3 = grim(['A:summoner', 'B:chef', 'C:empath', 'D:monk', 'E:poisoner'], night(3));
  const q = ask(n3, 'summoner', 'A');
  check(q?.kind === 'players' && q.count === 1 && q.chars === 1 && JSON.stringify(q.teams) === '["demon"]', 'night 3: a player and a Demon');
  const s = out(n3, 'summoner', 'A', { A: { seatIds: ['C'], roleIds: ['imp'] } });
  eq([s.effects.filter((e) => e.k !== 'token' && e.k !== 'untoken'), s.tell], [[{ k: 'become', seatId: 'C', roleId: 'imp' }, { k: 'align', seatId: 'C', evil: true }], ['C']], 'they become an evil Imp, and are told');
  const sick = grim(['A:summoner!', 'B:chef', 'C:empath'], night(3));
  const p = out(sick, 'summoner', 'A', { A: { seatIds: ['C'], roleIds: ['imp'] } });
  check(Boolean(p.unreliable) && !p.effects.some((e) => e.k === 'become') && Boolean(p.alt?.effects.some((e) => e.k === 'become')), 'a poisoned Summoner makes no Demon (unless the Storyteller says)');
  const leg = out(n3, 'summoner', 'A', { A: { seatIds: ['C'], roleIds: ['legion'] } });
  eq(leg.effects.filter((e) => e.k === 'become').map((e) => (e.k === 'become' ? e.seatId : '')).sort(), ['A', 'C', 'E'], 'the Legion jinx: every evil player becomes Legion');
  check(has(out(n3, 'summoner', 'A', { A: { seatIds: ['C'], roleIds: ['lordoftyphon'] } }), /neighbour a Minion/), 'the Lord of Typhon jinx is pointed out');
  check(/used/.test(idle(grim(['A:summoner', 'B:imp'], night(4)), 'summoner', 'A') ?? ''), 'after night 3 the Summoner is done');
  const poppy = grim(['A:summoner', 'B:poppygrower', 'C:empath', 'D:chef'], night(3));
  eq(ask(poppy, 'summoner', 'A')?.kind, 'character', 'the Poppy Grower jinx: the Summoner picks only the Demon');
  check(out(poppy, 'summoner', 'A', { A: { roleIds: ['imp'] } }).effects.some((e) => e.k === 'become' && e.roleId === 'imp'), 'and the Storyteller’s pick becomes it');
  const pukka = grim(['A:summoner', 'B:chef', 'C:empath'], night(2));
  check(ask(pukka, 'summoner', 'A')?.optional === true, 'the Pukka jinx: a Pukka may be summoned on night 2');
  check(out(pukka, 'summoner', 'A', { A: { seatIds: ['B'], roleIds: ['pukka'] } }).effects.some((e) => e.k === 'become' && e.roleId === 'pukka'), 'and becomes one');
  eq(out(pukka, 'summoner', 'A', { A: { seatIds: ['B'], roleIds: ['imp'] } }).effects.some((e) => e.k === 'become'), false, 'but no other Demon on night 2');
}

// ---------------------------------------------------------------- the Vizier
{
  const g = grim(['A:imp', 'B:vizier', 'C:chef']);
  eq(idle(g, 'vizier', 'B'), null, 'Vizier: announced on the first night');
  check(has(out(g, 'vizier', 'B'), /B is the Vizier/), 'the Storyteller announces who');
  eq(idle(grim(['A:imp', 'B:vizier', 'C:chef'], night(2)), 'vizier', 'B'), 'Not tonight.', 'only on the first night');
  check(idle(grim(['A:imp', 'B:vizier', 'C:investigator']), 'vizier', 'B') !== null, 'the Investigator jinx: the Vizier isn’t declared');
  check(/Vizier/.test(protectedFrom(g, seat(g, 'B'), { by: 'slayer', demon: false, night: false }) ?? ''), 'the Vizier can’t die by day');
  eq(protectedFrom(g, seat(g, 'B'), { by: 'imp', demon: true, night: true }), null, 'but can at night');
  const sick = grim(['A:imp', 'B:vizier!', 'C:chef']);
  eq(protectedFrom(sick, seat(sick, 'B'), { by: 'slayer', demon: false, night: false }), null, 'a poisoned Vizier can die by day');
  const court = grim(['A:imp', 'B:vizier', 'C:chef']);
  tok(court, 'B', 'courtier', 'Drunk 3');
  check(protectedFrom(court, seat(court, 'B'), { by: 'slayer', demon: false, night: false }) !== null, 'the Courtier jinx: a Vizier who lost their ability still can’t die by day');
  const mag = grim(['A:imp', 'B:vizier', 'C:magician']);
  check(/Vizier/.test(impaired(seat(mag, 'C'), 'magician', mag) ?? ''), 'the Magician jinx: no ability with the Vizier in play');
}

// ---------------------------------------------------------------- the Organ Grinder
{
  const g = grim(['A:imp', 'B:organgrinder', 'C:chef'], night(2));
  eq(ask(g, 'organgrinder', 'B')?.kind, 'yesno', 'Organ Grinder chooses whether to be drunk');
  const y = out(g, 'organgrinder', 'B', { B: { answer: true } });
  eq(tokens(y.effects), ['B:Drunk'], 'yes: DRUNK on themself');
  tok(g, 'B', 'organgrinder', 'Drunk');
  eq(impaired(seat(g, 'B'), 'organgrinder', g), 'is drunk', 'and they are drunk');
  eq(out(g, 'organgrinder', 'B', { B: { answer: false } }).effects, [{ k: 'untoken', roleId: 'organgrinder', text: 'Drunk', seatId: 'B' }], 'no: sober');
  check(NIGHTLY_TOKENS.some(([r, t]) => r === 'organgrinder' && t === 'Drunk'), 'drunk only until dusk');
  const sick = grim(['A:imp', 'B:organgrinder!', 'C:chef'], night(2));
  check(Boolean(out(sick, 'organgrinder', 'B', { B: { answer: false } }).unreliable), 'a poisoned Organ Grinder choosing sober: voting is normal anyway');
}

// ---------------------------------------------------------------- the Boffin
{
  const g = grim(['A:imp', 'B:boffin', 'C:chef', 'D:empath', 'E:monk']);
  const o = out(g, 'boffin', 'B');
  const ability = o.panels[1].roleIds[0];
  eq([o.to, o.panels[0].card, o.panels[0].roleIds], [['B', 'A'], 'selectedYou', ['boffin']], 'the Boffin and the Demon are woken and shown the Boffin');
  check(['townsfolk', 'outsider'].includes(TEAM[ability] ?? '') && !['chef', 'empath', 'monk', 'drunk', 'politician', 'heretic', 'ogre'].includes(ability), 'then a good character not in play (and never one the jinxes forbid)');
  eq(o.effects, [{ k: 'token', seatId: 'A', roleId: 'boffin', text: script.find((r) => r.id === ability)!.name, only: true }], 'a Boffin reminder on the Demon names it');
  check(o.alt !== undefined && o.alt.panels[1].roleIds[0] !== ability, 'with another character to give instead');
  eq(NIGHT_ROLES.boffin.informs!(g, seat(g, 'B')), ['A'], 'the Demon is told before any question of its own');
  eq(idle(grim(['A:imp', 'B:boffin'], night(2)), 'boffin', 'B'), 'Not tonight.', 'only on the first night');
  // The Demon with the Soldier's ability is safe from the Demon.
  const sol = grim(['A:imp', 'B:boffin', 'C:chef'], night(2));
  tok(sol, 'A', 'boffin', 'Soldier');
  check(/Soldier/.test(protectedFrom(sol, seat(sol, 'A'), { by: 'imp', demon: true, night: true }) ?? ''), 'a Soldier Demon is safe from the Demon (the borrowed ability works)');
  eq(protectedFrom(sol, seat(sol, 'C'), { by: 'imp', demon: true, night: true }), null, 'and nobody else is');
  const sickB = grim(['A:imp', 'B:boffin!', 'C:chef'], night(2));
  tok(sickB, 'A', 'boffin', 'Soldier');
  eq(protectedFrom(sickB, seat(sickB, 'A'), { by: 'imp', demon: true, night: true }), null, 'a poisoned Boffin: the Demon doesn’t have the ability');
  const deadB = grim(['A:imp', 'B:boffin+', 'C:chef'], night(2));
  tok(deadB, 'A', 'boffin', 'Soldier');
  eq(protectedFrom(deadB, seat(deadB, 'A'), { by: 'imp', demon: true, night: true }), null, 'nor with the Boffin dead');
  const sickO = out(grim(['A:imp', 'B:boffin!', 'C:chef']), 'boffin', 'B');
  check(Boolean(sickO.unreliable) && has(sickO, /doesn’t really have/), 'a poisoned Boffin on the first night is pointed out');
}

// ---------------------------------------------------------------- the Ojo
{
  const g = grim(['A:ojo!', 'B:monk', 'C:chef'], night(2));
  const o = out(g, 'ojo', 'A', { A: { roleIds: ['saint'] } });
  check(o.pickVictim === true && o.effects.length === 0 && Boolean(o.unreliable), 'a poisoned Ojo choosing a character not in play: nobody dies by default');
  const safe = grim(['A:ojo', 'B:monk', 'C:chef', 'D:soldier'], night(2));
  check(has(out(safe, 'ojo', 'A', { A: { roleIds: ['saint'] } }), /D is the Soldier/), 'the Storyteller is told who can’t die of it');
  eq(ask(safe, 'ojo', 'A')?.kind, 'character', 'Ojo chooses a character');
  eq(idle(grim(['A:ojo', 'B:chef']), 'ojo', 'A'), 'Not tonight.', 'Ojo doesn’t kill on the first night');
  const hit = out(safe, 'ojo', 'A', { A: { roleIds: ['chef'] } });
  check(hit.effects.some((e) => e.k === 'kill' && e.seatId === 'C') && has(hit, /chose the Chef: C/), 'a character in play: that player dies');
  check(!out(safe, 'ojo', 'A', { A: { roleIds: ['soldier'] } }).effects.some((e) => e.k === 'kill' && e.seatId === 'D'), 'the Soldier is safe from the Ojo');
  const sickHit = out(g, 'ojo', 'A', { A: { roleIds: ['chef'] } });
  check(!sickHit.effects.some((e) => e.k === 'kill') && sickHit.alt !== undefined, 'a poisoned Ojo choosing an in-play character kills nobody (the kill is the alt)');
  check(has(out(safe, 'ojo', 'A'), /no character/), 'no choice: nothing');
}

// ---------------------------------------------------------------- the Yaggababble
{
  const g = grim(['A:yaggababble', 'B:chef', 'C:monk']);
  const f = out(g, 'yaggababble', 'A');
  check(/secret phrase/.test(f.panels[0].text) && f.alt !== undefined, 'first night: a secret phrase (or another)');
  const n = grim(['A:yaggababble', 'B:chef', 'C:monk', 'D:soldier'], night(2));
  const o = out(n, 'yaggababble', 'A');
  check(o.pickVictim === true && o.effects.length === 0 && has(o, /said its secret phrase/), 'other nights: the Storyteller picks who dies, one per time the phrase was said');
  check(has(o, /D is the Soldier/), 'protected players are listed');
  const sick = grim(['A:yaggababble!', 'B:chef'], night(2));
  check(Boolean(out(sick, 'yaggababble', 'A').unreliable), 'a poisoned Yaggababble kills nobody');
}

// ---------------------------------------------------------------- Lil' Monsta (the Storyteller holds it)
{
  const lm = fabledSeat('lilmonsta');
  const g = grim(['A:poisoner', 'B:chef', 'C:spy', 'D:empath', 'E:monk']);
  eq(NIGHT_ROLES.lilmonsta.idle!(g, lm), null, 'Lil’ Monsta: the Minions wake every night');
  eq(NIGHT_ROLES.lilmonsta.askers!(g, lm), ['A', 'C'], 'the living Minions are asked');
  const f = out(g, 'lilmonsta', lm, { A: { seatIds: ['C'] }, C: { seatIds: ['C'] } });
  eq([f.to, f.panels[0].card, f.panels[0].roleIds, tokens(f.effects), Boolean(f.pickVictim)], [['C'], 'youAre', ['lilmonsta'], ['C:Is The Demon'], false], 'the babysitter is told and marked IS THE DEMON; nobody dies on the first night');
  const n = grim(['A:poisoner', 'B:chef', 'C:spy', 'D:empath', 'E:soldier'], night(2));
  const o = out(n, 'lilmonsta', lm, { A: { seatIds: ['A'] }, C: { seatIds: ['C'] } });
  check(o.pickVictim === true && has(o, /didn’t agree/), 'other nights: a player might die; a split vote is pointed out');
  check(has(o, /E is the Soldier/), 'the babysitter is the Demon: the Soldier is safe');
  const sick = grim(['A:poisoner', 'B:chef', 'C:spy!', 'D:empath'], night(2));
  check(has(out(sick, 'lilmonsta', lm, { A: { seatIds: ['C'] }, C: { seatIds: ['C'] } }), /nobody dies/), 'a poisoned babysitter: nobody dies');
  const mag = grim(['A:poisoner', 'B:magician', 'C:spy', 'D:empath'], night(2));
  eq(NIGHT_ROLES.lilmonsta.askers!(mag, lm), [], 'the Magician jinx: the Storyteller picks the babysitter');
  const m = out(mag, 'lilmonsta', lm, {});
  check(['A', 'C'].includes(m.to[0]) && has(m, /Magician/), 'and a Minion is suggested');
  check(NIGHT_ROLES.lilmonsta.idle!(grim(['A:poisoner+', 'B:chef'], night(2)), lm) !== null, 'no living Minion: nothing to do');
}

// ---------------------------------------------------------------- the Kazali
{
  const g = grim(['A:kazali', 'B:chef', 'C:empath', 'D:saint', 'E:monk', 'F:washerwoman', 'G:butler', 'H:mayor', 'I:soldier', 'J:investigator']);
  const q = ask(g, 'kazali', 'A');
  check(q?.kind === 'players' && q.count === 2 && q.chars === 2 && q.notSelf === true && JSON.stringify(q.teams) === '["minion"]', 'Kazali, 10 players: 2 players and 2 Minions');
  const o = out(g, 'kazali', 'A', { A: { seatIds: ['B', 'D'], roleIds: ['poisoner', 'spy'] } });
  eq(o.effects, [{ k: 'become', seatId: 'B', roleId: 'poisoner' }, { k: 'align', seatId: 'B', evil: true }, { k: 'become', seatId: 'D', roleId: 'spy' }, { k: 'align', seatId: 'D', evil: true }], 'each player becomes the Minion picked, evil');
  eq(o.tell, ['B', 'D'], 'and is told');
  check(has(o, /Outsider fewer/), 'an Outsider made a Minion is one Outsider fewer');
  const mar = out(g, 'kazali', 'A', { A: { seatIds: ['B', 'J'], roleIds: ['marionette', 'spy'] } });
  check(mar.effects.some((e) => e.k === 'shown' && e.seatId === 'B' && e.roleId === 'chef') && !mar.tell!.includes('B'), 'the Marionette jinx: the new Marionette still thinks they’re the Chef, and isn’t told');
  check(has(mar, /J doesn’t sit next|B doesn’t sit next/) === false && has(out(g, 'kazali', 'A', { A: { seatIds: ['E', 'B'], roleIds: ['marionette', 'spy'] } }), /must/), 'a Marionette away from the Kazali is pointed out');
  const n = grim(['A:kazali', 'B:chef', 'C:poisoner'], night(2));
  eq(out(n, 'kazali', 'A', { A: { seatIds: ['B'] } }).effects, [{ k: 'kill', seatId: 'B', by: 'kazali' }], 'other nights: the Kazali kills');
  eq(ask(n, 'kazali', 'A')?.count, 1, 'choosing one player');
}

// ---------------------------------------------------------------- Legion
{
  const g = grim(['A:legion', 'B:chef', 'C:legion', 'D:legion', 'E:monk'], night(2));
  eq(idle(g, 'legion', 'A'), null, 'the first living Legion stands for them all');
  check(/acts once/.test(idle(g, 'legion', 'C') ?? ''), 'the others don’t each kill');
  const o = out(g, 'legion', 'A');
  check(o.pickVictim === true && o.effects.length === 0, 'a player might die: the Storyteller picks');
  check(registerNotes(g, [seat(g, 'C')], 'minion').length === 1, 'Legion registers as a Minion too');
  const sick = grim(['A:legion!', 'B:chef', 'C:legion!'], night(2));
  check(Boolean(out(sick, 'legion', 'A').unreliable), 'every Legion poisoned: nobody dies');
  const one = grim(['A:legion!', 'B:chef', 'C:legion'], night(2));
  eq(out(one, 'legion', 'A').unreliable, undefined, 'one sober Legion is enough');
  eq(idle(grim(['A:legion', 'B:chef']), 'legion', 'A'), 'Not tonight.', 'no kill on the first night');
}

// ---------------------------------------------------------------- the Lord of Typhon
{
  const g = grim(['A:chef', 'B:poisoner', 'C:lordoftyphon', 'D:spy', 'E:monk']);
  const o = out(g, 'lordoftyphon', 'C');
  eq([o.tell, o.effects], [['B', 'D'], []], 'first night: its Minion neighbours are told they’re Minions');
  eq(NIGHT_ROLES.lordoftyphon.informs!(g, seat(g, 'C')), ['B', 'D'], 'before any question of their own');
  const bad = grim(['A:chef', 'B:poisoner', 'C:lordoftyphon', 'D:empath', 'E:monk']);
  const b = out(bad, 'lordoftyphon', 'C');
  check(b.tell!.length === 1 && has(b, /D \(the Empath\) isn’t a Minion/), 'a neighbour who isn’t a Minion is pointed out');
  const mar = out(grim(['A:chef', 'B:marionette>monk', 'C:lordoftyphon', 'D:spy', 'E:monk']), 'lordoftyphon', 'C');
  eq(mar.tell, ['D'], 'a Marionette neighbour isn’t told');
  const n = grim(['A:chef', 'B:poisoner', 'C:lordoftyphon', 'D:spy'], night(2));
  eq(out(n, 'lordoftyphon', 'C', { C: { seatIds: ['A'] } }).effects, [{ k: 'kill', seatId: 'A', by: 'lordoftyphon' }], 'other nights: it kills');
}

// ---------------------------------------------------------------- the Lleech
{
  const g = grim(['A:lleech', 'B:chef', 'C:empath', 'D:godfather']);
  const q = ask(g, 'lleech', 'A');
  check(q?.kind === 'players' && q.notSelf === true, 'first night: the Lleech chooses a host (not itself)');
  eq(out(g, 'lleech', 'A', { A: { seatIds: ['B'] } }).effects, [{ k: 'token', seatId: 'B', roleId: 'lleech', text: 'Poisoned', only: true }], 'the host is marked POISONED');
  const n = grim(['A:lleech', 'B:chef', 'C:empath', 'D:godfather', 'E:monk'], night(2));
  tok(n, 'B', 'lleech', 'Poisoned');
  eq(impaired(seat(n, 'B'), 'chef', n), 'is poisoned', 'the host is poisoned');
  eq(killOutcome(n, seat(n, 'D'), 'godfather', ['A'], false).effects, [], 'the Lleech can’t die while its host lives');
  eq(killOutcome(n, seat(n, 'A'), 'lleech', ['B'], true).effects, [{ k: 'kill', seatId: 'B', by: 'lleech' }, { k: 'kill', seatId: 'A', by: 'lleech' }], 'killing its host kills the Lleech too');
  eq(killOutcome(n, seat(n, 'A'), 'lleech', ['C'], true).effects, [{ k: 'kill', seatId: 'C', by: 'lleech' }], 'anyone else just dies');
  const sick = grim(['A:lleech!', 'B:chef', 'C:empath', 'D:godfather'], night(2));
  tok(sick, 'B', 'lleech', 'Poisoned');
  const k = killOutcome(sick, seat(sick, 'D'), 'godfather', ['B'], false);
  eq(k.effects, [{ k: 'kill', seatId: 'B', by: 'godfather' }], 'a poisoned Lleech doesn’t die with its host');
  check(k.notes.some((x) => /doesn’t die with them/.test(x)), 'and the Storyteller is told why');
  eq(killOutcome(sick, seat(sick, 'D'), 'godfather', ['A'], false).effects, [{ k: 'kill', seatId: 'A', by: 'godfather' }], 'and can die while poisoned');
}

// ---------------------------------------------------------------- the Al-Hadikhia
{
  const g = grim(['A:alhadikhia', 'B:chef', 'C:empath', 'D:monk', 'E:soldier'], night(2));
  const q = ask(g, 'alhadikhia', 'A');
  check(q?.kind === 'players' && q.count === 3 && q.optional === true, 'Al-Hadikhia may choose 3 players');
  const o = out(g, 'alhadikhia', 'A', { A: { seatIds: ['B', 'C', 'D'] } });
  eq(tokens(o.effects), ['B:1', 'C:2', 'D:3'], '1, 2 and 3 go on in order');
  check(o.pickVictim === true && has(o, /if all three choose to live, all three die/) && has(o, /tell everyone/), 'each chooses to live or die; everyone learns who');
  eq(out(g, 'alhadikhia', 'A', { A: { seatIds: [] } }).effects, [], 'or nobody');
  check(['1', '2', '3'].every((t) => NIGHTLY_TOKENS.some(([r, x]) => r === 'alhadikhia' && x === t)), 'the numbers come off at the next dusk');
  const sick = grim(['A:alhadikhia!', 'B:chef', 'C:empath', 'D:monk'], night(2));
  check(Boolean(out(sick, 'alhadikhia', 'A', { A: { seatIds: ['B', 'C', 'D'] } }).unreliable), 'a poisoned Al-Hadikhia’s choices do nothing');
  eq(idle(grim(['A:alhadikhia', 'B:chef']), 'alhadikhia', 'A'), 'Not tonight.', 'not on the first night');
}

// ---------------------------------------------------------------- Riot
{
  const g = grim(['A:riot', 'B:chef', 'C:poisoner', 'D:spy', 'E:monk'], night(2));
  eq([ask(g, 'riot', 'A'), tokens(out(g, 'riot', 'A').effects)], [null, ['A:Day 2']], 'night 2: DAY 2');
  const n3 = grim(['A:riot', 'B:chef', 'C:poisoner', 'D:spy+', 'E:monk'], night(3));
  tok(n3, 'A', 'riot', 'Day 2');
  const o = out(n3, 'riot', 'A');
  eq(o.effects.filter((e) => e.k === 'become'), [{ k: 'become', seatId: 'C', roleId: 'riot' }, { k: 'become', seatId: 'D', roleId: 'riot' }], 'night 3: the Minions become Riot');
  eq(o.tell, ['C'], 'the living ones are told');
  check(has(o, /This must happen/), 'and day 3’s riot is explained');
  const sick = grim(['A:riot!', 'B:chef', 'C:poisoner'], night(3));
  check(out(sick, 'riot', 'A').effects.some((e) => e.k === 'become'), 'this must happen: even a poisoned Riot');
  check(idle(grim(['A:riot', 'B:chef'], night(4)), 'riot', 'A') !== null, 'nothing after day 3');
  // The jinxes with the Sage, the Banshee and the rest: Riot chooses a player each night.
  const sage = grim(['A:riot', 'B:sage', 'C:chef', 'D:banshee', 'E:poisoner'], night(2));
  eq(ask(sage, 'riot', 'A')?.only, 'alive', 'with a Sage in play, Riot chooses an alive player');
  const s = out(sage, 'riot', 'A', { A: { seatIds: ['B'] } }, seeded(3));
  check(s.to[0] === 'B' && s.panels[0].seatIds.includes('A') && s.panels[0].seatIds.length === 2, 'a chosen Sage learns the Demon is 1 of 2 players, without dying');
  check(s.alt !== undefined && !s.alt.panels[0].seatIds.includes('A'), 'with two non-Demons to show instead');
  check(out(sage, 'riot', 'A', { A: { seatIds: ['D'] } }).effects.some((e) => e.k === 'kill' && e.seatId === 'D'), 'a chosen Banshee dies');
  check(has(out(sage, 'riot', 'A', { A: { seatIds: ['C'] } }), /nothing happens/), 'anyone else: nothing');
}

// ---------------------------------------------------------------- the Leviathan
{
  const g = grim(['A:leviathan', 'B:chef', 'C:poisoner', 'D:monk']);
  const f = out(g, 'leviathan', 'A');
  check(tokens(f.effects)[0] === 'A:Day 1' && has(f, /Announce at dawn that the Leviathan is in play/), 'first night: DAY 1, and everyone is told');
  const n3 = grim(['A:leviathan', 'B:chef+', 'C:poisoner', 'D:monk'], night(3, { executedToday: 'B', executed: 'B' }));
  tok(n3, 'A', 'leviathan', 'Day 2');
  const o = out(n3, 'leviathan', 'A');
  eq(tokens(o.effects), ['A:Day 3', 'B:Good Player Executed'], 'DAY 3, and a good player executed today is marked');
  check(has(o, /the 1st/), 'the 1st');
  tok(n3, 'D', 'leviathan', 'Good Player Executed');
  check(has(out(n3, 'leviathan', 'A'), /evil wins/), 'a 2nd good player executed: evil wins');
  const sick = grim(['A:leviathan!', 'B:chef+', 'C:poisoner', 'D:monk'], night(3, { executedToday: 'B', executed: 'B' }));
  tok(sick, 'D', 'leviathan', 'Good Player Executed');
  check(has(out(sick, 'leviathan', 'A'), /doesn’t win/), 'unless the Leviathan is drunk or poisoned');
  const evilHanged = grim(['A:leviathan', 'B:chef', 'C:poisoner+'], night(3, { executedToday: 'C', executed: 'C' }));
  eq(tokens(out(evilHanged, 'leviathan', 'A').effects), ['A:Day 3'], 'an evil player executed doesn’t count');
  check(has(out(grim(['A:leviathan', 'B:chef'], night(6)), 'leviathan', 'A'), /evil wins/), 'after day 5, evil wins');
  const rk = grim(['A:leviathan', 'B:ravenkeeper', 'C:chef'], night(2));
  check(ask(rk, 'leviathan', 'A') !== null && has(out(rk, 'leviathan', 'A', { A: { seatIds: ['B'] } }), /without dying/), 'the Ravenkeeper jinx: a chosen Ravenkeeper acts without dying');
  eq(ask(grim(['A:leviathan', 'B:chef'], night(2)), 'leviathan', 'A'), null, 'otherwise the Leviathan isn’t asked anything');
}

// ---------------------------------------------------------------- no rule for day-only characters
check(!NIGHT_ROLES.psychopath && !NIGHT_ROLES.goblin && !NIGHT_ROLES.boomdandy, 'the Psychopath, Goblin and Boomdandy have no night step');

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
