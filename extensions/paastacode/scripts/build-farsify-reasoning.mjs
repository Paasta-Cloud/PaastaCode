import {build} from "esbuild";
await build({entryPoints:["web/farsify-reasoning-entry.jsx"],outfile:"web/farsify-reasoning.js",bundle:true,format:"esm",target:"es2022",minify:true,legalComments:"inline",define:{"process.env.NODE_ENV":'"production"'}});
