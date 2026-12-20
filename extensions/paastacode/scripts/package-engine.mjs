import {constants,createReadStream} from "node:fs";
import {copyFile,lstat,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {isAbsolute,join} from "node:path";
import {openCodeV2Contract as pinned} from "../src/opencode-v2-contract.mjs";

export function usesPackagedWindowsV2({target,platform,arch}){
  return target==="desktop"&&platform===pinned.platform&&arch===pinned.architecture;
}

export function desktopPackageManifest(pkg,platform){
  const manifest={...pkg,name:"paastacode",dependencies:{},devDependencies:{},scripts:{}};
  delete manifest.paastaDesktopEngine;
  if(usesPackagedWindowsV2(platform))manifest.paastaDesktopEngine=pinned.version;
  return manifest;
}

export async function assertVerifiedWindowsV2Engine(path){
  const found=typeof path==="string"&&isAbsolute(path)?await lstat(path).catch(()=>null):null;
  if(!found?.isFile())
    throw new Error("Windows x64 desktop OpenCode "+pinned.version+" is missing. Supply the verified official executable; V1 cannot be substituted.");
  const integrityError=()=>new Error("Windows x64 desktop OpenCode executable failed the pinned "+pinned.version+" integrity check.");
  if(found.size!==pinned.bytes)throw integrityError();
  const hash=createHash("sha256");
  for await(const bytes of createReadStream(path))hash.update(bytes);
  if(hash.digest("hex")!==pinned.sha256)throw integrityError();
}

// The caller gives this function a new private staging directory. The only
// published file has the same binary digest the runtime checks before launch.
export async function stageVerifiedWindowsV2Engine({source,client}){
  await assertVerifiedWindowsV2Engine(source);
  const folder=join(client,"engine-v2");
  await mkdir(folder);
  const destination=join(folder,"opencode.exe");
  await copyFile(source,destination,constants.COPYFILE_EXCL);
  await assertVerifiedWindowsV2Engine(destination);
  return destination;
}
