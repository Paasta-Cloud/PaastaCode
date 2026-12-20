// Only fixed, read-only PaastaCloud resources used by the desktop hub.
// See https://paasta.cloud/docs/api/openapi.json. Response schemas are loose;
// never forward a service object, accepted credential or raw error to the UI.
const LIMIT = 100;
const projectPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const flatText = (value, limit = 100) => typeof value === "string" && value.length <= limit &&
  !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(value) ? value.trim() || undefined : undefined;
const code = (value, limit = 100) => typeof value === "string" && value.length <= limit &&
  /^[a-z0-9][a-z0-9_.-]*$/i.test(value) ? value : undefined;
const statuses = new Set([
  "active","available","building","cancelled","canceled","completed","creating","degraded","deleted","deleting",
  "deployed","deploying","disabled","enabled","error","expired","failed","healthy","inactive","initializing",
  "maintenance","pending","processing","provisioning","queued","ready","registered","restoring","running",
  "stopped","stopping","succeeded","success","suspended","unavailable","unhealthy","unknown","updating",
  "uploading","verifying","warning",
]);
const statusLabel = value => {
  const clean = typeof value === "string" ? value.toLowerCase() : undefined;
  return statuses.has(clean) ? clean : undefined;
};
const hostLabel = value => {
  if (typeof value !== "string" || value.length > 253) return undefined;
  const normalized = value.toLowerCase().replace(/\.$/, "");
  return normalized.includes(".") && normalized.split(".").every(part => projectPattern.test(part)) ?
    normalized : undefined;
};
const dateLabel = value => typeof value === "string" && value.length <= 40 &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
  Number.isFinite(Date.parse(value)) ? value : undefined;
const bool = value => typeof value === "boolean" ? value : undefined;
const compact = row => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
const nameOf = row => flatText(row.name ?? row.display_name);
const dateOf = row => dateLabel(row.created_at ?? row.createdAt);

const resources = Object.freeze({
  projects: ["/api/projects", "projects", row => typeof row.name === "string" && projectPattern.test(row.name) ? compact({
    name: row.name, status: statusLabel(row.status), domain: hostLabel(row.domain),
  }) : null],
  databases: ["/api/databases", "databases", row => nameOf(row) ? compact({
    name: nameOf(row), status: statusLabel(row.status), kind: code(row.engine ?? row.type, 32),
  }) : null],
  volumes: ["/api/volumes", "volumes", row => nameOf(row) ? compact({
    name: nameOf(row), status: statusLabel(row.status),
  }) : null],
  backups: ["/api/backups", "backups", row => {
    const name = flatText(row.source_volume_name ?? row.source_database_name ?? row.name);
    const id = code(row.id);
    return name || id ? compact({
      name, id, status: statusLabel(row.status), kind: code(row.kind, 32), createdAt: dateOf(row),
    }) : null;
  }],
  cdn: ["/api/cdn/sites", "sites", row => {
    const domain = hostLabel(row.domain ?? row.fqdn ?? row.hostname ?? row.name);
    return domain ? compact({ domain, status: statusLabel(row.status) }) : null;
  }],
  domains: ["/api/domain-registration/domains", "domains", row => {
    const domain = hostLabel(row.fqdn ?? row.domain ?? row.name);
    return domain ? compact({
      domain, status: statusLabel(row.status), expiresAt: dateLabel(row.expires_at), autoRenew: bool(row.auto_renew),
    }) : null;
  }],
});

export function createPaastaCloudOverview({ request } = {}) {
  if (typeof request !== "function") throw new TypeError("PaastaCloud requires a bound read request");
  async function section(path, key, project) {
    try {
      const result = await request(path);
      if (!Array.isArray(result?.[key])) return { status: "unavailable", items: [] };
      const raw = result[key];
      const items = raw.slice(0, LIMIT).flatMap(row => {
        if (!row || typeof row !== "object" || Array.isArray(row)) return [];
        const safe = project(row);
        return safe ? [safe] : [];
      });
      if (raw.length && !items.length) return { status: "unavailable", items: [] };
      return { status: "ok", items, ...(raw.length > LIMIT ? { truncated: true } : {}) };
    } catch (error) {
      return { status: [401,403].includes(error?.status) ? "forbidden" : "unavailable", items: [] };
    }
  }
  return Object.freeze({
    async overview() {
      const entries = await Promise.all(Object.entries(resources).map(async ([name, args]) =>
        [name, await section(...args)]));
      return Object.fromEntries(entries);
    },
    async projectDeployments(projectName) {
      if (typeof projectName !== "string" || !projectPattern.test(projectName)) {
        throw Object.assign(new TypeError("Invalid Paasta project name"), { status: 400 });
      }
      return section("/api/projects/" + encodeURIComponent(projectName) + "/deployments", "deployments", row => {
        const id = code(row.id);
        return id ? compact({ id, status: statusLabel(row.status), active: bool(row.active), createdAt: dateOf(row) }) : null;
      });
    },
  });
}
