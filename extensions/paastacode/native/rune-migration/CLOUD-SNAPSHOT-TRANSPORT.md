# Native PaastaCloud snapshot contract (schema 1)

`src/rune-cloud-snapshot.mjs::readCloudSnapshot({approved,access,deployment,scopeCurrent,project?,signal?})` is an additive Node-side projection. It is not a registered command, endpoint, or connection flow. It does not import the sign-in/usage pipes or change the Windows stage.

## Trusted host handoff

- Use only the owning current `PaastaDeployment` instance. `access` is provided by the trusted authenticated host, never received from Rune IPC. Required fields: `authenticated`, `cloudLinked`, `accountId`, `tenantId`, `revision`, and the verified current deployment grant array `grants`. Only exact `projects:read` qualifies. An active AI account, UI tab, configuration entry, or `projects:write` is not proof of this grant. If unable to independently attest the grant, show unavailable/forbidden rather than constructing one. Do not acquire or widen a grant here.
- `scopeCurrent({accountId,tenantId,revision})` is a private synchronous predicate. It must also bind the current launcher, pane and credential generation; state updates by an unrelated account must not pass. `PaastaDeployment.identity()` independently verifies that the primary and cloud logins refer to the same owner/tenant, and is compared to the explicit host scope before and after the read. The reusable `bindRead()` protects every outbound accessor from credential replacement.
- In a later **private** native request, the only pane operation is `cloud-snapshot`. No endpoint, credentials, tenant or grants should cross that pipe. Optional project is a canonical slug corresponding to a visible current row; fresh project inventory checks membership before history. Pass an AbortSignal and keep one read in flight per pane; never auto-retry or renew consent. Throw away previous results on scope change, close, or cancel. Rendering is read-only and never grants dispatch.
- Verified reference: the public OpenAPI lists bearer `projects:read` for `GET /api/projects` and `GET /api/projects/{name}/deployments`. Compatibility may use only the old `PaastaDeployment.bindRead()` fixed `/api/cli/context` or named `paasta.list_deployments` read fallback. No inventory from services whose GET requires a write-scope, e.g. databases or volumes, is fetched here.

## Response

```
{
  schemaVersion: 1,
  status: "ready" | "empty" | "account-required" | "cloud-connection-required" |
          "forbidden" | "unavailable" | "stale-context" | "cancelled" |
          "not-authorized" | "invalid-project" | "project-not-in-snapshot" | "rate-limited",
  readOnly: true, dispatchEnabled: false, costEffect: false,
  projectCount: integer | null,
  deploymentCount: integer | null,
  projects: Array<{name: string, status: string}>,
  projectsTruncated: boolean, deploymentsTruncated: boolean,
  deploymentStatus?: "ok" | "forbidden" | "unavailable"
}
```

Counts are for returned rows and bounded at 100. If truncated, present as a lower bound, e.g. `100+`, not a tenant total. Null means missing or not known, never zero. Empty is the authenticated, valid zero-project result. `project-not-in-snapshot` makes no claim that a project exists elsewhere; it delivers only the current authenticated project list with no deployment data. `deploymentStatus` is available only for an attempted selected-project history where the project was in the fresh snapshot. Deployment details, IDs, logs, owner/tenant and raw provider payload are neither included nor needed for the initial pane.

Verification: `node --test test/rune-cloud-snapshot.test.mjs test/rune-cloud-project-inventory.test.mjs` (synthetic only). No live authorization, external console call, model or wallet was used.

## Optional launcher-side grant proof and count-only native packet

`createRuneCloudPanelReader({deployment,readOwner,scopeCurrent,selection})` in `src/rune-cloud-panel-reader.mjs` returns `readCloud({confirmed,signal})`. It requires an already user-authorized, separately established `paastacode-deploy` connection in the same allowed staged account; no legacy profile, key import, device flow or fallback to the AI login. It uses authenticated `GET /api/cli/context` on that existing binding, under the documented `projects:read` requirement, and checks documented tenant, plans and clusters shape, but returns none of it. Primary account and deployment identity, token-object generation (without reading token contents), workspace/window and revision must stay current. It does not interpret the client ID or a UI checkbox as grant proof.

`readRuneCloudPanelPacket({command:"cloud-snapshot",seq,readCloud,signal})` is an optional post-validation branch for the private Node binder, not a listener. Call only once nonce, sequence, and the explicit trusted native control event are accepted. It returns `{seq,state:"cloud-<typed status>",cloud:{access:"account-required"|"unavailable"|"ready",projectCount:number|null,deploymentCount:number|null}}`, compatible with Rust `PaastaCloudSnapshot` after camelCase decode. Truncated counts are `null` because the current Rust view has no lower-bound marker. No identifier or project name goes over v1. No generic command, arguments, or URL, and no new native route is registered by this module. The fresh login launcher currently has neither an approved cloud credential nor a Cloud-connect consent UI; wait for a separately user-operated path rather than invoking the legacy authorization flow (which requests broader write grants as documented in `API.md`).

`node --test test/rune-cloud-panel-reader.test.mjs test/rune-cloud-snapshot.test.mjs test/rune-cloud-project-inventory.test.mjs` exercises the old real deployment binding with synthetic account/transport and a fake already-validated pipe callback. It does not verify real Rust UI activation, existing private binder routing, or external authorization.
