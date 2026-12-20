import {build} from "esbuild";
await build({entryPoints:["web/liquid-glass-entry.js"],outfile:"web/liquid-glass.js",bundle:true,format:"iife",
 target:"es2022",minify:true,legalComments:"inline",banner:{js:"/* PaastaCode + Vaso 1.1.5 (MIT): licenses/vaso-MIT.txt */"}});
