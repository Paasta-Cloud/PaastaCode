import assert from "node:assert/strict";
import test from "node:test";
import {stockRuneSessionsPreferences} from "./stock-rune-sidebar-preferences.mjs";
import {inspectStockRuneSidebar} from "./smoke-stock-sidebar.mjs";

test("the native preferences ask for recent sessions, not manual side tabs",()=>{
  const existing={navigation:{enabled:false,sort:"custom",mode:"tabs",sidebarSort:"manual"},appearance:{fontSize:14}};
  const next=stockRuneSessionsPreferences(existing);
  assert.deepEqual(next,{navigation:{sort:"custom",mode:"sessions",sidebarSort:"recent",showProject:true},appearance:{fontSize:14}});
  assert.equal(existing.navigation.mode,"tabs");assert.equal(existing.navigation.enabled,false);
  assert.equal(next.permissions,undefined);
});

test("capture verifier requires native right-side bounds, real session actions, and no opening modal",()=>{
  const viewport=[1280,800];
  const elements=[
    {key:"sidebar",role:"navigation",rect:[970,0,310,800]},
    {key:"panel",role:"main",rect:[8,45,950,740]},
    {key:"nav-sessions-body",role:"group",path:"frame/window/sidebar/contents/nav-sessions-body"},
    {key:"nav-new",role:"button",path:"frame/window/sidebar/contents/nav-new"},
  ];
  assert.equal(inspectStockRuneSidebar({viewport,elements}).ok,true);
  assert.equal(inspectStockRuneSidebar({viewport:[700,800],elements}).ok,false);
  assert.equal(inspectStockRuneSidebar({viewport,elements:elements.map(e=>e.key==="sidebar"?{...e,rect:[0,0,310,800]}:e)}).physicalRight,false);
  assert.equal(inspectStockRuneSidebar({viewport,elements:elements.filter(e=>e.key!=="nav-new")}).ok,false);
  assert.equal(inspectStockRuneSidebar({viewport,elements:[...elements,{role:"dialog",rect:[1100,620,130,130]}]}).noOpeningDialog,false);
});


test('reviewed patch uses stock actions and bounded native empty text', async () => {
  const { readFile } = await import('node:fs/promises');
  const patch = await readFile(new URL('./stock-rune-sidebar-paasta-actions.patch', import.meta.url), 'utf8');
  assert.match(patch, /child\(automations\.on_press[\s\S]*nav-paasta-studio[\s\S]*paasta-hub\.studio[\s\S]*nav-paasta-teams[\s\S]*paasta-hub\.teams/);
  assert.match(patch, /!crate::plugin_host::run_command[\s\S]*crate::status_toast::fail/);
  assert.equal((patch.match(/\.wrap\(\)\.wrap_anywhere\(\)\.align\(rune::Align::Center\)\.w_full\(\)\.min_w\(0\.0\)/g) || []).length, 2);
});
