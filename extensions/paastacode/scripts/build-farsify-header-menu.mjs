import {build} from "esbuild";
import {spawnSync} from "node:child_process";
await build({entryPoints:["web/farsify-header-menu-entry.jsx"],outfile:"web/farsify-header-menu.js",bundle:true,format:"esm",target:"es2022",minify:true,legalComments:"inline",define:{"process.env.NODE_ENV":'"production"'}});
const run=spawnSync(process.execPath,["node_modules/@tailwindcss/cli/dist/index.mjs","-i","scripts/farsify-header-menu.css","-o","web/farsify-header-menu.css","--minify"],{stdio:"inherit"});if(run.status!==0)throw run.error??Error("Farsify header build failed");
