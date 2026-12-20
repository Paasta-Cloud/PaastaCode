import {test} from "node:test";
import assert from "node:assert/strict";
import {normalizeOpenCodeV2Event as normalize} from "../src/opencode-v2-events-adapter.mjs";

const sessionId = "ses_d733206ecffe45Rh0oGXxnu6oS";
const fixture = (type = "session.created", version = 1) => ({
  id: "evt_28ccdf9ba001YrGT5s3A967TGf",
  created: 1797658638778,
  type,
  location: {directory: "private"},
  data: {sessionID: sessionId, title: "Event fixture", location: {directory: "private"}},
  durable: {aggregateID: sessionId, seq: 0, version},
});

test("normalizes only observed durable lifecycle envelopes, never forwarding scope metadata", () => {
  for (const [type, version] of [["session.created",1],["session.renamed",1],["session.deleted",2]]) {
    assert.deepEqual(normalize(fixture(type, version), {sessionId}), {
      id: fixture().id, type, sequence:0, createdAt:fixture().created,
      properties: {sessionID: sessionId, ...(type !== "session.deleted" ? {title:"Event fixture"} : {})},
    });
  }
});
test("drops non-lifecycle, connection, permission, notifications, and malformed envelopes", () => {
  for (const type of ["server.connected","provider.updated","notifications/initialized","permission.asked","permission.replied","message.part.updated","session.status","__proto__"]) {
    assert.equal(normalize(fixture(type), {sessionId}), null);
  }
  for (const input of [null, {}, {...fixture(), data:null}, {...fixture(), id:"evt_wrong\n"}, {...fixture(), created:NaN}, {...fixture(), durable:{...fixture().durable, seq:-1}}, fixture("session.deleted",1)]) {
    assert.equal(normalize(input, {sessionId}), null);
  }
});
test("requires explicit matching session and matching durable aggregate; rejects title controls", () => {
  assert.equal(normalize(fixture()), null);
  assert.equal(normalize(fixture(), {sessionId:"ses_other"}), null);
  const event = fixture();
  event.durable.aggregateID = "ses_other";
  assert.equal(normalize(event, {sessionId}), null);
  event.durable.aggregateID = sessionId;
  event.data.title = "unexpected\u0000";
  assert.equal(normalize(event, {sessionId}), null);
});
