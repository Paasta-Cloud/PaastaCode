import {build} from "esbuild";
await build({
  entryPoints:["web/farsify-workspace-switch-entry.jsx"],outfile:"web/farsify-workspace-switch.js",
  bundle:true,format:"esm",target:"es2022",minify:true,legalComments:"inline",charset:"utf8",
  define:{"process.env.NODE_ENV":'"production"'},
  banner:{js:"/* Farsify original component (FCL v1.0); see licenses/Farsify-FCL.md. */"}
});
