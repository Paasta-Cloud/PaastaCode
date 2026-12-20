import {createServer} from "node:http";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {lstat,open,readdir,realpath} from "node:fs/promises";
import {join,resolve} from "node:path";

const mime={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",
  ".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".gif":"image/gif",
  ".webp":"image/webp",".avif":"image/avif",".svg":"image/svg+xml",".ico":"image/x-icon",
  ".woff":"font/woff",".woff2":"font/woff2"};
const safe=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,112}$/;
const assets=new Set(["assets","static","images","fonts"]);
const maxAsset=4*1024*1024,maxBytes=20*1024*1024,maxEntries=512;
function sameAssets(a,b){
  if(!a||a.size!==b.size)return false;
  for(const [name,file] of a){const next=b.get(name);if(!next||file.type!==next.type||!file.data.equals(next.data))return false;}
  return true;
}
const outcome=code=>({code:"project-preview-"+code});
const live=(signal,scopeCurrent)=>!signal?.aborted&&scopeCurrent()===true;

async function builtDir(workspace){
  const root=await realpath(resolve(workspace)),candidates=[];
  for(const parts of [["dist"],["web","dist"],["frontend","dist"]]){
    let path=root;
    try{
      for(const part of parts){
        path=join(path,part);
        const dir=await lstat(path);
        if(!dir.isDirectory()||dir.isSymbolicLink()||await realpath(path)!==path)throw Error("Noncanonical build directory");
      }
      const index=join(path,"index.html"),stat=await lstat(index);
      if(stat.isFile()&&!stat.isSymbolicLink()&&await realpath(index)===index&&
         stat.size&&stat.size<=maxAsset&&stat.nlink===1)candidates.push(path);
    }catch{}
  }
  return candidates.length>1?{ambiguous:true}:{path:candidates[0]};
}
async function snapshot(path,signal,scopeCurrent){
  const files=new Map();let total=0,entries=0;
  async function collect(parent,parts){
    const dir=await lstat(parent);
    if(!dir.isDirectory()||dir.isSymbolicLink()||await realpath(parent)!==parent)throw Error("Directory changed");
    const listing=await readdir(parent,{withFileTypes:true});
    entries+=listing.length;if(entries>maxEntries)throw Error("Preview entry limit");
    for(const entry of listing){
      if(!live(signal,scopeCurrent))throw Error("Preview scope changed");
      if(!safe.test(entry.name))continue;
      const fsPath=join(parent,entry.name),rel=[...parts,entry.name],key="/"+rel.join("/");
      if(entry.isDirectory()&&rel.length<5&&(parts.length||assets.has(entry.name))){await collect(fsPath,rel);continue;}
      if(!entry.isFile())continue;
      const type=mime[entry.name.match(/\.[A-Za-z0-9]+$/)?.[0]?.toLowerCase()];
      if(!type||(type.startsWith("text/html")&&key!=="/index.html"))continue;
      const stat=await lstat(fsPath);
      if(!stat.isFile()||stat.nlink!==1||await realpath(fsPath)!==fsPath)continue;
      if(stat.size>maxAsset||total+stat.size>maxBytes)throw Error("Preview byte limit");
      let file;
      try{
        file=await open(fsPath,"r");
        const opened=await file.stat();
        if(stat.dev!==opened.dev||stat.ino!==opened.ino||opened.size!==stat.size||opened.nlink!==1||await realpath(fsPath)!==fsPath)continue;
        const data=Buffer.alloc(stat.size);
        const {bytesRead}=await file.read(data,0,data.length,0);
        const after=await file.stat();
        if(bytesRead!==data.length||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw Error("Asset changed");
        files.set(key,{type,data});total+=data.length;
      }finally{await file?.close();}
    }
  }
  await collect(path,[]);
  if(!files.get("/index.html")?.data.length)throw Error("Missing index");
  return files;
}
function equal(value,key){
  const rendered=Buffer.from(value||"");
  return rendered.length===key.length&&timingSafeEqual(rendered,key);
}

export function createManagedProjectPreview({ttlMs=10*60*1000}={}){
 let busy=false,closed=false,current;
 const stop=()=>{if(current){const {server,timer}=current;current=undefined;clearTimeout(timer);server.closeAllConnections();server.close();}};
 function close(){closed=true;stop();}
 function status({workspace,sessionId}={}){
   if(closed||!current?.server.listening)return {state:"missing"};
   if(current.workspace!==workspace||current.sessionId!==sessionId)return {state:"foreign"};
   return {state:"owned",url:current.url};
 }
 function stopOwned(scope){
   if(busy||status(scope).state!=="owned")return false;
   stop();return true;
 }
 async function prepare({workspace,sessionId,signal,scopeCurrent,approve}={}){
   if(closed||typeof workspace!=="string"||!workspace||typeof sessionId!=="string"||!sessionId||
     typeof scopeCurrent!=="function"||typeof approve!=="function"||!live(signal,scopeCurrent))return outcome("cancelled");
   if(busy)return outcome("busy");
   busy=true;
   let server;
   try{
     const build=await builtDir(workspace).catch(()=>null);
     if(build?.ambiguous)return outcome("ambiguous");
     const path=build?.path;
     if(!path)return outcome("unavailable");
     if(!live(signal,scopeCurrent)||closed)return outcome("cancelled");
     const choice=await approve({recipe:"static-dist",workspace,sessionId},signal);
     if(!live(signal,scopeCurrent)||closed)return outcome("cancelled");
     if(choice!==true)return outcome("denied");
     const files=await snapshot(path,signal,scopeCurrent);
     if(!live(signal,scopeCurrent)||closed)return outcome("cancelled");
     if(current?.workspace===workspace&&current.sessionId===sessionId&&current.server.listening&&sameAssets(current.files,files))
       return {...outcome("ready"),url:current.url};
     const key=Buffer.from(randomBytes(24).toString("base64url")),secret="/__paasta_preview/"+key.toString()+"/";
     server=createServer({requestTimeout:3000,headersTimeout:3000,maxHeaderSize:4096},(req,res)=>{
       res.setHeader("Cache-Control","no-store");
       res.setHeader("X-Content-Type-Options","nosniff");
       res.setHeader("Referrer-Policy","no-referrer");
       res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
       const address=server.address(),cookie=req.headers.cookie?.match(/(?:^|; )paasta_preview=([A-Za-z0-9_-]+)(?:;|$)/)?.[1];
       if(!address||current?.server!==server||!["GET","HEAD"].includes(req.method)||
          req.headers.host!=="127.0.0.1:"+address.port||req.headers["sec-fetch-site"]==="cross-site"){
         res.writeHead(404).end();return;
       }
       const initial=equal(req.url,Buffer.from(secret));
       if(!initial&&!equal(cookie,key)){res.writeHead(404).end();return;}
       const requestPath=req.url.split("?")[0];
       const target=initial||requestPath==="/"?"/index.html":requestPath.startsWith(secret)?requestPath.slice(secret.length-1):requestPath;
       const file=files.get(target);
       if(!file){res.writeHead(404).end();return;}
       if(initial)res.setHeader("Set-Cookie","paasta_preview="+key.toString()+"; HttpOnly; SameSite=Strict; Path=/");
       res.writeHead(200,{"Content-Type":file.type,"Content-Length":file.data.length});
       res.end(req.method==="HEAD"?undefined:file.data);
     });
     await new Promise((ok,fail)=>{server.once("error",fail);server.listen({host:"127.0.0.1",port:0,exclusive:true},ok);});
     if(!live(signal,scopeCurrent)||closed){server.close();return outcome("cancelled");}
     stop();
     const timer=setTimeout(()=>{if(current?.server===server)stop();},ttlMs).unref();
     const url="http://127.0.0.1:"+server.address().port+secret;
     current={server,timer,workspace,sessionId,files,url};server.unref();
     return {...outcome("ready"),url};
   }catch{
     if(server?.listening)server.close();
     return outcome(!closed&&live(signal,scopeCurrent)?"failed":"cancelled");
   }finally{busy=false;}
 }
 return {prepare,close,status,stopOwned};
}
