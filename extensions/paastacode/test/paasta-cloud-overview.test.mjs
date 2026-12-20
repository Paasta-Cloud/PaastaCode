import { test } from "node:test";
import assert from "node:assert/strict";
import { createPaastaCloudOverview } from "../src/paasta-cloud-overview.mjs";

test("uses fixed parallel public reads and summarizes without back-end records", async () => {
  const calls = [];
  const fixtures = new Map([
    ["/api/projects", {projects:[{name:"sample",status:"Ready",domain:"Sample.Example.COM",token:"private"},{name:"../raw"}]}],
    ["/api/databases", {databases:[{name:"payments",status:"running",engine:"postgresql",connection:"private"}]}],
    ["/api/volumes", {volumes:[{name:"uploads",mountPath:"private",status:"available"}]}],
    ["/api/backups", {backups:[{kind:"volume",id:"uuid",source_volume_name:"uploads",status:"ready",url:"private"}]}],
    ["/api/cdn/sites", {sites:[{fqdn:"www.example.com",origin:"private"}]}],
    ["/api/domain-registration/domains", {domains:[{id:"internal-id",fqdn:"example.com",status:"active",expires_at:"2027-08-08T00:00:00Z",auto_renew:false,contact:"private"}]}],
  ]);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const api = createPaastaCloudOverview({ request: async (...args) => {
    assert.equal(args.length, 1);
    calls.push(args[0]);
    await gate;
    return fixtures.get(args[0]);
  } });
  const pending = api.overview();
  assert.deepEqual(calls, [...fixtures.keys()]);
  release();
  assert.deepEqual(await pending, {
    projects:{status:"ok",items:[{name:"sample",status:"ready",domain:"sample.example.com"}]},
    databases:{status:"ok",items:[{name:"payments",status:"running",kind:"postgresql"}]},
    volumes:{status:"ok",items:[{name:"uploads",status:"available"}]},
    backups:{status:"ok",items:[{name:"uploads",id:"uuid",status:"ready",kind:"volume"}]},
    cdn:{status:"ok",items:[{domain:"www.example.com"}]},
    domains:{status:"ok",items:[{domain:"example.com",status:"active",expiresAt:"2027-08-08T00:00:00Z",autoRenew:false}]},
  });
});

test("differentiates empty, denied, expired, malformed and unavailable independently", async () => {
  const api = createPaastaCloudOverview({ request: async path => {
    if (path === "/api/projects") return { projects: [] };
    if (path === "/api/databases") throw Object.assign(new Error("private scope data"), {status:403});
    if (path === "/api/volumes") throw Object.assign(new Error("private expired credentials"), {status:401});
    if (path === "/api/backups") return { backups: "not-an-array" };
    if (path === "/api/cdn/sites") return { sites: [{domain:"https://private/path"}] };
    throw new Error("private network error");
  } });
  assert.deepEqual(await api.overview(), {
    projects:{status:"ok",items:[]},
    databases:{status:"forbidden",items:[]},
    volumes:{status:"forbidden",items:[]},
    backups:{status:"unavailable",items:[]},
    cdn:{status:"unavailable",items:[]},
    domains:{status:"unavailable",items:[]},
  });
});

test("bounds collections and only reads history for a strict project slug", async () => {
  const calls = [];
  const api = createPaastaCloudOverview({request: async path => {
    calls.push(path);
    if (path === "/api/projects/workbench/deployments") return {
      deployments:[{id:"build-abc",status:"ready",active:true,created_at:"2026-12-17T00:00:00Z",logs:"private"}],
    };
    return {projects:Array.from({length:110}, (_,i) => ({name:"project-"+i,status:"raw error private"}))};
  }});
  for (const bad of [null, {}, "a/b", "a%2fb", "https://server", "a?b", "a".repeat(64)]) {
    await assert.rejects(api.projectDeployments(bad), { status: 400 });
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(await api.projectDeployments("workbench"), {
    status:"ok",items:[{id:"build-abc",status:"ready",active:true,createdAt:"2026-12-17T00:00:00Z"}],
  });
  assert.deepEqual(calls, ["/api/projects/workbench/deployments"]);
  const {projects} = await api.overview();
  assert.equal(projects.items.length, 100);
  assert.deepEqual(projects.items[0], {name:"project-0"});
  assert.equal(projects.truncated, true);
});
