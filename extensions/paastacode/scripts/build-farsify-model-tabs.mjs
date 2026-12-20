import {build} from "esbuild";
import {spawnSync} from "node:child_process";
await build({entryPoints:["web/farsify-model-tabs-entry.jsx"],outfile:"web/farsify-model-tabs.js",bundle:true,format:"esm",target:"es2022",minify:true,legalComments:"inline",define:{"process.env.NODE_ENV":'"production"'}});
const run=spawnSync(process.execPath,["node_modules/@tailwindcss/cli/dist/index.mjs","-i","scripts/farsify-model-tabs.css","-o","web/farsify-model-tabs.css","--minify"],{stdio:"inherit"});if(run.status!==0)throw run.error??Error("Farsify tabs CSS build failed");
