// Read-only acceptance checker for a Rune renderer tree captured separately.
// This file deliberately does not launch a candidate or write any application state.
import {readFile,lstat} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const finite=x=>typeof x==="number"&&Number.isFinite(x);
const rect=node=>Array.isArray(node?.rect)&&node.rect.length===4&&node.rect.every(finite)?node.rect:null;

export function inspectStockRuneSidebar(view){
  if(!view||!Array.isArray(view.elements)||view.elements.length>25000||
     !Array.isArray(view.viewport)||view.viewport.length!==2||!view.viewport.every(finite))
    throw new Error("Expected an observed Rune renderer tree");
  const width=view.viewport[0],items=view.elements;
  const sidebar=items.find(node=>node.key==="sidebar"&&node.role==="navigation"&&rect(node)?.[2]>100);
  const panel=items.find(node=>node.key==="panel"&&node.role==="main"&&rect(node));
  const recent=items.find(node=>["nav-sessions-body","nav-sessions-panes"].includes(node.key)&&typeof node.path==="string"&&node.path.includes("/sidebar/"));
  const newSession=items.find(node=>node.key==="nav-new"&&node.role==="button"&&typeof node.path==="string"&&node.path.includes("/sidebar/"));
  const noOpeningDialog=!items.some(node=>node.role==="dialog"&&Number(node.opacity??1)>0&&rect(node)?.[2]>0);
  const sidebarRect=rect(sidebar),main=rect(panel);
  const physicalRight=Boolean(sidebarRect&&main&&sidebarRect[0]>=main[0]+main[2]-16&&sidebarRect[0]+sidebarRect[2]>=width-16);
  return {ok:Boolean(width>=768&&physicalRight&&recent&&newSession&&noOpeningDialog),width,physicalRight,
    recentSessions:!!recent,nativeNewSession:!!newSession,noOpeningDialog,observedOnly:true};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const paths=process.argv.slice(2);
  if(paths.length!==1){console.error("Usage: node smoke-stock-sidebar.mjs PATH-TO-ALREADY-CAPTURED-RUNE-TREE.json");process.exitCode=2;}
  else try{
    const stat=await lstat(paths[0]);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8*1024*1024)throw Error("A bounded renderer-tree file is required");
    const result=inspectStockRuneSidebar(JSON.parse(await readFile(paths[0],"utf8")));
    console.log(JSON.stringify(result));
    if(!result.ok)process.exitCode=1;
  }catch(error){console.error(error.message);process.exitCode=1;}
}

