const workspace=process.argv.find(arg=>arg.startsWith("--workspace="))?.slice(12);
const tell=message=>{if(process.connected)try{process.send(message);}catch{/* Direct CLI has no IPC. */}};
try{
  if(!workspace)throw Object.assign(new Error("پوشهٔ پروژه مشخص نشده است."),{code:"WORKSPACE_REQUIRED"});
  const {startServer}=await import("../src/server.mjs");
  const service=await startServer({workspace,hosted:process.argv.includes("--hosted"),daemon:true,onClosed:()=>process.exit(0)});
  tell({event:"ready"});
  if(process.connected)process.disconnect();
  if(!service.reused){for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>void service.close().then(()=>process.exit(0)));}
}catch(error){
  const code=["ERR_MODULE_NOT_FOUND","MODULE_NOT_FOUND"].includes(error.code)?"missing-module":
    ["EACCES","EPERM"].includes(error.code)?"workspace-permission":error.code==="ENOENT"||error.code==="WORKSPACE_REQUIRED"?"workspace-unavailable":
    error.code==="EADDRINUSE"?"local-port":"startup";
  if(process.connected)try{process.send({event:"failed",code},()=>process.disconnect());}catch{}
  else process.stderr.write("PaastaCode workspace startup failed ("+code+").\n");
  process.exitCode=1;
}
