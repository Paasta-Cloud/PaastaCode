const command=/^\/syntax[ \t]+([A-Za-z0-9_][A-Za-z0-9_.\/-]{0,383})$/u;
const session=/^ses_[A-Za-z0-9_-]{1,128}$/u;
const reserved=/^(?:node_modules|con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/iu;
export function parseOpenCodeV2SyntaxCommand(text){
 if(typeof text!=="string"||text.length>410)return null;
 const match=command.exec(text.trim());
 if(!match||!/\.(?:[mc]?js)$/u.test(match[1]))return null;
 const source=match[1],parts=source.split("/");
 if(parts.length>16||parts.some(part=>!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/u.test(part)||part.endsWith(".")||reserved.test(part)))return null;
 // Fixed grammar check, not package discovery. .js and .mjs use module syntax.
 return {action:source.endsWith(".cjs")?"node.check-commonjs":"node.check-module",source};
}

const status=code=>({code});
export async function prepareOpenCodeV2SyntaxCheck({text,sessionID,broker,consent,signal}={}){
 const selection=parseOpenCodeV2SyntaxCommand(text);
 if(!selection)return null;
 const cancelled=()=>status("syntax-check-cancelled");
 const unavailable=()=>status("syntax-check-unavailable");
 if(signal?.aborted)return async()=>cancelled();
 if(typeof sessionID!=="string"||!session.test(sessionID)||typeof consent!=="string"||!consent||!broker||
   typeof broker.preview!=="function"||typeof broker.run!=="function")return async()=>unavailable();
 const scope=Object.freeze({sessionID,...selection});
 let preview;
 try{preview=await broker.preview(scope);}catch{return async()=>signal?.aborted?cancelled():unavailable();}
 if(signal?.aborted)return async()=>cancelled();
 if(preview?.readOnly!==true||preview.executesProjectCode||preview.action!==scope.action||preview.sessionID!==sessionID||
   preview.source!==scope.source||typeof preview.ticket!=="string")return async()=>unavailable();
 const ticket=preview.ticket;
 let used=false;
 return async function run(){
  if(used)return status("syntax-check-used");
  used=true;
  if(signal?.aborted)return cancelled();
  try{
   const handoff=await broker.run({...scope,ticket,consent});
   if(signal?.aborted)return cancelled();
   const result=handoff?.result;
   if(handoff?.action!==scope.action||handoff.readOnly!==true||typeof result?.valid!=="boolean"||
      result.exitCode!==(result.valid?0:1))return unavailable();
   const line=result.line;
   return {valid:result.valid,exitCode:result.exitCode,...(!result.valid&&Number.isSafeInteger(line)&&line>0&&line<=196608?{line}:{})};
  }catch{return signal?.aborted?cancelled():unavailable();}
 };
}
