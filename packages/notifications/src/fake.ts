import type { Channel, ChannelSender, OutMessage } from './types';

/** Messages the fake senders "sent" in this process (tests and the dev log). Max 200 kept. */
export const fakeSent: OutMessage[] = [];

/**
 * Dev/CI sender: delivers nothing, records the message and reports success. A recipient
 * containing "fail" fails transiently, "invalid" fails permanently (for tests).
 */
export function createFakeSender(channel: Channel): ChannelSender {
  return {
    channel,
    provider: 'fake',
    async send(m) {
      if (m.to.includes('invalid'))
        return { ok: false, permanent: true, error: 'fake: invalid recipient' };
      if (m.to.includes('fail'))
        return { ok: false, permanent: false, error: 'fake: temporary failure' };
      fakeSent.push(m);
      if (fakeSent.length > 200) fakeSent.shift();
      return { ok: true, providerMessageId: `fake-${m.id}` };
    },
  };
}
