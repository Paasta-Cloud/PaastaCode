import {build} from "esbuild";
import {spawnSync} from "node:child_process";
await build({
 entryPoints:["web/farsify-sidebar-navigation-entry.jsx"],outfile:"web/farsify-sidebar-navigation.js",
 bundle:true,format:"esm",target:"es2022",minify:true,legalComments:"inline",charset:"utf8",
 define:{"process.env.NODE_ENV":'"production"'},
 banner:{js:"/* Farsify original component (FCL v1.0); see licenses/Farsify-FCL.md. */"}
});
const result=spawnSync(process.execPath,["node_modules/@tailwindcss/cli/dist/index.mjs","-i","scripts/farsify-sidebar-navigation.css","-o","web/farsify-sidebar-navigation.css","--minify"],{stdio:"inherit"});
if(result.status!==0)throw result.error??new Error("Farsify sidebar styles were not built");
