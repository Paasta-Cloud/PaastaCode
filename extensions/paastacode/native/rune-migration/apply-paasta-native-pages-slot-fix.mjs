import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";

export function registerPaastaNativePageSlots(kernel, regions) {
  const anchors={
    "static PAASTA_PAGE:":"pub(crate) static PAASTA_PAGE:",
    "static PAASTA_USAGE_CONTROLLER:":"pub(crate) static PAASTA_USAGE_CONTROLLER:",
  };
  let output=regions;
  for(const [privateSlot,visibleSlot] of Object.entries(anchors)){
    if(output.includes(visibleSlot)||output.split(privateSlot).length!==2)throw Error("Unexpected native page slot declaration");
    output=output.replace(privateSlot,visibleSlot);
  }
  const anchor="        crate::shell::view::sidebar::SIDEBAR_LIVE,";
  if(kernel.includes("regions::PAASTA_PAGE")||kernel.split(anchor).length!==2)throw Error("Unexpected native kernel slot registration");
  const eol=kernel.includes("\r\n")?"\r\n":"\n";
  const registration=[anchor,
    "        crate::shell::view::regions::PAASTA_PAGE,",
    "        crate::shell::view::regions::PAASTA_USAGE_CONTROLLER,"].join(eol);
  return {kernel:kernel.replace(anchor,registration),regions:output};
}

export async function adaptPaastaPageSlotFix(checkout,{apply=false}={}){
  if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
  const root=await realpath(checkout);
  if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
  const dir=join(root,"packages","desktop","apps","desktop","src");
  const files={kernel:join(dir,"kernel.rs"),regions:join(dir,"shell","view","regions.rs")};
  const input={};
  for(const [key,file] of Object.entries(files)){
    const st=await lstat(file);
    if(await realpath(file)!==file||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected source path");
    input[key]=await readFile(file,"utf8");
  }
  const output=registerPaastaNativePageSlots(input.kernel,input.regions);
  if(apply)for(const [key,file] of Object.entries(files))await writeFile(file,output[key]);
  return {ok:true,applied:apply,files:["kernel.rs","shell/view/regions.rs"]};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [checkout,flag,...rest]=process.argv.slice(2);
  if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-pages-slot-fix.mjs <isolated branded checkout> [--apply]");
  console.log(JSON.stringify(await adaptPaastaPageSlotFix(checkout,{apply:flag==="--apply"})));
}

