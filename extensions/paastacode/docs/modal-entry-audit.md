# PaastaCode dialog entry-point audit

The source inventory counts 15 named static dialog shells in web/index.html and
43 calls spelled .showModal() in the handwritten web JavaScript. These numbers
are not additive and the latter is not a count of distinct UI screens: static
shells are opened from those call sites, and the same shell can have multiple
openers. Generated bundles and test fixtures were excluded.

## Static shells (15)

- Account/cloud: hosted workspace, import, cloud conversation deletion, devices,
  device removal, sync settings, sync copy, sync review.
- Project/work: agent page, Git, save snapshot, deployment, session management.
- App: commands, updates.

## Dynamic caller inventory (showModal, including wrapped/redirected calls)

| Area | Callers |
|---|---|
| Account and cloud | account-overview, billing, cloud-actions, cloud-projects, desktop-cloud, devices, hosted, sync, wallet-offer |
| Agent and project | agent-teams, aura-view, deployment, git-ui, n8n-export, project-budget, project-estimate, project-knowledge |
| Composer and media | attachment-view, chat-mentions, components, media-studio, model-dialog, reasoning-control |
| App, settings, diagnostics | app, binary-inspector, integrations-ui, provider-diagnostics, sidebar-pages, updates |

The ordinary CSS dialog shell reaches real open dialog DOM from these call sites
unless a caller intercepts the API. Account, destructive approval, network
connection, deployment, active confirmation/purchase and external integrations
are deliberately not performed by the browser regression.

## Exceptions and separate hosts

- sidebar-pages.js wraps some .showModal() calls and invokes the native .show()
  method instead, either as a standalone content page or embedded inside a
  settings tab. These are technically non-modal (no UA modal focus trap or
  backdrop) and are intentionally tested separately from true modal overlays.
- Header PopMenu, native-titlebar HTML details, project folder disclosures,
  and the narrow sidebar drawer are not dialogs. Their behavior and motion
  are covered by shell/rail tests, not generic dialog CSS.
- The right-click context menu uses the HTML Popover API. Slash and @ suggestion
  lists are composer-anchored non-modal UI; they must not gain a dialog trap.
- Electron's folder picker and native host/OS prompts are outside its HTML
  document. Farsify web styling must not intercept them.
- Media purchase/generation, cloud destructive confirmations and live provider
  data were not exercised. Tests use synthetic local services and perform no
  paid requests.

## Functional regression

Run node test/modal-entry-browser.mjs using Edge on Windows. The test drives
the published openers for commands, settings, model picker, studio, and the
conversation deletion confirmation; checks initial focus inside, then Escape,
focus on a visible element, cancellation, and absence of mutation POSTs.
Tests at 390 and 1440 distinguish native modal from non-modal settings/studio.
