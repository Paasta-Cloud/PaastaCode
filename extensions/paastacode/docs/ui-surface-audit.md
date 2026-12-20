# PaastaCode production UI audit

This is a surface inventory, not a component-count target. A section can use
original Farsify controls and still have native semantics or fallback rendering.

| Surface | Migrated production interaction | Deliberately remains native / scope |
| --- | --- | --- |
| Chat, conversation rail and workbench | BounceSidebar, SpotlightCard starter, activity/task/status cards, real context menus, transcript copy, command search and keyboard palette, conversation confirmation shell | Transcript ordering, editor text/Markdown, form submit and cancel |
| Models, workflow and assistant/team settings | DiscreteTabs, searchable picker, GlideSelect on eligible workflow mode/preset and team template fields, grouped working teams | Complex provider picker, inactive/disabled choices, and model/pricing source of truth |
| Media Studio and Git | Original tab transitions, media filters and settings, project/job selection, Git diff tabs | Video/file capture, Git commit/branch validation, diff and playback engine |
| Appearance, Knowledge, Tools and MCP | Original toggles/segments, Knowledge and Tools/Skills tabs, consistent accessible dialog surfaces | Sensitive form values, storage, permissions and external MCP actions |
| Account, subscription and first launch | Usage tabs, funding/onboarding status, neutral compact shared review layout | External sign-in, device code, payment and authorization confirmation |
| Workspace, deployment, import, cloud and updates | FileTree/context menu, real service statuses and eligible choices, consistent import and cloud review surfaces | Native editor/terminal/browser, host/deploy review and update/install gates, file chooser |
| Diagnostics, AURA and offline file metadata | Status badges, diagnostic filter tabs and memory type picker, local metadata result | Provider logs, provenance, approvals and worker/runtime behavior |

Native system surfaces, file pickers, text editors, semantic form elements and
the browser/terminal engines are not replaced with animated lookalikes. Components
that only belong to demos, marketing or unrelated visual effects are excluded.
New interactions should use the existing shared adapters, respect reduced motion,
and be checked in both narrow and desktop windows. Do not claim every secondary
dialog or edge case is verified from a focused fixture.
