import { falsified, impaired, inPlay, setRules, type Choice, type Grim, type NightOutcome, type NightRole, type NSeat } from './kit.ts';
import { BMR } from './roles/bmr.ts';
import { CAROUSEL_EVIL } from './roles/carousel-evil.ts';
import { CAROUSEL_GOOD } from './roles/carousel-good.ts';
import { FABLED, fibbinMight } from './roles/fabled.ts';
import { SNV } from './roles/snv.ts';
import { TB } from './roles/tb.ts';
import { TRAVELLERS } from './roles/travellers.ts';

/**
 * The automated night's rules, character by character: what each one is asked tonight, and what the grimoire says
 * should follow from their answer (the information to show, the reminder tokens to place, who dies). The toolkit
 * they share is in ./kit.ts and the characters in ./roles/, one file per edition. Pure: it works from a plain picture
 * of the grimoire (`Grim`) and changes nothing, so tools/test-night-rules.ts can check it. The Storyteller always has
 * the last word: these are only suggestions.
 */

export * from './kit.ts';

export const NIGHT_ROLES: Record<string, NightRole> = { ...TB, ...BMR, ...SNV, ...CAROUSEL_GOOD, ...CAROUSEL_EVIL, ...TRAVELLERS, ...FABLED };
setRules(NIGHT_ROLES);

/** Why nobody wakes for this holder tonight (dead, not tonight, nothing happened), or null. */
export function idleWhy(grim: Grim, roleId: string, holder: NSeat): string | null {
  const role = NIGHT_ROLES[roleId];
  if (!role) return null;
  const own = role.idle?.(grim, holder);
  if (own !== undefined && own !== null) return own;
  // The dead don't wake, except those whose ability is about dying (who say so in their own rule).
  // (A dead player given their ability back, by the Bone Collector or the Vigormortis, still wakes.)
  const revived = holder.reminders.some((r) => r.text === 'Has Ability' && (r.roleId === 'bonecollector' || r.roleId === 'vigormortis'));
  if (holder.dead && !role.wakesDead && !revived) return `${holder.name} is dead.`;
  // Something in play stops them waking tonight (the Exorcist's chosen Demon).
  for (const s of inPlay(grim)) {
    const why = NIGHT_ROLES[s.roleId ?? '']?.blocks?.(grim, s, holder, roleId);
    if (why) return why;
  }
  return null;
}

/**
 * A step's suggestion, as the Storyteller sees it: the character's own rule, then what the rest of the grimoire does
 * to it. Information for someone drunk or poisoned (by a token, or by something in play like the No Dashii) is
 * flagged as possibly wrong, and information the Vortox makes false is given false unless the Storyteller says not.
 */
export function nightOutcome(roleId: string, grim: Grim, holder: NSeat, choices: Record<string, Choice>, rand: () => number): NightOutcome {
  const role = NIGHT_ROLES[roleId];
  const out = role.outcome!(grim, holder, choices, rand);
  const informs = out.to.length > 0 && (out.panels.length > 0 || out.grimoire);
  if (!informs) return out;
  // Whatever the rule noticed itself stands; otherwise anything in play that makes them drunk or poisoned.
  const off = out.unreliable ?? impaired(holder, roleId, grim) ?? undefined;
  const vortox = out.to.includes(holder.id) && holder.team === 'townsfolk' ? falsified(grim, holder) : null;
  if (vortox && out.alt) return { ...out, unreliable: off ? `${off}, and ${vortox}` : vortox, preferAlt: true };
  if (off) return { ...out, unreliable: off };
  // The Fibbin: once per game, a good player's information might be wrong. Giving the false answer uses it up.
  const fib = out.to.includes(holder.id) && out.alt ? fibbinMight(grim, holder) : null;
  if (fib && out.alt) return { ...out, unreliable: fib, alt: { ...out.alt, effects: [...out.alt.effects, { k: 'token', seatId: holder.id, roleId: 'fibbin', text: 'No Ability' }] } };
  return out;
}

/** Reminder tokens that only last the night (and the day after): cleared as the next night falls (each rule's `nightly`). */
export const NIGHTLY_TOKENS: [string, string][] = Object.entries(NIGHT_ROLES).flatMap(([id, r]) => (r.nightly ?? []).map((text): [string, string] => [id, text]));

// ---------------------------------------------------------------- kept with the game

/** A step's suggestion as kept with the game: worked out once its answers are in, so it doesn't change under the Storyteller. */
export interface KeptOutcome extends NightOutcome {
  /** The answers it was worked out from: a changed answer works it out again (until it's been used). */
  from: string;
  /** The Storyteller chose the false answer. */
  useAlt?: boolean;
  /** Done: the effects are in the grimoire and the information shown. */
  applied?: boolean;
}

/** The Storyteller's automated night, kept with the game (never sent to players). */
export interface AutoNight {
  /** Which night this is for (the game's day number). */
  night: number;
  /** Off: the night is run by hand, the old way (anything already asked still stands). */
  on: boolean;
  /** When the night's questions went out. */
  dusk: number;
  /** The question sent to each player, by night step then seat: the wake's id. */
  asks: Record<string, Record<string, string>>;
  /** Suggestions by night step and holder (`step|seat`). */
  out: Record<string, KeptOutcome>;
  /** Answers the Storyteller gave for a player (who didn't answer), by night step then seat. */
  forced: Record<string, Record<string, Choice>>;
  /** Wakes this sent, which it may put back to sleep once seen. */
  wakes: string[];
  /** Who was killed tonight by which character's step, in order. */
  kills?: { seatId: string; by: string }[];
}
