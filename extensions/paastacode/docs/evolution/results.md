# Verified measurements (Windows source, December 17, 2026)

## Local E01 fixtures
- 60 paired tasks, 120 fresh worker executions, actual peak concurrency 4.
- Baseline 60/60; candidate 60/60. The input source context projection shrank from 394,620 to 39,820 serialized bytes (89.9%) on these fixed data. This is not a token or credit result.
- One recorded local run: worker round-trip baseline p50 26.429 ms, candidate p50 26.430 ms; paired bootstrap mean-latency interval −0.49 to +0.48 ms. No demonstrated latency gain.
- No provider requests and no credit charge in the local test; no user project data changed. Production verdict: inconclusive.

## Separately authorized real Paasta probe
One synthetic task, tested once for each arm on `qwen/qwen4-35b-a3b`. Both produced the exact requested output; two HTTP 200 responses. The source projection was the only intended variable; baseline and candidate ran across one natural provider order, and neither is a repeatable latency result.

| Arm | Input tokens | Output tokens incl. reasoning | Reasoning tokens | Elapsed | Estimated credits | Official observed receipt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Eager baseline | 633 | 41 | 19 | 1,389 ms | 0.013072384 | 0 toman |
| Relevant candidate | 153 | 40 | 20 | 853 ms | 0.005855744 | 0 toman |

Combined estimate: 0.018928128 credits at the active subscription rate; **exact debited credits are not returned by the receipt**. Input was 480 tokens lower (75.8%) for this single pair. Do not extrapolate success, cost or speed to real projects. No additional generation retries or paid calls were made.

## App and regression checks
- JavaScript syntax check passed; 60 tests passed across AURA, Evolution, startup, workspace service and hosted guards. A targeted four-test startup and workspace service rerun also passed after the broker flag adjustment.
- Real app broker in Edge, with fixture account: `/aura` cards, explicit start, persisted result and scoped captured usage; checked at widths 320, 390 and 1440 with no panel overflow. Cancellation was also checked in the UI fixture and in the core.
- No production deployment or user-project restart was performed.
