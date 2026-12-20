import {createHash} from "node:crypto";
import {readFile,readdir} from "node:fs/promises";

export async function runtimeRevision(root=new URL("./",import.meta.url)) {
  const hash=createHash("sha256");
  const names=(await readdir(root)).filter(name=>name.endsWith(".mjs")).sort();
  for(const name of [...names,"../bin/workspace-daemon.mjs","../bin/workspace-helpers.mjs","../bin/workspace-tool-pool.mjs"]){
    hash.update(name).update("\\0").update(await readFile(new URL(name,root))).update("\\0");
  }
  return hash.digest("hex");
}
