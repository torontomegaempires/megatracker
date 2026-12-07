// Feedback to Mega Games' inbox (POST /api/v1/feedback), which the people who run Mega Games read.
// A report that can't be sent now (no signal, a busy server) waits in localStorage and goes out
// later; a report the server refuses is dropped and the player is told why.
import type { FeedbackKind, FeedbackRequest } from '@torontomegaempires/megagames-client';
import { LiveApiError } from '@torontomegaempires/megagames-client';
import type { StorageLike } from './outbox';

export const FEEDBACK_KEY = 'megatracker:feedback';
/** Reports kept waiting at most; older ones are dropped first. */
const MAX_WAITING = 5;
export const MESSAGE_MAX = 4000;

export type FeedbackContext = NonNullable<FeedbackRequest['context']>;

export interface FeedbackDraft {
  kind: FeedbackKind;
  message: string;
  email: string;
  context: FeedbackContext;
  /** The saved game, when the player chose to include it. */
  gameState?: Record<string, unknown>;
}

export type SendOutcome =
  | { kind: 'sent' }
  /** Kept on the phone, to go out once Mega Games can be reached. */
  | { kind: 'queued' }
  /** Mega Games refused it; the message says why and holds no personal details. */
  | { kind: 'refused'; message: string };

type Sender = (request: FeedbackRequest) => Promise<void>;

/** A reference for a report, so sending it again after a lost reply keeps it once. */
export function newRef(random: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let ref = 'mt-';
  for (let i = 0; i < 20; i++) ref += alphabet[Math.floor(random() * alphabet.length)];
  return ref;
}

/** The request for a draft: trimmed, with no email when none was typed. */
export function toRequest(draft: FeedbackDraft, ref: string): FeedbackRequest {
  const email = draft.email.trim();
  return {
    app: 'megatracker',
    kind: draft.kind,
    message: draft.message.trim(),
    ...(email ? { email } : {}),
    context: draft.context,
    ...(draft.gameState ? { gameState: draft.gameState } : {}),
    ref,
  };
}

/** A quick check before sending, matching the server's, so the player can fix it on the spot. */
export function draftProblem(draft: Pick<FeedbackDraft, 'message' | 'email'>): string | null {
  const message = draft.message.trim();
  if (!message) return 'Say what happened, or what you’d like.';
  if (message.length > MESSAGE_MAX) return `Keep it to ${MESSAGE_MAX} characters.`;
  const email = draft.email.trim();
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return 'That email address doesn’t look right.';
  return null;
}

/** Reports waiting to be sent, kept in storage so they survive a reload. */
export class FeedbackQueue {
  constructor(
    private readonly storage: StorageLike | null,
    private readonly send: Sender,
  ) {}

  private read(): FeedbackRequest[] {
    try {
      const raw = this.storage?.getItem(FEEDBACK_KEY);
      const list = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(list) ? (list as FeedbackRequest[]) : [];
    } catch {
      return [];
    }
  }

  private write(list: FeedbackRequest[]) {
    try {
      if (list.length) this.storage?.setItem(FEEDBACK_KEY, JSON.stringify(list.slice(-MAX_WAITING)));
      else this.storage?.removeItem(FEEDBACK_KEY);
    } catch {
      // Storage full or blocked: the report is lost, as it would be without the queue.
    }
  }

  /** How many reports are waiting. */
  get waiting(): number {
    return this.read().length;
  }

  /** Sends a report now, or keeps it for later when Mega Games can't be reached. */
  async submit(request: FeedbackRequest): Promise<SendOutcome> {
    try {
      await this.send(request);
      return { kind: 'sent' };
    } catch (err) {
      if (err instanceof LiveApiError && !err.retryable) return { kind: 'refused', message: err.message };
      this.write([...this.read().filter((r) => r.ref !== request.ref), request]);
      return { kind: 'queued' };
    }
  }

  /** Sends what is waiting, in order, stopping at the first that still can't go. Returns how many went. */
  async flush(): Promise<number> {
    let sent = 0;
    for (let next = this.read()[0]; next; next = this.read()[0]) {
      try {
        await this.send(next);
        sent++;
      } catch (err) {
        // A refusal won't change on a retry, so it is dropped; anything else waits.
        if (!(err instanceof LiveApiError && !err.retryable)) break;
      }
      // Re-read, so a report added while this one was sending is kept.
      this.write(this.read().filter((r) => r.ref !== next.ref));
    }
    return sent;
  }
}
