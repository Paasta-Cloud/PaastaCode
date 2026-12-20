import {build} from "esbuild";
await build({entryPoints:["web/farsify-billing-select-entry.jsx"],outfile:"web/farsify-billing-select.js",bundle:true,format:"esm",target:"es2022",minify:true,legalComments:"inline",charset:"utf8",define:{"process.env.NODE_ENV":'"production"'},banner:{js:"/* Farsify original GlideSelect (FCL v1.0); see licenses/Farsify-FCL.md. */"}});
