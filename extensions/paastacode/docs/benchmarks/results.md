# AURA Windows canary results

- Pre-migration: 6 targeted regression checks passed on Windows with a loopback model and scoped fixtures.
- Post-migration: those checks plus 15 focused contract cases passed. Native canary additionally counted cached and reasoning tokens without double billing, captured two automatic workflow stages under one run, prevented a duplicate submission, and kept metadata through restart.
- Native verification fixture distinguished successful and failed local shell checks from model prose.
- Candidate UI tested in Edge at 320, 390 and 1440 px. No money or live provider inference was used.
- Not run: live paired quality and credit benchmarks, provider receipt reconciliation, workload-level statistically reliable latency/cost improvements, or production/other-platform canary.

## Real, tightly scoped live probe (2026-12-17)
The existing subscription account executed exactly one live Qwen4 35B A3B text request from an isolated canary workspace. Transport limited the test to one upstream POST, a fixed prompt, no tools/attachments/project data, and 96 output tokens. HTTP 200; expected text returned. A second submission with the same run key did not dispatch. Pinned OpenCode measured 44 input and 38 output including 33 reasoning. The current tariff estimate was 0.004058112 credits. Paasta official generation endpoint for this request returned 0 charged toman; that does not establish exact credits debited on subscription. The matching local transport test with no prior upstream dispatch incurred no charges. This is a path acceptance smoke test, not a percent-saving or multi-model quality benchmark.

GLM 5.3 Flash: two separate bounded real requests (96 then 256 output tokens) returned HTTP 200 but hit the output limit; all output was reasoning. The application reported a failure and did not replay them. Official receipts returned charged_toman=0 for each and used the provider's :tee alias with the exact returned request UUID. The receipt parser now accepts only that suffix on the same captured UUID and same requested base model; tested with replay-free fixtures. These two attempts did not pass the expected-answer assertion. Do not count them as a successful quality benchmark or infer the subscription credit debit from تومان.
