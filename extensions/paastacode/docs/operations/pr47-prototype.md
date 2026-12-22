# PR #47 and the OpenCode 2.6.6 release

This release uses the OpenCode 2.6.6 engine and the Rune WebGPU interface built
from the same source revision, with PaastaCode branding. The existing client owns
Paasta subscription sign-in, account isolation, budgets, persisted workspaces and
installed updates on every supported desktop platform.

The original PR #47 also introduced experimental native account/cloud/team
widgets and several unrelated client features. That work remains intact on
[`native-prototype`](https://github.com/Paasta-Cloud/PaastaCode/tree/native-prototype),
at commit `512a6fc6f973209175e3de0682fdc58f6e3b42d9`, for a separate migration.
It is not enabled or bundled by this release.

The prototype workflow packaged a bare native executable without its Node
launcher, account IPC bridge or engine bundle. It omitted the updater metadata
required by release assembly. Its native sources target OpenCode 2.6.4 while
other client packages still target 1.19.0; the Aura engine integration also uses
the retired session API. These cannot be substituted for the verified release
without losing account connectivity or installed update support.

Before a future native-only release, port the prototype to the current crate
and engine APIs, satisfy architecture guardrails, bundle its launcher and backend
on every supported platform, and verify installed sign-in, updates and rollback.
