import { useEffect, useState } from 'react';
import { getRole, nightReminder } from '../data';
import { bringDawn, guide, nightKind, stepName, stepNote, type NightStep } from '../lib/nightGuide';
import { joinNames } from '../lib/util';
import { autoOn, nextToVisit, nightPlan, setAuto, slipAway, visitNext, visitTarget, type PlanStep } from '../night/auto';
import { seatName, useHost } from '../state/host';
import type { GameState } from '../state/types';
import { useUI } from '../state/ui';
import { useView } from '../state/view';
import { Icon } from './Icon';
import { RichText } from './RichText';
import { NightIcon } from './SidePanel';

/**
 * The Storyteller's night, run by hand: the next character on the night sheet (only those in play, passing over
 * any nobody wakes for tonight), who has it, and what to do. One button goes round the bedsides: Next puts whoever
 * was woken back to sleep, ticks the step off and floats the Storyteller over to the next. Nothing is sent to anyone
 * unless the Storyteller sends it (from the grimoire, or the wake screen). After the last, the Storyteller slips
 * away for a while before dawn, so nobody can tell who was woken last.
 */
export function NightGuide() {
  const view = useView();
  const g = useHost((s) => s.g);
  const open = useUI((s) => s.nightGuide);
  const hidden = useUI((s) => s.hideGrimoire);
  // (While the night is automated, its own panel shows instead: see AutoNight.tsx.)
  if (view.mode !== 'st' || g.phase !== 'night' || !g.revealed || g.ended || hidden || autoOn(g)) return null;
  const plan = nightPlan(g);
  const cur = nextToVisit(g, plan);
  if (!cur) return null;
  const steps = plan.filter((p) => p.step.row.id !== 'dusk');
  const at = Math.max(1, steps.indexOf(cur) + 1);
  const atDawn = cur.step.row.id === 'dawn';
  const name = atDawn ? (g.purgatory ? 'Waiting for dawn' : 'Dawn') : stepName(cur.step);
  if (!open) {
    return (
      <button className="night-guide-tab surface" onClick={() => useUI.setState({ nightGuide: true })} title="Open the night guide">
        <Icon name="moon" /> {atDawn ? name : `${at} of ${steps.length}: ${name}`}
      </button>
    );
  }
  return (
    <div className="night-guide surface" role="region" aria-label="Night guide">
      <div className="night-guide-head">
        <span className="eyebrow">
          <Icon name="moon" /> Night {g.day}
          {!atDawn && ` · ${at} of ${steps.length}`}
        </span>
        <span className="auto-head-tools">
          <NightMode auto={false} />
          <button className="night-guide-hide" onClick={() => useUI.setState({ nightGuide: false })} title="Tuck the guide away" aria-label="Tuck the guide away">
            <Icon name="chevronDown" />
          </button>
        </span>
      </div>
      {atDawn ? (
        <DawnWait g={g} />
      ) : (
        <>
          <StepText g={g} step={cur.step} />
          <Actions g={g} plan={plan} p={cur} />
        </>
      )}
    </div>
  );
}

/** Manual or automatic: the same switch on both night panels. */
export function NightMode({ auto }: { auto: boolean }) {
  return (
    <span className="night-mode" role="group" aria-label="How the night is run">
      <button className={`btn small ${auto ? 'quiet' : 'primary'}`} onClick={() => auto && setAuto(false)} title="You wake each character yourself, in the grimoire or the wake screen">
        Manual
      </button>
      <button className={`btn small ${auto ? 'primary' : 'quiet'}`} onClick={() => !auto && setAuto(true)} title="Each player's question goes out as you arrive at their bedside; the game works out what follows for you to confirm">
        Automatic
      </button>
    </span>
  );
}

/** The step's name, who it wakes and what the night sheet says to do. */
function StepText({ g, step }: { g: GameState; step: NightStep }) {
  const text = nightReminder(step.row.id, nightKind(g));
  const note = stepNote(g, step);
  return (
    <div className="night-guide-step">
      <div className="night-icon">
        <NightIcon id={step.row.id} />
      </div>
      <div className="night-guide-text">
        <div className="night-name">
          <strong>{stepName(step)}</strong>
          <Who step={step} />
        </div>
        {text && (
          <p>
            <RichText text={text} />
          </p>
        )}
        {note && <p className="night-guide-note">{note.text}</p>}
      </div>
    </div>
  );
}

/** Who the step wakes: their names (the dead struck through), and the real character of anyone who only thinks they have it. */
function Who({ step }: { step: NightStep }) {
  const g = useHost((s) => s.g);
  const believers = new Set(step.row.holders.filter((h) => h.believes).map((h) => h.seat.id));
  return (
    <>
      {step.who.map((id) => {
        const seat = g.seats.find((s) => s.id === id);
        return (
          <span key={id} className={`night-who ${seat?.dead ? 'dead' : ''}`} title={seat?.dead ? 'Dead' : undefined}>
            {seatName(g, id)}
            {believers.has(id) && ` (${getRole(seat?.roleId)?.name})`}
          </span>
        );
      })}
    </>
  );
}

/** What comes after this step: the next character's name, or the end of the night order. */
export function nextLabel(g: GameState, plan: PlanStep[], key: string): string {
  const after = nextToVisit(g, plan, key);
  return !after || after.step.row.id === 'dawn' ? 'Finish the night order' : `Next: ${stepName(after.step)}`;
}

/** Where the main button goes afterwards, small on the button itself: "then the Empath", "then finish". */
export function Then({ g, plan, k }: { g: GameState; plan: PlanStep[]; k: string }) {
  const after = nextToVisit(g, plan, k);
  return <span className="night-then">then {!after || after.step.row.id === 'dawn' ? 'finish' : stepName(after.step)}</span>;
}

function Actions({ g, plan, p }: { g: GameState; plan: PlanStep[]; p: PlanStep }) {
  const there = g.visiting === p.key;
  const target = visitTarget(g, p);
  const names = joinNames(p.step.who.map((id) => seatName(g, id)));
  const canBack = plan.slice(0, plan.indexOf(p)).some((s) => s.step.row.id !== 'dusk' && g.nightDone.includes(s.key));
  const back = (
    <button className="btn small square" disabled={!canBack} onClick={() => guide.back(p.key)} title="Back a step" aria-label="Back a step">
      <Icon name="chevronLeft" />
    </button>
  );
  if (!there) {
    const first = !plan.some((s) => s.step.row.id !== 'dusk' && g.nightDone.includes(s.key));
    return (
      <div className="night-guide-actions">
        {back}
        <span className="grow" />
        <button className="btn primary" onClick={() => visitNext()} title="Float over to their bedside">
          {first ? 'Start the night: ' : ''}Go to {target ? seatName(g, target) : names} <Icon name="chevronRight" />
        </button>
      </div>
    );
  }
  return (
    <div className="night-guide-actions">
      {back}
      <button className="btn" onClick={() => guide.wake(p.step)} title="Open the wake screen with their cards and question laid out">
        <Icon name="wake" /> Wake screen
      </button>
      <span className="grow" />
      <button className="btn primary" onClick={() => visitNext(p.key)} title="Put them back to sleep, tick this off and go to the next bedside">
        {nextLabel(g, plan, p.key)} <Icon name="chevronRight" />
      </button>
    </div>
  );
}

/**
 * Every bedside visited: slip away out of sight (it still looks as if someone is being woken, so whoever was last
 * can't tell), then bring the dawn whenever it feels right.
 */
export function DawnWait({ g }: { g: GameState }) {
  const [, setNow] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!g.purgatory) {
    return (
      <div className="night-dawn">
        <p className="night-guide-note">That’s everyone on the night order. Slip away for a little while before dawn, so whoever was woken last can’t tell they were last.</p>
        <div className="night-guide-actions">
          <button className="btn" onClick={bringDawn}>
            <Icon name="sun" /> Bring the dawn now
          </button>
          <span className="grow" />
          <button className="btn primary" onClick={slipAway}>
            Slip away <Icon name="chevronRight" />
          </button>
        </div>
      </div>
    );
  }
  const secs = Math.max(0, Math.floor((Date.now() - g.purgatory) / 1000));
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  return (
    <div className="night-dawn">
      <p className="night-guide-note">
        You’ve slipped away. Everyone is asleep and nobody can see where you are, so it still looks as if you’re with someone.{' '}
        {secs < 20 ? `Give it about ${20 - secs} more seconds, or as long as you like.` : 'Bring the dawn whenever you’re ready.'}
      </p>
      <div className="night-guide-actions">
        <span className="night-wait-clock" title="Time since you slipped away">
          ⏳ {clock}
        </span>
        <span className="grow" />
        <button className={`btn ${secs >= 20 ? 'primary' : ''}`} onClick={bringDawn}>
          <Icon name="sun" /> Bring the dawn
        </button>
      </div>
    </div>
  );
}
