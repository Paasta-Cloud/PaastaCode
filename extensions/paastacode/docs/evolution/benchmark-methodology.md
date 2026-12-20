# Measurements

E01 local fixtures are evaluated as sixty workload pairs with forty-eight development/validation and twelve held-out fixture rows. These variants share templates and are not an independent sample from production. Exact acceptance, p50/p95 worker round trip and bootstrapped paired mean differences are reported. Serialized context size is bytes, not provider tokens. An interval crossing zero gives no reliable latency claim. No experiment result from fixed fixtures can authorize production.

A separately authorized single real Paasta pair used only synthetic tasks, the same provider/model and generation ceiling across arms, strict independently checked JSON, no tools, no retries and only read-only official receipt reconciliation. Its sample size is one so it is evidence of a real request and that one task only. The case study is not imported as a production score or policy decision.
