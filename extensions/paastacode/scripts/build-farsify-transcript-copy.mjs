import {build} from "esbuild";
import {spawnSync} from "node:child_process";
await build({entryPoints:["web/farsify-transcript-copy-entry.jsx"],outfile:"web/farsify-transcript-copy.js",
 alias:{"lucide-react":"./web/farsify-transcript-copy-icons.jsx"},
 bundle:true,format:"esm",target:"es2022",minify:true,legalComments:"inline",define:{"process.env.NODE_ENV":'"production"'}});
const run=spawnSync(process.execPath,["node_modules/@tailwindcss/cli/dist/index.mjs","-i","scripts/farsify-transcript-copy.css","-o","web/farsify-transcript-copy.css","--minify"],{stdio:"inherit"});if(run.status!==0)throw run.error??Error("Farsify transcript copy build failed");
