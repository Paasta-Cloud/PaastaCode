# E01 experiment design

Both arms get the same synthetic context, required keys and pass criteria. Only retrieval differs: eager selection of the fixture context versus filtering relevant keys while preserving current and obsolete alternatives for the required keys. A separate verifier cross-checks returned source IDs, uniqueness and correctness of current facts; no LLM judges these fixtures.

Fixtures exercise coding-like evidence categories, not full coding projects. Each job randomizes arm order under a recorded seed; maximum four concurrent workers in the workspace broker, bounded runtime and no paid calls. Worker errors, timeout and missing pairs remain visible in aggregate status. This suite is for local regression and function verification only.
