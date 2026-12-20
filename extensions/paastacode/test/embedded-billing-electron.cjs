
const assert=require("node:assert/strict");
const {app,BrowserWindow,session,shell}=require("electron");
const {join}=require("node:path");
const {mkdtempSync}=require("node:fs");
const {tmpdir}=require("node:os");
const {billingWindow}=require("../desktop/billing-window.cjs");
app.setPath("userData",mkdtempSync(join(tmpdir(),"paasta-billing-sheet-")));
app.disableHardwareAcceleration();
const timer=setTimeout(()=>app.exit(1),45000);
app.whenReady().then(async()=>{
  let publicCalls=0,localCalls=0;
  shell.openExternal=async()=>{throw Error("External browser not permitted in smoke test");};
  const owner="12345678-1234-4234-8234-123456789abc:12345678-1234-4234-8234-123456789abd";
  const href="https://console.paasta.cloud/paastacode?owner="+encodeURIComponent(owner);
  const parent=new BrowserWindow({show:false});
  const {win,ready,done}=billingWindow(parent,{href,owner},{BrowserWindow,session,show:false});
  if(process.argv.includes("--live-login")){
    assert(await ready);
    assert.equal(new URL(win.webContents.getURL()).origin,"https://console.paasta.cloud");
    assert.equal(new URL(win.webContents.getURL()).pathname,"/login");
    console.log("Official Paasta sign-in loaded inside Electron; no sign-in submitted.");
    win.close();await done;parent.destroy();clearTimeout(timer);app.exit(0);return;
  }
  const profile=win.webContents.session;
  profile.protocol.handle("https",({url,method,headers})=>{
    if(url.includes("/api/paastacode/subscription")){
      publicCalls++;assert.equal(method,"GET");
      // A protocol handler does not observe Chromium network header rewriting.
      assert.equal(headers.get("x-paastacode-owner"),owner);
      assert.equal(headers.get("authorization"),null);
      return Response.json({mode:"subscription"});
    }
    assert.equal(url,href);
    return new Response('<!doctype html><meta charset="utf-8"><h1>Paasta billing fixture</h1>',{headers:{"content-type":"text/html"}});
  });
  assert(await ready);
  assert.equal(win.getParentWindow(),parent);
  assert(win.isModal());
  const bridge=await win.webContents.executeJavaScript("[typeof window.paastacodeDesktop, typeof require, typeof process]");
  assert.deepEqual(bridge,["undefined","undefined","undefined"]);
  const mode=await win.webContents.executeJavaScript("fetch('/api/paastacode/subscription', {headers:{'X-PaastaCode-Owner':" + JSON.stringify(owner) + "}}).then(r=>r.json()).then(x=>x.mode)");
  assert.equal(mode,"subscription");assert.equal(publicCalls,1);
  profile.protocol.handle("http",()=>{localCalls++;return new Response("denied");});
  assert.equal(await win.webContents.executeJavaScript("fetch('http://127.0.0.1:9999/state').then(()=>false,()=>true)"),true);
  assert.equal(localCalls,0);
  win.close();assert(await done);
  parent.destroy();console.log("Native payment sheet: internal modal, no app bridge, official owner-scoped API, local access denied, close confirmed.");
  clearTimeout(timer);app.exit(0);
}).catch(error=>{console.error(error);clearTimeout(timer);app.exit(1);});
