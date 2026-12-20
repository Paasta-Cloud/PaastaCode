import test from "node:test";
import assert from "node:assert/strict";
import {prepareManualDeveloperCommand} from "../web/opencode-v2-manual-command.js";

test("only fixed harmless commands and printable project-relative sources are suggested",()=>{
 assert.deepEqual(prepareManualDeveloperCommand({action:"node.version"}),{
  action:"node.version",label:{fa:"نسخهٔ Node.js",en:"Node.js version"},command:"node --version",manualOnly:true,
 });
 assert.equal(prepareManualDeveloperCommand({action:"node.check-module",source:"src/fixture.mjs"}).command,"node --check -- src/fixture.mjs");
 assert.equal(prepareManualDeveloperCommand({action:"node.check-commonjs",source:"src/fixture.cjs"}).command,"node --check -- src/fixture.cjs");
 for(const [action,command] of [["npm.test","npm test"],["npm.build","npm run build"]]){
  const manual=prepareManualDeveloperCommand({action});assert.equal(manual.command,command);assert.equal(manual.runsProjectScripts,true);
 }
 for(const bad of [
  {action:"npm.test",args:["; anything"]},{action:"npm.build",command:"npm run something"},
  {action:"node.version",command:"echo foo"},{action:"bash"},{action:"node --eval foo"},{action:"__proto__"},
  ...["src/foo;bar.mjs","src/A|B.mjs","src/foo$(x).mjs","--require.mjs","C:/root.js","../unsafe.mjs",
    "src//double.mjs","src/node_modules/dependency.mjs","src/.env.mjs","src/quote'me.mjs","src/newline\nboom.mjs",
    "src/white space.mjs","src/console.cjs","src/app.js","src/con.mjs"].map(source=>({action:"node.check-module",source})),
 ])assert.throws(()=>prepareManualDeveloperCommand(bad),TypeError);
});
