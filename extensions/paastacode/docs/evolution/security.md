# Security and privacy

No user prompts, outputs, paths or credentials are provided to Lab workers. The input is a trusted synthetic internal registry and the code is fixed. Test infrastructure contains synthetic cases only. Error counters are on allowlisted types. Data at rest uses Windows account-bound DPAPI via the existing private-store helper; on other systems the helper uses OS permissions rather than DPAPI. Project and account identity are hashed into the store filename. Concurrency is scoped to one workspace broker; no claim is made about system-wide quotas or protection against arbitrary attacker code running as the same OS user.

The HTTP API requires the existing local capability and connected account, guards account revisions, and accepts only known routes and strict JSON. Logging never includes raw credential data. A paid diagnostic must keep its own scope separate; the local card cannot spend credits.

The optional proposal review sends only fixed proposal IDs/categories and aggregate counters, using the active account and eligible model. The resulting ID is validated again and linked to existing evidence only. No path, output, source, prompt, credentials in prompt body, tools, or private logs enter this inference. Closing the workspace/account switch clears the local request scope.
