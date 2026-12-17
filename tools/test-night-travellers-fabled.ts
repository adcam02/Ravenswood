// Checks the automated night's Travellers and Fabled/Loric (src/night/roles/travellers.ts and fabled.ts): who wakes,
// what they're asked, what follows, the false answer, a drunk or poisoned holder, and the hooks they reach other
// characters through. Run with: node --experimental-strip-types tools/test-night-travellers-fabled.ts
import { readFileSync } from 'node:fs';
import {
  fabledSeat,
  idleWhy,
  impaired,
  killOutcome,
  nightOutcome,
  NIGHT_ROLES,
  NIGHTLY_TOKENS,
  protectedFrom,
  type Choice,
  type Grim,
  type NightEffect,
  type NightOutcome,
  type NSeat,
} from '../src/night/rules.ts';
import { fibbinMight, noMoreEvil } from '../src/night/roles/fabled.ts';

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

const ROLES = JSON.parse(readFileSync(new URL('../src/data/roles.json', import.meta.url), 'utf8')) as { id: string; name: string; team: string }[];
const ROLE = new Map(ROLES.map((r) => [r.id, r]));
const SCRIPT = [
  'washerwoman', 'librarian', 'investigator', 'chef', 'empath', 'fortuneteller', 'undertaker', 'monk', 'ravenkeeper', 'virgin', 'slayer', 'soldier', 'mayor',
  'butler', 'drunk', 'recluse', 'saint', 'poisoner', 'spy', 'scarletwoman', 'baron', 'imp',
  'thief', 'bureaucrat', 'barista', 'harlot', 'cacklejack', 'bonecollector', 'apprentice', 'gunslinger',
];
const script = SCRIPT.map((id) => ({ id, team: ROLE.get(id)!.team, name: ROLE.get(id)!.name })) as Grim['script'];

/**
 * A circle from "name:role", clockwise, with the team from roles.json (Travellers as 'traveller', as the game's
 * grimoire gives them). Flags: "+" dead, "!" poisoned, "*" evil, "%" good, ">shown" what they think they are.
 */
function grim(spec: string[], o: Partial<Grim> = {}): Grim {
  const seats = spec.map((x) => {
    const [name, rest] = x.split(':');
    const [roleId, shown] = rest.replace(/[+!*%]/g, '').split('>');
    const team = (ROLE.get(roleId)?.team ?? null) as NSeat['team'];
    return {
      id: name,
      name,
      roleId,
      shownRoleId: shown ?? null,
      team,
      evil: rest.includes('*') || (!rest.includes('%') && (team === 'minion' || team === 'demon')),
      dead: rest.includes('+'),
      reminders: rest.includes('!') ? [{ roleId: 'poisoner', text: 'Poisoned' }] : [],
    } satisfies NSeat;
  });
  return { seats, night: 1, first: true, script, executed: null, diedToday: [], diedTonight: [], ...o };
}
const other = { first: false, night: 2 };
/** A random source that always gives the same sequence. */
const seeded = (n = 1) => () => {
  n = (n * 16807) % 2147483647;
  return n / 2147483647;
};
const seat = (g: Grim, id: string) => g.seats.find((s) => s.id === id)!;
const tok = (g: Grim, id: string, roleId: string, text: string) => void seat(g, id).reminders.push({ roleId, text });
const holderOf = (g: Grim, holder: string) => (holder.startsWith('fabled:') ? fabledSeat(holder.slice(7)) : seat(g, holder));
const out = (g: Grim, role: string, holder: string, choices: Record<string, Choice> = {}, seed = 1): NightOutcome => NIGHT_ROLES[role].outcome!(g, holderOf(g, holder), choices, seeded(seed));
const idle = (g: Grim, role: string, holder: string) => idleWhy(g, role, holderOf(g, holder));
const tokens = (effects: NightEffect[] | undefined) => (effects ?? []).map((e) => (e.k === 'token' ? `${e.seatId}:${e.text}` : e.k === 'untoken' ? `-${e.text}` : e.k === 'become' || e.k === 'shown' ? `${e.seatId}=${e.k}` : e.k));
const nightly = (role: string, text: string) => NIGHTLY_TOKENS.some(([r, t]) => r === role && t === text);

// ================================================================ Travellers

// ---------------------------------------------------------------- the Thief and the Bureaucrat
for (const [role, text] of [['thief', 'Negative Vote'], ['bureaucrat', '3 Votes']]) {
  const g = grim(['A:imp', 'B:' + role, 'C:chef', 'D:poisoner', 'E:empath']);
  eq(idle(g, role, 'B'), null, `${role}: wakes on the first night`);
  eq(idle(grim(['A:imp', 'B:' + role, 'C:chef'], other), role, 'B'), null, `${role}: and every night after`);
  check(idle(grim(['A:imp', `B:${role}+`, 'C:chef'], other), role, 'B') !== null, `${role}: a dead one sleeps`);
  const ask = NIGHT_ROLES[role].ask!(g, seat(g, 'B'), seat(g, 'B'));
  check(ask?.kind === 'players' && ask.count === 1 && ask.notSelf === true, `${role}: chooses a player, not themselves`);
  eq(out(g, role, 'B', { B: { seatIds: ['C'] } }).effects, [{ k: 'token', seatId: 'C', roleId: role, text, only: true }], `${role}: the reminder goes on the player chosen`);
  check(nightly(role, text), `${role}: the reminder comes off at the next dusk`);
  const sick = grim(['A:imp', `B:${role}!`, 'C:chef']);
  const o = out(sick, role, 'B', { B: { seatIds: ['C'] } });
  eq([o.effects, Boolean(o.unreliable), tokens(o.alt?.effects)], [[], true, [`C:${text}`]], `${role} poisoned: no reminder (or one anyway, if the Storyteller says)`);
  eq(out(g, role, 'B', {}).effects, [], `${role}: choosing nobody does nothing`);
}

// ---------------------------------------------------------------- the Barista
{
  const g = grim(['A:imp', 'B:barista', 'C:chef', 'D:poisoner', 'E:empath', 'F:thief']);
  eq(NIGHT_ROLES.barista.askers!(g, seat(g, 'B')), [], 'Barista: nobody is asked (the Storyteller chooses)');
  eq(idle(g, 'barista', 'B'), null, 'Barista: acts on the first night');
  eq(idle(grim(['A:imp', 'B:barista', 'C:chef'], other), 'barista', 'B'), null, 'Barista: and every night after');
  check(idle(grim(['A:imp', 'B:barista+', 'C:chef'], other), 'barista', 'B') !== null, 'Barista: a dead Barista does nothing');
  const seen = new Set<string>();
  for (let i = 1; i <= 12; i++) {
    const o = out(g, 'barista', 'B', {}, i * 13);
    const t = o.to[0];
    const effect = o.effects[0] as Extract<NightEffect, { k: 'token' }>;
    seen.add(effect.text);
    check(o.to.length === 1 && !['B', 'F'].includes(t) && !seat(g, t).dead, `Barista (${i}): a living player other than the Barista (and not a Traveller) is chosen`);
    eq([effect.seatId, effect.roleId], [t, 'barista'], `Barista (${i}): their reminder goes on the chosen player`);
    eq(o.panels[0], { card: 'selectedYou', signs: [effect.text === 'Sober & Healthy' ? 'n1' : 'n2'], roleIds: ['barista'], seatIds: [], text: '' }, `Barista (${i}): they're shown THIS CHARACTER SELECTED YOU, the Barista and which (fingers)`);
    const alt = o.alt?.effects[0] as Extract<NightEffect, { k: 'token' }> | undefined;
    check(alt !== undefined && alt.text !== effect.text && o.alt!.panels[0].signs[0] !== o.panels[0].signs[0], `Barista (${i}): the other choice is offered too`);
  }
  eq([...seen].sort(), ['Acts Twice', 'Sober & Healthy'], 'Barista: suggests either of the two');
  check(nightly('barista', 'Sober & Healthy') && nightly('barista', 'Acts Twice'), 'Barista: its reminders last until dusk');
  const sick = grim(['A:imp', 'B:barista!', 'C:chef', 'D:poisoner']);
  const o = out(sick, 'barista', 'B', {}, 3);
  eq([o.to.length, o.effects, o.unreliable, tokens(o.alt?.effects).length], [1, [], 'is poisoned', 1], 'Barista poisoned: the player is still told, but nothing happens (unless the Storyteller says)');
  // Sober and healthy outranks the Poisoner (the kit checks the reminder), so their information is good.
  const s = grim(['A:imp', 'B:barista', 'C:empath!', 'D:poisoner', 'E:chef'], other);
  tok(s, 'C', 'barista', 'Sober & Healthy');
  eq(impaired(seat(s, 'C'), 'empath', s), null, 'Barista: a SOBER & HEALTHY player is not poisoned');
  eq(nightOutcome('empath', s, seat(s, 'C'), {}, seeded()).unreliable, undefined, 'Barista: and their information is not flagged');
}

// ---------------------------------------------------------------- the Harlot
{
  const g = grim(['A:imp', 'B:harlot', 'C:chef', 'D:spy', 'E:empath', 'F:soldier'], other);
  eq(idle(grim(['A:imp', 'B:harlot', 'C:chef']), 'harlot', 'B'), 'Not tonight.', 'Harlot: not on the first night');
  eq(idle(g, 'harlot', 'B'), null, 'Harlot: wakes on other nights');
  check(idle(grim(['A:imp', 'B:harlot+', 'C:chef'], other), 'harlot', 'B') !== null, 'Harlot: a dead Harlot sleeps');
  const askers = NIGHT_ROLES.harlot.askers!;
  eq(askers(g, seat(g, 'B')), ['B'], 'Harlot: only the Harlot is asked at first');
  eq((askers as (g: Grim, h: NSeat, c?: Record<string, Choice>) => string[])(g, seat(g, 'B'), { B: { seatIds: ['C'] } }), ['B', 'C'], 'Harlot: then the player chosen (once the night can ask them)');
  const ask = NIGHT_ROLES.harlot.ask!(g, seat(g, 'B'), seat(g, 'B'));
  check(ask?.kind === 'players' && ask.count === 1 && ask.only === 'alive' && !ask.notSelf, 'Harlot: chooses a living player');
  eq(NIGHT_ROLES.harlot.ask!(g, seat(g, 'C'), seat(g, 'B'))?.kind, 'yesno', 'Harlot: the player chosen is asked whether they agree');
  eq(out(g, 'harlot', 'B').to, [], 'Harlot: choosing nobody does nothing');
  const o = out(g, 'harlot', 'B', { B: { seatIds: ['C'] } });
  eq([o.to, o.panels[0].card, o.panels[0].roleIds, o.panels[0].seatIds], [['B'], 'thisPlayerIs', ['chef'], ['C']], 'Harlot: learns the character of the player chosen');
  check(o.notes.some((n) => /Ask C first/.test(n)) && o.pickVictim === true && o.effects.length === 0, 'Harlot: the Storyteller asks them first, and chooses whether both die');
  check(o.alt !== undefined && o.alt.panels[0].roleIds[0] !== 'chef', 'Harlot: a false character is ready');
  const no = out(g, 'harlot', 'B', { B: { seatIds: ['C'] }, C: { answer: false } });
  eq([no.to, no.effects, Boolean(no.pickVictim)], [[], [], false], 'Harlot: if they say no, nothing is learnt and nobody dies');
  const yes = out(g, 'harlot', 'B', { B: { seatIds: ['C'] }, C: { answer: true } });
  check(yes.to[0] === 'B' && !yes.notes.some((n) => /first/.test(n)), 'Harlot: if they say yes, no need to ask by hand');
  check(out(g, 'harlot', 'B', { B: { seatIds: ['D'] } }).notes.some((n) => /Spy/.test(n)), 'Harlot: a Spy might register as something else');
  const sick = grim(['A:imp', 'B:harlot!', 'C:chef'], other);
  const p = nightOutcome('harlot', sick, seat(sick, 'B'), { B: { seatIds: ['C'] } }, seeded());
  check(p.unreliable === 'is poisoned' && !p.pickVictim && p.notes.some((n) => /nobody dies/.test(n)), 'Harlot poisoned: the character may be wrong, and nobody dies of it');
  const storm = grim(['A:imp', 'B:harlot', 'C:chef'], { ...other, fabled: ['stormcatcher'] });
  tok(storm, 'C', 'stormcatcher', 'Stormcaught');
  check(out(storm, 'harlot', 'B', { B: { seatIds: ['C'] } }).notes.some((n) => /C is stormcaught.*can’t die/.test(n)), 'Harlot: a player who can’t die of it is pointed out (the Storm Catcher)');
}

// ---------------------------------------------------------------- the Cacklejack
{
  const g = grim(['A:imp', 'B:cacklejack', 'C:chef', 'D:poisoner', 'E:empath', 'F:thief'], other);
  eq(idle(grim(['A:imp', 'B:cacklejack', 'C:chef']), 'cacklejack', 'B'), 'Not tonight.', 'Cacklejack: not on the first night');
  check(/NOT ME/.test(idle(g, 'cacklejack', 'B') ?? ''), 'Cacklejack: nothing tonight if they chose nobody today');
  tok(g, 'C', 'cacklejack', 'Not Me');
  eq(idle(g, 'cacklejack', 'B'), null, 'Cacklejack: acts once someone is marked NOT ME');
  eq(NIGHT_ROLES.cacklejack.askers!(g, seat(g, 'B')), [], 'Cacklejack: nobody is asked (the Storyteller chooses)');
  for (let i = 1; i <= 8; i++) {
    const o = out(g, 'cacklejack', 'B', {}, i * 7);
    const become = o.effects.find((e) => e.k === 'become') as Extract<NightEffect, { k: 'become' }>;
    const t = seat(g, become.seatId);
    check(!['B', 'C', 'F'].includes(t.id), `Cacklejack (${i}): not the player chosen, the Cacklejack or a Traveller`);
    check(ROLE.get(become.roleId)!.team === t.team && become.roleId !== t.roleId && !g.seats.some((s) => s.roleId === become.roleId), `Cacklejack (${i}): a new character of their team, not in play`);
    eq([o.tell, tokens(o.effects).at(-1)], [[t.id], '-Not Me'], `Cacklejack (${i}): they're told, and NOT ME comes off`);
  }
  check(!nightly('cacklejack', 'Not Me'), 'Cacklejack: NOT ME isn’t cleared at dusk (it’s placed by day for the night)');
  const sick = grim(['A:imp', 'B:cacklejack!', 'C:chef', 'D:empath'], other);
  tok(sick, 'C', 'cacklejack', 'Not Me');
  const o = out(sick, 'cacklejack', 'B');
  eq([tokens(o.effects), o.tell, o.unreliable, tokens(o.alt?.effects)], [['-Not Me'], undefined, 'is poisoned', ['D=become', '-Not Me']], 'Cacklejack poisoned: nobody changes (unless the Storyteller says)');
}

// ---------------------------------------------------------------- the Bone Collector
{
  const g = grim(['A:imp', 'B:bonecollector', 'C:chef+', 'D:poisoner', 'E:empath'], other);
  eq(idle(grim(['A:imp', 'B:bonecollector', 'C:chef+']), 'bonecollector', 'B'), 'Not tonight.', 'Bone Collector: not on the first night');
  eq(idle(g, 'bonecollector', 'B'), null, 'Bone Collector: wakes while someone is dead');
  check(idle(grim(['A:imp', 'B:bonecollector', 'C:chef'], other), 'bonecollector', 'B') !== null, 'Bone Collector: sleeps with nobody dead');
  const ask = NIGHT_ROLES.bonecollector.ask!(g, seat(g, 'B'), seat(g, 'B'));
  check(ask?.kind === 'players' && ask.only === 'dead' && ask.optional === true, 'Bone Collector: may choose a dead player');
  eq(out(g, 'bonecollector', 'B').effects, [], 'Bone Collector: choosing nobody keeps the ability');
  eq(tokens(out(g, 'bonecollector', 'B', { B: { seatIds: ['C'] } }).effects), ['B:No Ability', 'C:Has Ability'], 'Bone Collector: the dead player has their ability, and it’s used up');
  eq(out(g, 'bonecollector', 'B', { B: { seatIds: ['E'] } }).effects, [], 'Bone Collector: a living player can’t be chosen');
  check(nightly('bonecollector', 'Has Ability') && !nightly('bonecollector', 'No Ability'), 'Bone Collector: HAS ABILITY lasts until dusk, NO ABILITY for good');
  tok(g, 'B', 'bonecollector', 'No Ability');
  check(idle(g, 'bonecollector', 'B') !== null, 'Bone Collector: once per game');
  const sick = grim(['A:imp', 'B:bonecollector!', 'C:chef+'], other);
  const o = out(sick, 'bonecollector', 'B', { B: { seatIds: ['C'] } });
  eq([tokens(o.effects), o.unreliable, tokens(o.alt?.effects)], [['B:No Ability'], 'is poisoned', ['B:No Ability', 'C:Has Ability']], 'Bone Collector poisoned: used up, but nothing comes back');
}

// ---------------------------------------------------------------- the Apprentice
{
  const g = grim(['A:imp', 'B:apprentice', 'C:chef', 'D:poisoner', 'E:empath']);
  eq(idle(grim(['A:imp', 'B:apprentice'], other), 'apprentice', 'B'), 'Not tonight.', 'Apprentice: only on their first night');
  eq(idle(g, 'apprentice', 'B'), null, 'Apprentice: acts on the first night');
  eq(NIGHT_ROLES.apprentice.askers!(g, seat(g, 'B')), [], 'Apprentice: nobody is asked (the Storyteller chooses)');
  for (let i = 1; i <= 6; i++) {
    const o = out(g, 'apprentice', 'B', {}, i * 11);
    const become = o.effects.find((e) => e.k === 'become') as Extract<NightEffect, { k: 'become' }>;
    check(ROLE.get(become.roleId)!.team === 'townsfolk' && !['chef', 'empath'].includes(become.roleId), `Apprentice (${i}): a good Apprentice gains a Townsfolk ability not in play`);
    eq([tokens(o.effects)[0], o.tell], ['B:Is The Apprentice', ['B']], `Apprentice (${i}): marked IS THE APPRENTICE and told`);
  }
  const evil = grim(['A:imp', 'B:apprentice*', 'C:chef', 'D:poisoner']);
  const e = out(evil, 'apprentice', 'B').effects.find((x) => x.k === 'become') as Extract<NightEffect, { k: 'become' }>;
  check(ROLE.get(e.roleId)!.team === 'minion' && e.roleId !== 'poisoner', 'Apprentice: an evil Apprentice gains a Minion ability');
  const sick = grim(['A:imp', 'B:apprentice!', 'C:chef']);
  const o = out(sick, 'apprentice', 'B');
  eq([tokens(o.effects), o.tell, o.unreliable, tokens(o.alt?.effects)], [['B:Is The Apprentice', 'B=shown'], ['B'], 'is poisoned', ['B:Is The Apprentice', 'B=become']], 'Apprentice poisoned: told, but only thinks they have it');
  tok(g, 'B', 'apprentice', 'Is The Apprentice');
  check(idle(g, 'apprentice', 'B') !== null, 'Apprentice: not again once they have it');
}

// ================================================================ Fabled and Loric

// ---------------------------------------------------------------- the Angel and the Buddhist
{
  const g = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner', 'E:empath'], { fabled: ['angel', 'buddhist'] });
  eq(idle(g, 'angel', 'fabled:angel'), null, 'Angel: a step on the first night');
  eq(idle(grim(['A:imp'], { ...other, fabled: ['angel'] }), 'angel', 'fabled:angel'), 'Not tonight.', 'Angel: only then');
  const o = out(g, 'angel', 'fabled:angel');
  check(o.to.length === 0 && o.notes.some((n) => /PROTECTED/.test(n)), 'Angel: the Storyteller announces who is protected');
  const night = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner', 'E:empath'], { ...other, fabled: ['angel'] });
  tok(night, 'C', 'angel', 'Protected');
  const k = killOutcome(night, seat(night, 'A'), 'imp', ['C'], true);
  check(tokens(k.effects).includes('kill') && k.notes.some((n) => /protected by the Angel.*the Imp, A/.test(n)), 'Angel: a protected player killed: something bad might happen to the Imp');
  check(!killOutcome(night, seat(night, 'A'), 'imp', ['E'], true).notes.some((n) => /Angel/.test(n)), 'Angel: nothing for an unprotected player');
  const gone = grim(['A:imp', 'B:monk', 'C:chef'], other);
  tok(gone, 'C', 'angel', 'Protected');
  check(!killOutcome(gone, seat(gone, 'A'), 'imp', ['C'], true).notes.some((n) => /Angel/.test(n)), 'Angel: not in play, no reminder');
  check(out(g, 'buddhist', 'fabled:buddhist').notes.some((n) => /veteran/.test(n)), 'Buddhist: the Storyteller announces who is affected');
}

// ---------------------------------------------------------------- the Duchess
{
  const g = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner', 'E:empath', 'F:recluse'], { ...other, fabled: ['duchess'] });
  eq(idle(grim(['A:imp'], { fabled: ['duchess'] }), 'duchess', 'fabled:duchess'), 'Not tonight.', 'Duchess: not on the first night');
  check(/VISITOR/.test(idle(g, 'duchess', 'fabled:duchess') ?? ''), 'Duchess: nothing if nobody visited');
  tok(g, 'B', 'duchess', 'Visitor');
  tok(g, 'D', 'duchess', 'Visitor');
  tok(g, 'E', 'duchess', 'False Info');
  eq(idle(g, 'duchess', 'fabled:duchess'), null, 'Duchess: the visitors wake');
  const o = nightOutcome('duchess', g, fabledSeat('duchess'), {}, seeded());
  eq([o.to, o.panels[0].card, o.panels[0].roleIds], [['B', 'D', 'E'], 'selectedYou', ['duchess']], 'Duchess: each visitor is shown THIS CHARACTER SELECTED YOU and the Duchess');
  eq([o.extra?.B[0].signs, o.extra?.D[0].signs], [['n1'], ['n1']], 'Duchess: one visitor (the Poisoner) is evil');
  check(o.extra?.E[0].signs[0] !== 'n1' && /^n[0-3]$/.test(o.extra?.E[0].signs[0] ?? ''), 'Duchess: the one marked FALSE INFO gets a false number');
  eq([tokens(o.effects), o.unreliable], [['-Visitor', '-False Info'], undefined], 'Duchess: the marks come off for tomorrow, and nothing is flagged');
  check(!nightly('duchess', 'Visitor') && !nightly('duchess', 'False Info'), 'Duchess: the marks aren’t cleared at dusk (they’re placed by day)');
  const h = grim(['A:imp', 'B:monk', 'C:recluse', 'D:chef'], { ...other, fabled: ['duchess'] });
  tok(h, 'B', 'duchess', 'Visitor');
  tok(h, 'C', 'duchess', 'Visitor');
  const p = out(h, 'duchess', 'fabled:duchess', {}, 5);
  const liars = ['B', 'C'].filter((id) => p.extra?.[id][0].signs[0] !== 'n0');
  check(liars.length === 1 && p.notes.some((n) => /picked/.test(n)), 'Duchess: with nobody marked FALSE INFO, one visitor is picked to get it');
  check(p.notes.some((n) => /Recluse/.test(n)), 'Duchess: a Recluse visitor might register as evil');
}

// ---------------------------------------------------------------- the Toymaker
{
  const g = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner', 'E:empath'], { fabled: ['toymaker'] });
  const o = out(g, 'toymaker', 'fabled:toymaker');
  eq(tokens(o.effects), ['A:Final Night: No Attack'], 'Toymaker: the Demon is marked FINAL NIGHT: NO ATTACK');
  check(o.notes.some((n) => /Only 5 players.*Minion info and Demon info/.test(n)), 'Toymaker: the evil team get their information with fewer than 7');
  const late = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner', 'E:empath'], { ...other, fabled: ['toymaker'] });
  check(/FINAL NIGHT/.test(idle(late, 'toymaker', 'fabled:toymaker') ?? ''), 'Toymaker: nothing to do once the Demon has chosen not to attack');
  tok(late, 'A', 'toymaker', 'Final Night: No Attack');
  check(/couldn’t end/.test(idle(late, 'toymaker', 'fabled:toymaker') ?? ''), 'Toymaker: nothing to do while an attack couldn’t end the game');
  eq(idle(late, 'imp', 'A'), null, 'Toymaker: so the Demon wakes');
  const end = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner+', 'E:empath+'], { ...other, fabled: ['toymaker'] });
  tok(end, 'A', 'toymaker', 'Final Night: No Attack');
  eq(idle(end, 'toymaker', 'fabled:toymaker'), null, 'Toymaker: an attack could end the game (3 alive)');
  check(/Toymaker/.test(idle(end, 'imp', 'A') ?? ''), 'Toymaker: the marked Demon doesn’t wake');
  check(out(end, 'toymaker', 'fabled:toymaker').notes.some((n) => /doesn’t wake/.test(n)), 'Toymaker: and the Storyteller is told');
  const noFabled = grim(['A:imp', 'B:monk', 'C:chef'], other);
  tok(noFabled, 'A', 'toymaker', 'Final Night: No Attack');
  eq(idle(noFabled, 'imp', 'A'), null, 'Toymaker: not in play, the Demon wakes');
  eq(idle(grim(['A:imp', 'B:monk', 'C:chef', 'D:thief', 'E:harlot'], { ...other, fabled: ['toymaker'] }), 'toymaker', 'fabled:toymaker'), 'No living Demon is marked FINAL NIGHT: NO ATTACK.', 'Toymaker: Travellers don’t count towards the end');
}

// ---------------------------------------------------------------- the Storm Catcher
{
  const g = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner', 'E:empath', 'F:thief*'], { fabled: ['stormcatcher'] });
  eq(idle(g, 'stormcatcher', 'fabled:stormcatcher'), null, 'Storm Catcher: a step on the first night');
  for (let i = 1; i <= 5; i++) {
    const o = nightOutcome('stormcatcher', g, fabledSeat('stormcatcher'), {}, seeded(i * 3));
    const t = seat(g, o.panels[0].seatIds[0]);
    eq(o.to, ['A', 'D', 'F'], `Storm Catcher (${i}): every evil player learns it`);
    check(o.panels[0].card === 'thisPlayerIs' && o.panels[0].roleIds[0] === t.roleId && !t.evil, `Storm Catcher (${i}): a good character in play, and its player`);
    eq(tokens(o.effects), [`${t.id}:Stormcaught`], `Storm Catcher (${i}): marked STORMCAUGHT`);
    check(o.alt?.panels[0].card === 'notInPlay' && !g.seats.some((s) => s.roleId === o.alt!.panels[0].roleIds[0]), `Storm Catcher (${i}): or a character not in play`);
  }
  tok(g, 'E', 'stormcatcher', 'Stormcaught');
  const o = out(g, 'stormcatcher', 'fabled:stormcatcher');
  eq([o.panels[0].seatIds, o.panels[0].roleIds, o.effects, tokens(o.alt?.effects)], [['E'], ['empath'], [], ['-Stormcaught']], 'Storm Catcher: the reminder already down is followed');
  const night = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner'], { ...other, fabled: ['stormcatcher'] });
  tok(night, 'C', 'stormcatcher', 'Stormcaught');
  const k = killOutcome(night, seat(night, 'A'), 'imp', ['C'], true);
  check(k.effects.length === 0 && k.notes.some((n) => /stormcaught/.test(n)), 'Storm Catcher: the Demon can’t kill them');
  eq(killOutcome(night, seat(night, 'D'), 'poisoner', ['C'], false).effects, [], 'Storm Catcher: nor can any other night kill');
  check(protectedFrom(night, seat(night, 'C'), { by: 'slayer', demon: false, night: false }) !== null, 'Storm Catcher: nor a day kill by an ability');
  eq(protectedFrom(night, seat(night, 'C'), { by: 'execution', demon: false, night: false }), null, 'Storm Catcher: but they can be executed');
  const off = grim(['A:imp', 'B:monk', 'C:chef'], other);
  tok(off, 'C', 'stormcatcher', 'Stormcaught');
  eq(killOutcome(off, seat(off, 'A'), 'imp', ['C'], true).effects, [{ k: 'kill', seatId: 'C', by: 'imp' }], 'Storm Catcher: not in play, no protection');
}

// ---------------------------------------------------------------- the Tor
{
  const g = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner', 'E:empath'], { fabled: ['tor'] });
  check(out(g, 'tor', 'fabled:tor').notes.some((n) => /skip Minion info and Demon info/.test(n)), 'Tor: the first night skips the evil team’s information');
  const quiet = grim(['A:imp', 'B:monk', 'C:chef'], { ...other, fabled: ['tor'] });
  eq(idle(quiet, 'tor', 'fabled:tor'), 'Nobody died tonight.', 'Tor: nothing if nobody died tonight');
  check(NIGHT_ROLES.tor.late === true, 'Tor: waits for the night’s deaths');
  const one = grim(['A:imp', 'B:drunk>monk+', 'C:chef'], { ...other, fabled: ['tor'], diedTonight: ['B'] });
  eq(idle(one, 'tor', 'fabled:tor'), null, 'Tor: someone died tonight');
  const o = nightOutcome('tor', one, fabledSeat('tor'), {}, seeded());
  eq([o.to, o.panels], [['B'], [{ card: 'youAre', signs: ['good'], roleIds: ['drunk'], seatIds: [], text: '' }]], 'Tor: they learn their real character and alignment');
  const two = grim(['A:imp', 'B:monk+', 'C:poisoner+'], { ...other, fabled: ['tor'], diedTonight: ['B', 'C'] });
  const p = out(two, 'tor', 'fabled:tor');
  eq([p.to, p.panels[0].card, p.extra?.B[0].roleIds, p.extra?.B[0].signs, p.extra?.C[0].roleIds, p.extra?.C[0].signs], [['B', 'C'], 'youAre', ['monk'], ['good'], ['poisoner'], ['evil']], 'Tor: two deaths, each sees only their own');
}

// ---------------------------------------------------------------- the Hindu
{
  const g = grim(['A:imp', 'B:monk', 'C:chef', 'D:poisoner', 'E:empath'], { ...other, fabled: ['hindu'] });
  const k = killOutcome(g, seat(g, 'A'), 'imp', ['C'], true);
  check(tokens(k.effects).includes('kill') && k.notes.some((n) => /Hindu.*reincarnated.*good/.test(n)), 'Hindu: one of the first 4 to die comes back as a Traveller');
  const late = grim(['A:imp', 'B:monk+', 'C:chef', 'D:poisoner+', 'E:empath+', 'F:soldier+', 'G:saint'], { ...other, fabled: ['hindu'] });
  check(!killOutcome(late, seat(late, 'A'), 'imp', ['C'], true).notes.some((n) => /Hindu/.test(n)), 'Hindu: not after 4 have died');
}

// ---------------------------------------------------------------- the Fibbin and the Spirit of Ivory (for hooks to come)
{
  const g = grim(['A:imp', 'B:monk', 'C:chef'], { fabled: ['fibbin', 'spiritofivory'] });
  check(fibbinMight(g, seat(g, 'B')) !== null, 'Fibbin: a good player’s information might be wrong');
  eq(fibbinMight(g, seat(g, 'A')), null, 'Fibbin: not an evil player’s');
  tok(g, 'C', 'fibbin', 'No Ability');
  eq(fibbinMight(g, seat(g, 'B')), null, 'Fibbin: once per game');
  eq(fibbinMight(grim(['A:imp', 'B:monk']), seat(grim(['A:imp', 'B:monk']), 'B')), null, 'Fibbin: not in play');
  eq(noMoreEvil(g), null, 'Spirit of Ivory: a first extra evil player is allowed');
  tok(g, 'B', 'spiritofivory', 'No More Evil');
  check(noMoreEvil(g) !== null, 'Spirit of Ivory: no more after that');
}

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
