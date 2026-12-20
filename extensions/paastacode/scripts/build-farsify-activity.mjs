import {build} from "esbuild";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {spawnSync} from "node:child_process";

await mkdir(".artifacts/farsify-activity",{recursive:true});
await build({
  entryPoints:["web/farsify-activity-entry.jsx"],outfile:"web/farsify-activity.js",
  bundle:true,format:"esm",target:"es2022",minify:true,legalComments:"inline",charset:"utf8",
  define:{"process.env.NODE_ENV":'"production"'},
  banner:{js:"/* Farsify original components (FCL v1.0); see licenses/Farsify-FCL.md. React and Motion licenses under licenses/. */"}
});
const result=spawnSync(process.execPath,["node_modules/@tailwindcss/cli/dist/index.mjs","-i","scripts/farsify-activity.css","-o",
  ".artifacts/farsify-activity/utilities.css","--minify"],{stdio:"inherit"});
if(result.status!==0)throw result.error??new Error("Farsify component styles were not built");
const component=await readFile("web/farsify-activity.css","utf8");
const utilities=await readFile(".artifacts/farsify-activity/utilities.css","utf8");
await writeFile("web/farsify-activity.css","/* Farsify FCL v1.0, Tailwind MIT; see licenses. */\n"+utilities+"\n"+component);
