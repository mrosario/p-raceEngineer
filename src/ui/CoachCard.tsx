import { useState } from 'react';
import type { CoachKind, CoachMoment, SimState } from '../sim/types';

const KIND_LABEL: Record<CoachKind, string> = {
  pit: 'Pit call',
  pace: 'Pace',
  defend: 'Racing',
  ers: 'Battery',
  trouble: 'Problem',
};
const MUTE_LABEL: Record<CoachKind, string> = {
  pit: 'pit calls',
  pace: 'pace calls',
  defend: 'defending',
  ers: 'battery tips',
  trouble: 'problems',
};

interface Props {
  st: SimState;
  m: CoachMoment;
  /** cards still waiting after this one */
  more: number;
  score: { matched: number; total: number };
  /** apply an option to the car (or null for none), close the card, and resume unless stayPaused */
  onDone: (choice: string | null, stayPaused: boolean) => void;
  onAnswer: (matched: boolean) => void;
  onMute: (kind: CoachKind) => void;
  /** collapse the card to a small button, to look at the screen behind it */
  hidden: boolean;
  onHide: (hidden: boolean) => void;
}

/**
 * Learning-mode card. When you're making the calls it asks first ("what would you do?"), then shows the
 * strategist's call and its reasoning. When the autopilot is driving it explains the call that was just made.
 */
export function CoachCard({ st, m, more, score, onDone, onAnswer, onMute, hidden, onHide }: Props) {
  const [answer, setAnswer] = useState<string | null>(null);
  const quiz = !m.decided && m.options.length > 0 && m.pick !== null;
  const revealed = !quiz || answer !== null;
  const label = (k: string | null) => m.options.find((o) => o.key === k)?.label ?? '';
  const matched = answer !== null && answer === m.pick;
  const driver = st.cars[m.car].driver;

  if (hidden)
    return (
      <button className="coach-pill" onClick={() => onHide(false)}>
        <span className={`coach-kind ck-${m.kind}`}>{KIND_LABEL[m.kind]}</span> {m.title} <b>Show card</b>
      </button>
    );
  return (
    <div className="coach-card" role="dialog" aria-label={`Coach: ${m.title}`}>
      <div className="coach-head">
        <span className={`coach-kind ck-${m.kind}`}>{KIND_LABEL[m.kind]}</span>
        <span className="dim">
          Lap {m.lap} · {driver}
        </span>
        {score.total > 0 && (
          <span className="coach-score" title="How often your call matched the strategist's">
            Matched {score.matched}/{score.total}
          </span>
        )}
      </div>
      <h3>{m.title}</h3>
      <ul className="coach-facts">
        {m.situation.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>

      {m.options.length > 0 && (
        <>
          <div className="coach-q">{quiz && !revealed ? 'What\'s your call?' : m.decided ? 'The options' : 'Your options'}</div>
          <div className="coach-options">
            {m.options.map((o) => {
              const isPick = revealed && o.key === m.pick;
              const isMine = o.key === answer;
              return (
                <button
                  key={o.key}
                  className={`coach-opt ${isPick ? 'pick' : ''} ${isMine && !isPick ? 'mine' : ''}`}
                  disabled={revealed}
                  onClick={() => {
                    setAnswer(o.key);
                    onAnswer(o.key === m.pick);
                  }}
                >
                  <b>
                    {o.label}
                    {isPick && <span className="opt-tag">strategist</span>}
                    {isMine && <span className="opt-tag you">you</span>}
                  </b>
                  {o.detail && <span>{o.detail}</span>}
                </button>
              );
            })}
          </div>
        </>
      )}

      {revealed && (
        <div className="coach-answer">
          {quiz && (
            <div className={`coach-verdict ${matched ? 'good' : 'diff'}`}>
              {matched ? 'Same call as the strategist.' : `The strategist would pick "${label(m.pick)}". A different call isn't always wrong; here's the thinking.`}
            </div>
          )}
          {m.decided && m.pick && (
            <div className="coach-verdict good">
              {m.kind === 'ers' ? "The driver's call" : "The strategist's call"}: {label(m.pick)}.
            </div>
          )}
          <ul className="coach-why">
            {m.why.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
          <p className="coach-principle">
            <b>The rule:</b> {m.principle}
          </p>
        </div>
      )}

      <div className="coach-actions">
        {revealed && quiz && !matched && (
          <>
            <button className="primary" onClick={() => onDone(m.pick, false)}>
              Go with the strategist ▶
            </button>
            <button onClick={() => onDone(answer, false)}>Go with my call ▶</button>
          </>
        )}
        {revealed && quiz && matched && (
          <button className="primary" onClick={() => onDone(answer, false)}>
            Do it ▶
          </button>
        )}
        {revealed && !quiz && (
          <button className="primary" onClick={() => onDone(null, false)}>
            {more ? 'Next' : 'Continue ▶'}
          </button>
        )}
        <button className="link-btn" onClick={() => onHide(true)} title="Look at the timing, map and strategy tabs, then reopen the card">
          Hide card
        </button>
        <span className="spacer" />
        <button className="link-btn" onClick={() => onMute(m.kind)} title="Turn this kind of stop off (Auto-pause menu turns it back on)">
          Don't stop for {MUTE_LABEL[m.kind]}
        </button>
      </div>
      {more > 0 && <div className="coach-more dim">{more} more card{more > 1 ? 's' : ''} after this one</div>}
    </div>
  );
}
