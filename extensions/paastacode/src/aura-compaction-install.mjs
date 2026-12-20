import {createHash,randomUUID} from "node:crypto";
import {link,readFile,unlink,writeFile} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

export async function materializeAuraPlugin(home){
  // Electron's filesystem can read application .asar contents; the separate
  // OpenCode executable needs a physical file. Use only our bundled bytes.
  const source=await readFile(new URL("./aura-compaction-plugin.mjs",import.meta.url));
  const digest=createHash("sha256").update(source).digest("hex");
  const file=join(home,"aura-context-"+digest+".mjs");
  try{await readFile(file);}
  catch(error){
    if(error.code!=="ENOENT")throw error;
    const staging=join(home,"aura-context-"+randomUUID()+".tmp");
    try{
      await writeFile(staging,source,{mode:0o600,flag:"wx"});
      for(const wait of [0,20,50,100,200]){
        if(wait)await delay(wait);
        try{await link(staging,file);break;}
        catch(error){
          // A concurrent installer may already have published the same sealed file.
          // Never replace it: the shared exact-byte check below still rejects mismatches.
          if(error.code==="EEXIST")break;
          if(!["EPERM","EACCES","EBUSY"].includes(error.code)||wait===200)throw error;
        }
      }
    }
    finally{await unlink(staging).catch(()=>{});}
  }
  const stored=await readFile(file);
  if(!stored.equals(source))throw new Error("Bundled AURA hook content mismatch");
  return pathToFileURL(file).href;
}
