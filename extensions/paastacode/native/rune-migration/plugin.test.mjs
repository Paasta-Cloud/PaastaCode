import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
const root=new URL("./plugins/paasta-about/",import.meta.url);
const load=name=>readFileSync(new URL(name,root),"utf8");
assert.match(load("plugin.toml"),/^contract = "1.5"$/m);
for(const lang of ["en","fa"]){
  const messages=JSON.parse(load("locales/"+lang+".json"));
  const calls=[];
  const module={exports:null};
  runInNewContext(load("init.js"),{module,require(name){
    assert.equal(name,"@opencode/plugin");
    return {defineWindow:register=>register};
  }});
  let command;
  module.exports({GetService(name){
    assert(["I18n","Toast"].includes(name));
    return name==="I18n"?{T(key){assert(Object.hasOwn(messages,key));return messages[key];}}:{Info(...args){calls.push(args);}};
  },AddCommand(cmd){assert.equal(command,undefined);command=cmd;}});
  assert.equal(command.slash.name,"paasta-about");
  command.run();
  assert.deepEqual(calls,[[messages["paasta.about.title"],messages["paasta.about.status"]]]);
}
console.log("Pinned upstream Rune plugin shape exercised with test host; EN/FA command verified. Native runtime not exercised.");
