// Offline, non-mutating cutover gate. The callers must project native versions
// into the same representation after independently validating the adapter.
// Never emit transcript content, IDs, paths, or attachment data in reports.
import {isDeepStrictEqual} from "node:util";

const lists = value => Array.isArray(value);
const idOK = value => typeof value === "string" && value.length > 0 && value.length <= 160;
const natural = value => Number.isSafeInteger(value) && value >= 0;

function index(rows) {
  if (!lists(rows)) throw new TypeError("Invalid history evidence");
  const sessions = new Map(), messageIds = new Set(), partIds = new Set();
  for (const row of rows) {
    if (!row || !idOK(row.id) || sessions.has(row.id) || !natural(row.createdAt) || !lists(row.messages)) throw new TypeError("Invalid session evidence");
    for (const msg of row.messages) {
      if (!msg || !idOK(msg.id) || messageIds.has(msg.id) || !['user','assistant','system','tool'].includes(msg.role) || !natural(msg.createdAt) || !lists(msg.parts)) throw new TypeError("Invalid message evidence");
      messageIds.add(msg.id);
      for (const part of msg.parts) {
        if (!part || !idOK(part.id) || partIds.has(part.id) || !idOK(part.type) || !Object.hasOwn(part,"value") || part.value === undefined) throw new TypeError("Invalid part evidence");
        partIds.add(part.id);
      }
    }
    sessions.set(row.id,row);
  }
  return {sessions, totals:{sessions:sessions.size,messages:messageIds.size,parts:partIds.size}};
}

export function verifyOpenCodeHistoryMigration(before, after) {
  const a=index(before), b=index(after);
  const mismatch={missingSessions:0,extraSessions:0,sessionMetadata:0,messageCount:0,messageSequence:0,messageMetadata:0,partCount:0,partSequence:0,partContent:0};
  for (const id of b.sessions.keys()) if (!a.sessions.has(id)) mismatch.extraSessions++;
  for (const [id, source] of a.sessions) {
    const target=b.sessions.get(id);
    if (!target) {mismatch.missingSessions++;continue;}
    if (source.createdAt!==target.createdAt || source.title!==target.title) mismatch.sessionMetadata++;
    if (source.messages.length!==target.messages.length) mismatch.messageCount++;
    for (let i=0;i<Math.min(source.messages.length,target.messages.length);i++) {
      const m=source.messages[i], n=target.messages[i];
      if (m.id!==n.id) {mismatch.messageSequence++;continue;}
      if (m.role!==n.role || m.createdAt!==n.createdAt) mismatch.messageMetadata++;
      if (m.parts.length!==n.parts.length) mismatch.partCount++;
      for (let j=0;j<Math.min(m.parts.length,n.parts.length);j++) {
        const p=m.parts[j], q=n.parts[j];
        if (p.id!==q.id) {mismatch.partSequence++;continue;}
        if (p.type!==q.type || !isDeepStrictEqual(p.value,q.value)) mismatch.partContent++;
      }
    }
  }
  return {verified:Object.values(mismatch).every(count=>count===0),before:a.totals,after:b.totals,mismatch};
}
