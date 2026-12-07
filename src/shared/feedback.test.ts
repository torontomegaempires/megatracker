import { describe, expect, it } from 'vitest';
import { createLiveClient, LiveApiError, type FeedbackRequest } from '@torontomegaempires/megagames-client';
import { createMockLiveApi } from '@torontomegaempires/megagames-client/mock';
import { draftProblem, FEEDBACK_KEY, FeedbackQueue, newRef, toRequest } from './feedback';
import type { StorageLike } from './outbox';

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const report = (ref: string, message = 'Buying Literacy took two taps'): FeedbackRequest =>
  toRequest({ kind: 'problem', message, email: '', context: { version: '1.0.0', screen: 'advances' } }, ref);

describe('a feedback report', () => {
  it('is trimmed, and leaves out an email that was not given', () => {
    const r = toRequest({ kind: 'idea', message: '  Dark mode  ', email: '  ', context: { screen: 'trade' }, gameState: { owned: [] } }, 'ref-123456');
    expect(r).toEqual({ app: 'megatracker', kind: 'idea', message: 'Dark mode', context: { screen: 'trade' }, gameState: { owned: [] }, ref: 'ref-123456' });
    expect(toRequest({ kind: 'idea', message: 'x', email: ' a@b.co ', context: {} }, 'ref-123456').email).toBe('a@b.co');
  });

  it('is checked before sending, as the server would', () => {
    expect(draftProblem({ message: ' ', email: '' })).toMatch(/what happened/);
    expect(draftProblem({ message: 'x'.repeat(4001), email: '' })).toMatch(/4000/);
    expect(draftProblem({ message: 'Hi', email: 'nope' })).toMatch(/email/);
    expect(draftProblem({ message: 'Hi', email: 'ann@example.com' })).toBeNull();
  });

  it('gets a reference the server accepts', () => {
    expect(newRef()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(newRef()).not.toBe(newRef());
  });
});

describe('the feedback queue', () => {
  it('sends a report to Mega Games (the mock) at once', async () => {
    const mock = createMockLiveApi();
    const client = createLiveClient({ baseUrl: 'http://mock.test', fetch: mock.fetch, sleep: async () => {} });
    const queue = new FeedbackQueue(memory(), (r) => client.sendFeedback(r));
    expect(await queue.submit(report('ref-aaaaaaaa'))).toEqual({ kind: 'sent' });
    expect(mock.feedback()).toMatchObject([{ kind: 'problem', message: 'Buying Literacy took two taps', ref: 'ref-aaaaaaaa' }]);
    expect(queue.waiting).toBe(0);
  });

  it('keeps a report that could not be sent, survives a reload and sends it later, once', async () => {
    const storage = memory();
    let online = false;
    const sent: string[] = [];
    const send = async (r: FeedbackRequest) => {
      if (!online) throw new LiveApiError(0, 'Could not reach Mega Games.');
      sent.push(r.ref!);
    };
    const queue = new FeedbackQueue(storage, send);
    expect(await queue.submit(report('ref-aaaaaaaa'))).toEqual({ kind: 'queued' });
    expect(await queue.submit(report('ref-aaaaaaaa'))).toEqual({ kind: 'queued' });
    expect(await queue.submit(report('ref-bbbbbbbb'))).toEqual({ kind: 'queued' });
    expect(queue.waiting).toBe(2);
    expect(await queue.flush()).toBe(0);

    online = true;
    const reloaded = new FeedbackQueue(storage, send);
    expect(await reloaded.flush()).toBe(2);
    expect(sent).toEqual(['ref-aaaaaaaa', 'ref-bbbbbbbb']);
    expect(storage.data.has(FEEDBACK_KEY)).toBe(false);
  });

  it('tells the player when Mega Games refuses, and keeps nothing', async () => {
    const queue = new FeedbackQueue(memory(), async () => {
      throw new LiveApiError(400, 'That email address doesn’t look right.');
    });
    expect(await queue.submit(report('ref-aaaaaaaa'))).toEqual({ kind: 'refused', message: 'That email address doesn’t look right.' });
    expect(queue.waiting).toBe(0);
  });

  it('drops a waiting report the server refuses, keeps going, and stops at one that still can’t go', async () => {
    const storage = memory();
    storage.setItem(FEEDBACK_KEY, JSON.stringify([report('ref-aaaaaaaa'), report('ref-bbbbbbbb'), report('ref-cccccccc')]));
    const sent: string[] = [];
    const queue = new FeedbackQueue(storage, async (r) => {
      if (r.ref === 'ref-aaaaaaaa') throw new LiveApiError(400, 'No.');
      if (r.ref === 'ref-cccccccc') throw new LiveApiError(503, 'Busy.');
      sent.push(r.ref!);
    });
    expect(await queue.flush()).toBe(1);
    expect(sent).toEqual(['ref-bbbbbbbb']);
    expect(queue.waiting).toBe(1);
  });

  it('keeps at most five reports waiting, and copes with storage it can’t read', async () => {
    const storage = memory();
    const queue = new FeedbackQueue(storage, async () => {
      throw new LiveApiError(0, 'Offline.');
    });
    for (let i = 0; i < 7; i++) await queue.submit(report(`ref-${i}aaaaaaa`));
    expect(queue.waiting).toBe(5);
    storage.setItem(FEEDBACK_KEY, '{not json');
    expect(queue.waiting).toBe(0);
    expect(await new FeedbackQueue(null, async () => {}).flush()).toBe(0);
  });
});
