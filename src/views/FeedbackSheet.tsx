import { useId, useState } from 'react';
import type { FeedbackKind } from '@torontomegaempires/megagames-client';
import { Sheet } from '../components/Sheet';
import { Segmented } from '../components/ui';
import { BLOCKS } from '../data';
import { playerCountLabel } from '../engine/game';
import { draftProblem, MESSAGE_MAX, newRef, toRequest, type SendOutcome } from '../shared/feedback';
import { feedbackQueue, SITE_URL } from '../shared/megagames';
import { useGame } from '../state/store';
import { APP_COMMIT, APP_VERSION } from '../version';

const KIND_HINTS: Record<FeedbackKind, string> = {
  problem: 'Say what you did, what you expected and what happened instead.',
  rules: 'Which Advance, calamity or rule, and what the rulebook or card says.',
  idea: 'What would make Megatracker better at your table?',
};

/**
 * Sends a problem report, wrong rules data or an idea to Mega Games' inbox, which the people who
 * run Megatracker read. Without a signal it waits on the phone and goes out later.
 */
export function FeedbackSheet({ screen, onClose }: { screen: string; onClose: () => void }) {
  const { game } = useGame();
  const id = useId();
  const [kind, setKind] = useState<FeedbackKind>('problem');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [includeGame, setIncludeGame] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<SendOutcome | null>(null);
  // One reference per report, so a retry after a lost reply is kept once.
  const [ref, setRef] = useState(() => newRef());

  async function send() {
    const p = draftProblem({ message, email });
    setProblem(p);
    if (p) return;
    setBusy(true);
    const request = toRequest(
      {
        kind,
        message,
        email,
        context: {
          version: APP_VERSION,
          build: APP_COMMIT,
          screen,
          edition: BLOCKS[game.block].name,
          players: playerCountLabel(game.block, game.playerCount),
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          userAgent: navigator.userAgent,
          online: navigator.onLine ? 'yes' : 'no',
        },
        gameState: includeGame ? (game as unknown as Record<string, unknown>) : undefined,
      },
      ref,
    );
    const result = await feedbackQueue.submit(request);
    setBusy(false);
    if (result.kind === 'refused') {
      setProblem(result.message);
      setRef(newRef());
    } else {
      setOutcome(result);
    }
  }

  if (outcome) {
    return (
      <Sheet
        title="Thanks"
        onClose={onClose}
        footer={
          <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
            Done
          </button>
        }
      >
        <p>
          {outcome.kind === 'sent'
            ? 'It’s sent. We read every report'
            : 'You’re offline, so it’s saved on this phone and will be sent when you’re back online'}
          {email.trim() ? ', and we may write back.' : '.'}
        </p>
      </Sheet>
    );
  }

  return (
    <Sheet
      title="Send feedback"
      subtitle="Report a problem or suggest something"
      onClose={onClose}
      footer={
        <button type="submit" form={`${id}-form`} className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Sending…' : 'Send'}
        </button>
      }
    >
      <form
        id={`${id}-form`}
        className="feedback-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void send();
        }}
      >
        <div className="field stack">
          <label>What is it?</label>
          <Segmented<FeedbackKind>
            label="What is it?"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'problem', label: 'Problem' },
              { value: 'rules', label: 'Rules data' },
              { value: 'idea', label: 'Idea' },
            ]}
          />
        </div>
        <div className="field stack">
          <label htmlFor={`${id}-message`}>What happened, or what would you like?</label>
          <textarea
            id={`${id}-message`}
            value={message}
            rows={5}
            maxLength={MESSAGE_MAX}
            aria-describedby={`${id}-hint`}
            onChange={(e) => setMessage(e.target.value)}
          />
          <span id={`${id}-hint`} className="hint">
            {KIND_HINTS[kind]}
          </span>
        </div>
        <div className="field stack">
          <label htmlFor={`${id}-email`}>Your email, for a reply (optional)</label>
          <input
            id={`${id}-email`}
            type="email"
            value={email}
            maxLength={254}
            autoComplete="email"
            inputMode="email"
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="toggles" role="group" aria-label="Attach">
          <button type="button" className="chip" aria-pressed={includeGame} onClick={() => setIncludeGame((v) => !v)}>
            Include my game
          </button>
        </div>
        <p className="feedback-note">
          {includeGame
            ? 'Sends your Advances, credits, cards and board as they are now, so we can see what you see. No names.'
            : 'Your game stays on this phone.'}{' '}
          We also send the app’s version, this screen and your browser’s name. The people who run Mega Games read it; see
          their{' '}
          <a href={new URL('/privacy', SITE_URL).toString()} target="_blank" rel="noreferrer">
            privacy notice
          </a>
          .
        </p>
        {problem && (
          <p className="shared-error" role="alert">
            {problem}
          </p>
        )}
      </form>
    </Sheet>
  );
}
