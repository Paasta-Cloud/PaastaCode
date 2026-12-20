import {build} from "esbuild";
await build({entryPoints:["web/farsify-workspace-entry.jsx"],outfile:"web/farsify-workspace.js",bundle:true,format:"esm",minify:true,target:"es2022",charset:"utf8",legalComments:"inline",define:{"process.env.NODE_ENV":'"production"'},banner:{js:"/* Farsify original DiscreteTabs and SpotlightCard; licenses/Farsify-FCL.md. */"}});
