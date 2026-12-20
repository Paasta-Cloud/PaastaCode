# Parallelism

Three independent development specialists covered telemetry/safety, experiment core and UI. Read-only audits preceded edits. Each used a disjoint staging directory with central integration and no concurrent writes to shared source. This snapshot has no .git; stage directories were an integration boundary, not a security sandbox.

Evaluation is a different system. At most four fresh Node workers execute pre-reviewed deterministic fixture code. A worker gets the dataset row's synthetic documents and requested keys, not provider credentials or the verifier's expected-record list. The coordinator verifies results separately. No worker accepts user source, shell, JavaScript expressions, arbitrary paths or network settings. Node workers are **not** a sufficient sandbox for executing untrusted code.
