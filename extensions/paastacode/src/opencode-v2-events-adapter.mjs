// Experimental native v2.6.6 lifecycle adapter. Consume only a trusted,
// authenticated local SSE feed; this does not authenticate the transport.
// Output is a notification, never an action, full session, or permission reply.
const eventID = /^evt_[a-z0-9]{1,124}$/i;
const sessionIDPattern = /^ses_[a-z0-9]{1,124}$/i;
const versions = new Map([
  ["session.created", 1],
  ["session.renamed", 1],
  ["session.deleted", 2],
]);
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const validID = (value, matcher) => typeof value === "string" && matcher.test(value);

export function normalizeOpenCodeV2Event(envelope, {sessionId} = {}) {
  if (!validID(sessionId, sessionIDPattern) || !record(envelope) ||
      !validID(envelope.id, eventID) || !versions.has(envelope.type) ||
      !record(envelope.data) || envelope.data.sessionID !== sessionId ||
      !record(envelope.durable) || envelope.durable.aggregateID !== sessionId ||
      envelope.durable.version !== versions.get(envelope.type) ||
      !Number.isSafeInteger(envelope.durable.seq) || envelope.durable.seq < 0 ||
      !Number.isSafeInteger(envelope.created) || envelope.created < 0) return null;
  const {type, data} = envelope;
  const properties = {sessionID: sessionId};
  if (type !== "session.deleted") {
    if (typeof data.title !== "string" || data.title.length > 512 || /[\x00-\x1f\x7f]/u.test(data.title)) return null;
    properties.title = data.title;
  }
  return {id: envelope.id, type, properties, sequence: envelope.durable.seq, createdAt: envelope.created};
}
