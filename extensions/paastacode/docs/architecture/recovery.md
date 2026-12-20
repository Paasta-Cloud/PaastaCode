# AURA recovery projection

`projectAuraOutcome({run, history, anchor, busy, permissionPending, verification})` is read-only. Pass the latest owned ledger entry, raw native transcript, and `AuraLedger.evidenceAnchor` for exactly that run. Get busy and pending-approval status from the same authorized workspace/session. Never use client JSON for these inputs. Scope verification to the same anchor and stop at the next genuine user turn.

Native provider/transport metadata selects a typed category. Unknown text is not copied into a report and cannot trigger an action. Prefer a known provider code over a generic HTTP status; quota is not a transient service rate limit. An unfinished tool or assistant waiting for a tool continuation is not the same as a stale response or a confirmed failure. Completed response, verified checks, failed checks and unknown verification stay distinct. Context compaction is not task completion; the next normal response must link to the current run. An abort recorded on the ledger remains cancelled even if a delayed response arrives.

Suggested recovery actions (navigation or review only):

- inspect-usage: current allowance and model/usage details; no wallet or model changes.
- inspect-context: show context usage and manual compact controls; no fees that were not separately approved.
- review-model: open model selection, no silent fallback.
- check-provider-status / check-connection: inspect status and reconnect, not application-level replay.
- review-pending-approval / review-access: show the existing scoped approval route; no grant.
- inspect-tool-result / inspect-workspace: reconcile current file/tool state without repeating effects.
- refresh-run-status / inspect-run-history: confirm the bound run before offering any explicit next action.
- review-verification: distinguish a failed or absent check; do not infer test pass from an assistant message.

All results carry `automatic:false,replay:false`, and the module performs no operations. Streams can surface stronger evidence later. Never use these hints as a retry authorization or to undo files, change access, or resume a command. An operator must inspect current state before choosing an explicit continuation.

## Explicit stream continuation preflight

`continuationPreflight(history,{busy,permissionPending,questionPending,expectedFailure})` recognizes only the existing latest owned, exactly bound failure. Call with original native history inside the shared session mutation lock; compare the renderer's claimed failure ID against the native message. If the engine cannot confirm idle with no pending approval, question, or tool execution, refuse rather than guess. The helper doesn't mutate context, send a model request, repair rejected write arguments or replay previous tools. Byte count, tool count, HTTP 200 and stream usage do not by themselves establish the root cause or the bill.

## Native tool interrupted

A tool's own error marker `Tool execution aborted` and an in-band provider stream error are independent facts. The former does not prove who cancelled it, whether the transport caused it, or whether the working tree changed; side effects remain unconfirmed until inspected. The UI can keep completed operations visible and warn the user before continuing. A pinned-engine fixture aborts a second edit while waiting for approval, confirms the first completed edit persisted, and leaves the second test file unchanged. That controlled result does not imply other aborted edits are safe to replay. Ordinary command output containing the same words is not a trusted status signal.
