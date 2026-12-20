import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const root=new URL("./plugins/paasta-workspace/",import.meta.url);
const body=readFileSync(new URL("init.js",root),"utf8");
const manifest=readFileSync(new URL("plugin.toml",root),"utf8");
const read=name=>JSON.parse(readFileSync(new URL("locales/"+name+".json",root),"utf8"));

test("workspace product bridge navigation, scoped saving and real appearance changes",()=>{
  assert.match(manifest,/contract = "1.22"/);
  assert.deepEqual(Object.keys(read("en")).sort(),Object.keys(read("fa")).sort());
  for(const locale of ["en","fa"]){
    const str=read(locale),services=new Map(),module={exports:null},registry={};
    const signal={Connect(){},Fire(){}};
    let identity={name:""},mode="system",opened,editorText="",themeWrites=0,workspaceWrites=0;
    services.set("I18n",{Direction:()=>locale==="fa"?"rtl":"ltr",T(key){assert(key in str,key);return str[key];},Changed:signal});
    services.set("Dialog",{Open(id){opened=id;}});
    services.set("Theme",{Scheme:()=>mode,SetScheme(next){themeWrites++;mode=next;},Changed:signal});
    services.set("Store",{Value(key){
      assert.equal(key,"workspace");return {Get:()=>identity,Set(next){workspaceWrites++;identity=next;},Changed:signal};
    }});
    const ui=new Proxy({}, {get:(_,kind)=>(...args)=>{return kind==="text"?{kind,props:args[1],text:args[0]}:{kind,props:args[0],nodes:args[1]||[]};}});
    runInNewContext(body,{module,require(n){assert(["@opencode/plugin","@opencode/ui"].includes(n));return n==="@opencode/plugin"?{defineWindow:fn=>fn}:ui;}});
    module.exports({
      GetService(n){assert(services.has(n),n);return services.get(n);},CreateSignal:()=>signal,
      CreateEditor(value){editorText=value;return {Text:()=>editorText,SetText(next){editorText=next;}};},
      AddSlot(spec){registry.slot=spec;},AddCommand(spec){registry.command=spec;},AddDialog(spec){registry.dialog=spec;},AddTitlebarItem(spec){registry.bar=spec;},
    });
    function node(key,root=registry.dialog.render()){
      if(root.props?.key===key)return root;
      for(const child of root.nodes||[]){const candidate=node(key,child);if(candidate)return candidate;}
      return null;
    }
    const click=key=>{const target=node(key);assert(target,key);target.props.onPress();};
    assert.equal(registry.command.slash.name,"paasta-workspace");
    assert.equal(registry.slot.render(null,{}),null);
    assert.equal(registry.slot.render(null,{paastaPrimary:true}).props.key,"paasta-primary-home");
    registry.bar.run();assert.equal(opened,"main");
    assert(node("paasta-home-card"));
    click("paasta-nav-workspace");assert(node("paasta-workspace-name"));click("paasta-save-workspace");
    assert.equal(workspaceWrites,0);assert.equal(node("paasta-workspace-status").text,str["paasta.workspace.name.required"]);
    editorText=" \u202eLocal demo ";click("paasta-save-workspace");
    assert.equal(workspaceWrites,1);assert.equal(identity.name,"Local demo");
    click("paasta-nav-home");assert.equal(node("paasta-active-name").text,"Local demo");
    click("paasta-nav-settings");click("paasta-scheme-dark");
    assert.equal(mode,"dark");assert.equal(themeWrites,1);
    click("paasta-scheme-dark");assert.equal(themeWrites,1);
    assert.equal(node("paasta-settings-status").text,str["paasta.workspace.settings.saved"]);
  }
});
