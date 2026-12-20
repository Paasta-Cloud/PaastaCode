// Read-only source transform; tests can instantiate the transformed binder from
// a scratch module. Do not mount this in a normal launcher or widen its scope.
function one(text,old,replacement){
 const lf=text.replace(/\r\n/g,"\n");
 if(lf.split(old).length!==2)throw Error("Cloud private binder anchor mismatch: "+old.slice(0,100));
 const result=lf.replace(old,replacement);
 return text.includes("\r\n")?result.replace(/\n/g,"\r\n"):result;
}
export function attachOptionalCloudProjectsPipe(source){
 let s=one(source,'import {randomBytes,timingSafeEqual} from "node:crypto";',
   'import {randomBytes,timingSafeEqual} from "node:crypto";\nimport {readRuneCloudPanelPacket} from "./rune-cloud-panel-reader.mjs";');
 s=one(s,"bindRuneNativePanelStdio({fromChild,toChild,broker,isCurrent,readAccount,readUsage}={})",
   "bindRuneNativePanelStdio({fromChild,toChild,broker,isCurrent,readAccount,readUsage,approvedCloudProjects=false,readCloudProjects}={})");
 s=one(s," const controller=new AbortController();",
   ' const controller=new AbortController();\n const cloudEnabled=approvedCloudProjects===true&&typeof readCloudProjects==="function";');
 s=one(s,"input.seq!==sequence+1||!commands.has(input.command)||",
   'input.seq!==sequence+1||!(commands.has(input.command)||cloudEnabled&&input.command==="cloud-snapshot")||');
 s=one(s,'   else if(input.command==="usage"){',[
   '   else if(input.command==="cloud-snapshot"&&cloudEnabled){',
   '    const packet=await readRuneCloudPanelPacket({command:"cloud-snapshot",seq:input.seq,readCloud:readCloudProjects,signal:controller.signal});',
   '    if(!current()){close();return;}',
   '    const kind=packet?.cloud?.access;',
   '    // This native command returns only the bounded projects count.',
   '    const access=kind==="ready"||kind==="account-required"?kind:"unavailable";',
   '    const projectCount=access==="ready"&&Number.isInteger(packet.cloud.projectCount)&&packet.cloud.projectCount>=0&&packet.cloud.projectCount<=100?packet.cloud.projectCount:null;',
   '    write({seq:input.seq,state:"cloud-"+access,cloud:{access,projectCount}});return;',
   '   }',
   '   else if(input.command==="usage"){',
 ].join("\n"));
 s=one(s," write({hello:1,token});"," write({hello:1,token,...(cloudEnabled?{cloudProjectsRead:true}:{})});");
 return s;
}
