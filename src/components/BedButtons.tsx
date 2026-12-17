import { useHud } from '../game/hud';
import { useClient } from '../net/client';
import { ui } from '../state/ui';
import { useView } from '../state/view';
import { Modal } from './Modal';
import { SeatingCircle } from './PanelView';

/** Tucked up in bed: who sits where round the circle, something to pass the time, and the night's drawing. */
export function BedButtons() {
  const view = useView();
  const place = useHud((s) => s.place);
  const sheep = useHud((s) => s.sheep);
  const job = useHud((s) => s.job);
  const bedMenu = useHud((s) => s.bedMenu);
  const draw = useHud((s) => s.draw);
  const visit = useHud((s) => s.visit);
  const tonightArt = useClient((s) => s.priv?.gallery?.tonight ?? null);
  const awake = useClient((s) => Boolean(s.priv?.wake));
  if (view.mode !== 'player' || view.phase !== 'night' || place !== 'Your bedroom' || sheep === 'playing' || job || bedMenu || draw) return null;
  return (
    <div className="bed-buttons">
      <button className="cosy-btn" onClick={() => ui.open({ kind: 'seating' })}>
        🪑 Who sits where
      </button>
      {sheep && !visit && !awake && (
        <button className="cosy-btn" onClick={() => useHud.setState({ bedMenu: true })}>
          🎲 Pass the time
        </button>
      )}
      {sheep && !visit && !awake && tonightArt && !tonightArt.choosing && (
        <button className={`cosy-btn ${tonightArt.sent ? '' : 'primary'}`} onClick={() => useHud.setState({ draw: true })}>
          🎨 {tonightArt.sent ? 'Your drawing' : 'Draw'}
        </button>
      )}
    </div>
  );
}

/** Who sits where round the circle, as the Storyteller sees it in the grimoire: the chart on the bedroom wall, up close. */
export function SeatingModal() {
  const view = useView();
  const me = view.seats.find((s) => s.isMe);
  return (
    <Modal title="Who sits where" eyebrow="Round the circle" size="sm" className="seating-modal">
      <SeatingCircle seatFor={me?.id ?? null} dir="clockwise" />
      <p className="letter-blurb">The first seat is at the top. The arrow shows which way is clockwise.</p>
    </Modal>
  );
}
