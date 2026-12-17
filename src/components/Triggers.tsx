import { useState } from 'react';
import { getRole } from '../data';
import { dayTriggers, savantStatements } from '../lib/triggers';
import { seatName, st, useHost } from '../state/host';
import type { GameState, Seat } from '../state/types';
import { useUI } from '../state/ui';
import { useView } from '../state/view';
import { Icon } from './Icon';

/**
 * Storyteller: a character's ability makes something happen right now (the Virgin's first nomination, the Witch's
 * curse, the Fool's first death). The grimoire says what, and one press does it; or wave it off.
 */
export function TriggerPrompt() {
  const view = useView();
  const g = useHost((s) => s.g);
  const hidden = useUI((s) => s.hideGrimoire);
  if (view.mode !== 'st' || hidden) return null;
  const t = dayTriggers(g)[0];
  if (!t) return null;
  return (
    <div className="trigger-prompt surface" role="alertdialog" aria-label={t.title}>
      <span className="eyebrow">{t.title}</span>
      <p>{t.text}</p>
      <div className="trigger-actions">
        {t.actions.map((a) => (
          <button key={a.label} className={`btn ${a.kind ?? ''}`} onClick={a.run}>
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Day abilities this card helps with, and what each is about. */
const DAY: Record<string, string> = {
  juggler: 'On their 1st day, publicly guesses up to 5 players’ characters. That night they learn how many were right.',
  gossip: 'May make a public statement each day. Tonight, if it was true, a player dies.',
  artist: 'Once per game, privately asks you any yes/no question.',
  savant: 'Each day, may visit you to learn 2 things: 1 true, 1 false.',
  fisherman: 'Once per game, visits you for advice to help their team win.',
  psychopath: 'Each day, before nominations, may publicly choose a player: they die. If executed, they only die if they lose roshambo.',
  amnesiac: 'Doesn’t know their ability. Each day, privately guesses it: tell them how accurate they are.',
  alsaahir: 'Each day, if they publicly guess which players are Minions and which are Demons, good wins.',
  damsel: 'If a Minion publicly guesses the Damsel (once), good loses.',
  puzzlemaster: '1 player is drunk. If they guess who (once), they learn the Demon player; a wrong guess gets false info.',
  cultleader: 'If all good players choose to join their cult, their team wins.',
  princess: 'On their 1st day, if they nominated and executed a player, the Demon doesn’t kill tonight.',
  mutant: 'If they are “mad” about being an Outsider, they might be executed.',
};

/**
 * Storyteller, by day: the day abilities in play (the Juggler, the Savant, the Artist...), what each does, and help
 * where the grimoire can give it: the Juggler's guesses counted and marked, the Savant's two statements written,
 * once-per-game abilities marked used, and the win a guess can bring.
 */
export function DayAbilities() {
  const view = useView();
  const g = useHost((s) => s.g);
  const hidden = useUI((s) => s.hideGrimoire);
  const [open, setOpen] = useState(false);
  if (view.mode !== 'st' || hidden || g.phase !== 'day' || !g.revealed || g.ended) return null;
  // (A trigger waiting for an answer has this corner first.)
  if (dayTriggers(g).length) return null;
  const seats = g.seats.filter((s) => s.roleId && DAY[s.roleId] && !(s.dead && s.roleId !== 'damsel' && s.roleId !== 'puzzlemaster'));
  if (!seats.length) return null;
  if (!open) {
    return (
      <button className="day-abilities-tab surface" onClick={() => setOpen(true)} title="Day abilities in play">
        <Icon name="sun" /> Day abilities ({seats.length})
      </button>
    );
  }
  return (
    <div className="day-abilities surface" role="region" aria-label="Day abilities">
      <div className="night-guide-head">
        <span className="eyebrow">
          <Icon name="sun" /> Day {g.day} · abilities in play
        </span>
        <button className="night-guide-hide" onClick={() => setOpen(false)} title="Tuck away" aria-label="Tuck away">
          <Icon name="chevronDown" />
        </button>
      </div>
      {seats.map((s) => (
        <DayAbility key={s.id} g={g} s={s} />
      ))}
    </div>
  );
}

const used = (s: Seat, text = 'No Ability') => s.reminders.some((r) => r.roleId === s.roleId && r.text === text);

function DayAbility({ g, s }: { g: GameState; s: Seat }) {
  const role = getRole(s.roleId)!;
  const id = role.id;
  const once = (id === 'artist' || id === 'fisherman') && used(s);
  return (
    <div className="day-ability">
      <div className="night-name">
        <strong>{role.name}</strong>
        <span className="night-who">{seatName(g, s.id)}</span>
        {once && <em className="day-used">used</em>}
      </div>
      <p>{DAY[id]}</p>
      {id === 'juggler' && <JugglerGuesses g={g} s={s} />}
      {id === 'savant' && <SavantPair g={g} s={s} />}
      {(id === 'artist' || id === 'fisherman') && !once && (
        <button className="btn small" onClick={() => st.addReminder(s.id, id, 'No Ability')}>
          Mark it used
        </button>
      )}
      {id === 'alsaahir' && (
        <button className="btn small sapphire" onClick={() => st.endGame('good', 'The Alsaahir guessed the Minions and Demons')}>
          They guessed right: good wins
        </button>
      )}
      {id === 'damsel' && !used(s, 'Guess Used') && (
        <span className="day-ability-row">
          <button className="btn small blood" onClick={() => st.endGame('evil', 'A Minion guessed the Damsel')}>
            A Minion guessed them: evil wins
          </button>
          <button className="btn small" onClick={() => st.addReminder(s.id, 'damsel', 'Guess Used')}>
            A Minion guessed wrong
          </button>
        </span>
      )}
    </div>
  );
}

/** The Juggler's guesses (up to 5): each right one gets a Correct reminder, which the night counts. */
function JugglerGuesses({ g, s }: { g: GameState; s: Seat }) {
  const [rows, setRows] = useState<{ seat: string; role: string }[]>([]);
  const placed = g.seats.filter((x) => x.reminders.some((r) => r.roleId === 'juggler' && r.text === 'Correct')).length;
  const roles = g.script.roles.map((x) => getRole(x)).filter((r) => r && ['townsfolk', 'outsider', 'minion', 'demon'].includes(r.team));
  const set = (i: number, k: 'seat' | 'role', v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const right = rows.filter((r) => g.seats.find((x) => x.id === r.seat)?.roleId === r.role);
  if (g.day !== 1 && !rows.length) return <p className="day-note">{placed ? `${placed} right (marked).` : 'Only on their first day.'}</p>;
  return (
    <div className="juggler">
      {rows.map((r, i) => (
        <span key={i} className="day-ability-row">
          <select value={r.seat} onChange={(e) => set(i, 'seat', e.target.value)}>
            <option value="">Player…</option>
            {g.seats
              .filter((x) => x.id !== s.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {seatName(g, x.id)}
                </option>
              ))}
          </select>
          <select value={r.role} onChange={(e) => set(i, 'role', e.target.value)}>
            <option value="">Character…</option>
            {roles.map((x) => (
              <option key={x!.id} value={x!.id}>
                {x!.name}
              </option>
            ))}
          </select>
        </span>
      ))}
      <span className="day-ability-row">
        {rows.length < 5 && (
          <button className="btn small" onClick={() => setRows((rs) => [...rs, { seat: '', role: '' }])}>
            Add a guess
          </button>
        )}
        {rows.length > 0 && (
          <button
            className="btn small primary"
            onClick={() => {
              for (const r of right) st.addReminder(r.seat, 'juggler', 'Correct');
              setRows([]);
            }}
          >
            {right.length} right: mark them
          </button>
        )}
      </span>
      {rows.some((r) => ['recluse', 'spy'].includes(g.seats.find((x) => x.id === r.seat)?.roleId ?? '')) && (
        <p className="day-note">A Recluse or Spy might register as what was guessed: your call.</p>
      )}
    </div>
  );
}

/** Two statements for the Savant, 1 true and 1 false (in either order when given), to say or send. */
function SavantPair({ g, s }: { g: GameState; s: Seat }) {
  const [pair, setPair] = useState<[string, string] | null>(null);
  if (!pair)
    return (
      <button className="btn small" onClick={() => setPair(savantStatements(g, s.id))}>
        Write today’s two statements
      </button>
    );
  return (
    <div className="savant">
      <p className="day-note">
        True: <b>{pair[0]}</b>
        <br />
        False: <b>{pair[1]}</b>
      </p>
      <span className="day-ability-row">
        <button className="btn small" onClick={() => setPair(savantStatements(g, s.id))}>
          <Icon name="shuffle" /> Others
        </button>
        <button
          className="btn small primary"
          onClick={() => {
            const both = Math.random() < 0.5 ? pair : ([pair[1], pair[0]] as [string, string]);
            st.wake([s.id], [{ card: null, signs: [], roleIds: [], seatIds: [], text: `1 of these is true and 1 is false:\n• ${both[0]}\n• ${both[1]}` }], null);
            setPair(null);
          }}
        >
          Send them privately
        </button>
      </span>
    </div>
  );
}
