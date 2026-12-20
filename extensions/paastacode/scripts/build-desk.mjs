import {build} from "esbuild"
import {join} from "node:path"
export async function buildDesk(dir) {
  await build({entryPoints:[join(dir,"desk.js")],bundle:true,outfile:join(dir,"desk.bundle.js"),tsconfigRaw:{},jsx:"automatic",format:"esm",minify:true,legalComments:"linked"})
}
