# AURA staged migration

1. **Discovery and safe baseline:** audit the real request routing, native persistence, request permissions, model configuration and version. Keep current runtime storage intact. Store a pre-change snapshot for rollback.
2. **Instrumentation and contract:** store scoped run IDs, classified claims, status transitions, measured token/cache/reasoning counters and estimates with tariff identity. Reserve before dispatch. Do not copy prompts or credentials into the ledger.
3. **Runtime adapter and context:** put both ordinary and handoff submissions behind the OpenCode adapter. Reuse native compaction, slash UI and history checkpoints and prove no replay.
4. **Router and verification canary:** route advice only; do not silently change funding or force a model switch. Gate any future autonomous switch on comparable verified results, cost and latency. Measure verification independently of the model's claims.
5. **Remaining reliability:** test interruption with native tools across more platform/transport combinations, extend the bounded file rollback beyond selected files, build approved memory extraction beyond manual provenance, controlled isolated subagent scheduling and final review.
6. **Production gate:** collect consented live baselines and billed measures by workload, benchmark paired scenarios, verify security/multi-tenant boundaries and restoration, test staged rollout and rollback on Windows/Linux/cloud separately. If there are insufficient comparable data, do not claim a cost reduction or activate adaptive switches.

The Windows source launcher enables the canary by default; the ordinary packaged/cloud runtime remains unchanged by the flag. Current open workspaces are not forcibly stopped.
