// Match only the official loopback readiness banner; arbitrary URLs in logs
// must never replace a runtime's endpoint or receive its Basic credentials.
export function engineReadyUrl(line){
  const found=/^(?:opencode )?server listening on http:\/\/127\.0\.0\.1:(\d{1,5})\/?[ \t\r]*$/u.exec(line);
  if(!found)return null;
  const port=Number(found[1]);
  return port>0&&port<=65535?"http://127.0.0.1:"+port:null;
}

export function waitForEngineReady(child,{timeout=45_000}={}){
  return new Promise((resolve,reject)=>{
    let remaining="",discard=false,settled=false;
    const complete=(error,url)=>{
      if(settled)return;
      settled=true;clearTimeout(timer);
      child.stdout.off("data",data);child.off("exit",exited);child.off("error",failed);
      error?reject(error):resolve(url);
    };
    const exited=()=>complete(Object.assign(Error("OpenCode exited before readiness"),{code:"engine-exited"}));
    const failed=()=>complete(Object.assign(Error("OpenCode could not start"),{code:"engine-start"}));
    const data=chunk=>{
      for(const [index,line] of String(chunk).split("\n").entries()){
        if(index>0){
          if(!discard){const url=engineReadyUrl(remaining);if(url){complete(null,url);return;}}
          remaining="";discard=false;
        }
        if(!discard&&remaining.length+line.length<=4096)remaining+=line;
        else{remaining="";discard=true;}
      }
    };
    const timer=setTimeout(()=>complete(Object.assign(Error("OpenCode readiness timed out"),{code:"engine-timeout"})),timeout);
    child.once("exit",exited);child.once("error",failed);child.stdout.on("data",data);
    if(child.exitCode!=null||child.signalCode!=null)exited();
  });
}
