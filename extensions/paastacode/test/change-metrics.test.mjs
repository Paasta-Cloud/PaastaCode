import {test} from "node:test";
import assert from "node:assert/strict";
import {observedFileChange,byChangedFile,diffLinePair} from "../web/change-metrics.js";
import {parseNumstat} from "../src/git.mjs";

const patch="Index: app.js\n===\n--- app.js\n+++ app.js\n@@ -1,2 +1,3 @@\n const keep=1;\n---actual source\n+++actual replacement\n+next\n";
test("strict unified diff counts actual hunk lines, not diff headers or a truncated hunk",()=>{
 assert.deepEqual(diffLinePair(patch),{additions:2,deletions:1});
 assert.equal(diffLinePair(patch.replace("+next\n","")),null);
 assert.equal(diffLinePair("+++ file\n--- file\n"),null);
 assert.deepEqual(diffLinePair("--- before\n+++ after\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file"),{additions:1,deletions:1});
});
test("only completed change tools use proven stats; writes without evidence are unknown; totals de-duplicate",()=>{
 const make=(tool,metadata,id,status="completed")=>({id,type:"tool",tool,state:{status,input:{filePath:"app.js",content:"Untrusted\ncontent\n"},metadata}});
 const a=observedFileChange(make("edit",{filediff:{file:"app.js",additions:2,deletions:1}},"a"));
 const b=observedFileChange(make("write",{filepath:"new.js",exists:false},"b"));
 const c=observedFileChange(make("apply_patch",{files:[{filePath:"app.js",additions:5,deletions:0},{filePath:"old.js",patch:"@@ -1 +0,0 @@\n-hello\n"}]},"c"));
 assert.deepEqual(b.files[0].counts,null);
 assert.equal(observedFileChange(make("edit",{diff:patch},"e","error")),null);
 assert.equal(observedFileChange(make("read",{filediff:{file:"app.js",additions:5,deletions:7}},"e")),null);
 assert.equal(observedFileChange(make("edit",{diff:patch,truncated:true},"e")).files[0].counts,null);
 const result=byChangedFile([a,b,a,c]);
 assert.equal(result.complete,false);
 assert.deepEqual(result.total,{additions:7,deletions:2});
 assert.deepEqual(result.files.map(file=>[file.path,file.counts]),[["app.js",{additions:7,deletions:1}],["new.js",null],["old.js",{additions:0,deletions:1}]]);
});
test("Git nul-separated statistics bind renames to new names, tolerate tabs and exclude binary counts",()=>{
 const counts=parseNumstat("1\t2\ta file\tname.txt\0"+"0\t0\t\0old.name\0نام نو.txt\0"+"-\t-\tasset.png\0");
 assert.deepEqual([...counts],[["a file\tname.txt",{additions:1,deletions:2}],["نام نو.txt",{additions:0,deletions:0}]]);
});
