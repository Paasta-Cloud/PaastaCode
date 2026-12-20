# Current scope and open release gates

Implemented locally: bounded allowlisted project telemetry, evidence-based failure projection, manual hypotheses, named comparator policies, fixed fixture registry, pair randomization, four-worker scheduler, cancellation, timeout, restart recovery, deterministic verification, latency/context confidence intervals, scoped HTTP API and custom cards.

Partial: retention applies to the Evolution projection when a workspace is opened or written; the preexisting ledger has separate retention. Native run usage covers only measured calls. Model/tool/verification latencies, model version, full retry/cost attribution and group runs are unavailable rather than estimated as zero. The known receipt amount is only an observed portion.

Not implemented/verified: E02–E08 experimental adapters, representative 50–100 real project tasks, production-grade hidden-suite sandbox, all twenty scenarios, fleet-wide quotas/scheduling, formal audit log and production policy approvals/canary monitoring/rollback. Parallel development used disjoint staging paths, not Git worktrees because this checkout has no .git. Packaged Windows, Linux and cloud were not validated in this phase.
