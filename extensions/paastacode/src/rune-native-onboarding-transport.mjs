// Dedicated native-main transport for the Paasta account panel. Never mount this
// on the generic Rune startup server or expose its secrets/tickets to a renderer.
import {createServer} from "node:http";
import {randomBytes,timingSafeEqual} from "node:crypto";

const gated=new Set(["login","enable-subscription"]);
const routes=new Map([["/login","login"],["/poll","poll"],["/enable-subscription","enable-subscription"],["/cancel","cancel"]]);
const stateValues=new Set([
 "account-changed","account-not-ready","already-attempted","already-signed-in","already-started","authorization-url-denied",
 "browser-approval-required","browser-unavailable","busy","closed","confirmation-required","expired","not-pending","not-pending-browser",
 "signed-in","subscription-configured","subscription-enable-required","subscription-not-verified","subscription-required","unavailable","waiting",
]);
const mint=()=>randomBytes(32).toString("base64url");
const ticketTtl=15000;
function publicReply(result){
 const state=stateValues.has(result?.state)?result.state:"unavailable";
 const out={state};
 if(state==="browser-approval-required"&&typeof result.userCode==="string"&&/^[A-Z0-9]{3,8}-[A-Z0-9]{3,8}$/.test(result.userCode))
   out.userCode=result.userCode;
 if(state==="waiting"&&Number.isSafeInteger(result.pollAfterMs)&&result.pollAfterMs>0&&result.pollAfterMs<=5000)
   out.pollAfterMs=result.pollAfterMs;
 return out;
}
const send=(res,http,body)=>{
 if(res.destroyed||res.headersSent)return;
 res.writeHead(http,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}).end(JSON.stringify(body));
};
async function envelope(req,command){
 if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers["content-type"]??"")||req.headers["transfer-encoding"])
  return null;
 const n=Number(req.headers["content-length"]);
 if(!Number.isSafeInteger(n)||n<2||n>128)return null;
 let length=0;const chunks=[];
 for await(const part of req){
  length+=part.length;
  if(length>n){req.destroy();return null;}
  chunks.push(part);
 }
 if(length!==n)return null;
 const raw=Buffer.concat(chunks).toString("ascii");
 if(!gated.has(command))return /^\s*\{\s*\}\s*$/.test(raw)?{}:null;
 const grant=/^\s*\{\s*"grant"\s*:\s*"([A-Za-z0-9_-]{43})"\s*\}\s*$/.exec(raw)?.[1];
 return grant?{grant}:null;
}
/**
 * authorizeClick is intentionally not an HTTP endpoint. The app's native main
 * process calls it only from the actual deliberate visible button interaction.
 * No normal app token, wallet action, provider transport, or target URL is accepted.
 */
export async function startRuneNativeOnboardingTransport({broker,isCurrent,clock=()=>performance.now()}={}){
 if(!broker||!["begin","openAuthorization","poll","enableSubscription","close"].every(k=>typeof broker[k]==="function")||
   typeof isCurrent!=="function"||typeof clock!=="function")throw TypeError("Trusted native onboarding controller required.");
 const token=mint(),secret=Buffer.from("Bearer "+token),tickets=new Map();
 let ended=false,closed=false,running=false;
 const current=()=>!ended&&!closed&&isCurrent()===true;
 function cancel(){if(ended)return;ended=true;tickets.clear();broker.close();}
 const listener=createServer({maxHeaderSize:4096,requestTimeout:5000},async(req,res)=>{
  try{
   const submitted=Buffer.from(req.headers.authorization||"");
   if(submitted.length!==secret.length||!timingSafeEqual(submitted,secret))return send(res,401,{state:"not-authorized"});
   if(req.method!=="POST"||req.headers.origin!==undefined)return send(res,405,{state:"not-allowed"});
   const command=routes.get(req.url);
   if(!command)return send(res,404,{state:"not-allowed"});
   if(!current()){cancel();return send(res,410,{state:"closed"});}
   const input=await envelope(req,command);
   if(!input)return send(res,400,{state:"invalid-command"});
   if(!current()){cancel();return send(res,410,{state:"closed"});}
   if(command==="cancel"){cancel();return send(res,200,{state:"closed"});}
   if(running)return send(res,409,{state:"busy"});
   if(gated.has(command)){
    const ticket=tickets.get(command);
    if(!ticket||ticket.until<=clock()||ticket.id!==input.grant)return send(res,403,{state:"confirmation-required"});
    tickets.delete(command);
   }
   running=true;
   try{
    let reply;
    if(command==="login"){
     reply=await broker.begin({confirmed:true});
     // The one visible action is labelled "Sign in in your browser", not just
     // "Prepare a code". It approves both start and opening the fixed console URL.
     if(reply?.state==="browser-approval-required"){
      if(!current()){cancel();return send(res,410,{state:"closed"});}
      const opened=await broker.openAuthorization({confirmed:true});
      reply=opened?.state==="waiting"?{state:"waiting",pollAfterMs:opened.pollAfterMs}:opened;
     }
    }else if(command==="poll")reply=await broker.poll();
    else reply=await broker.enableSubscription({confirmed:true});
    if(!current()){cancel();return send(res,410,{state:"closed"});}
    return send(res,200,publicReply(reply));
   }finally{running=false;}
  }catch{return send(res,503,{state:"unavailable"});}
 });
 await new Promise((ok,fail)=>{listener.once("error",fail);listener.listen(0,"127.0.0.1",ok);});
 return Object.freeze({
  url:"http://127.0.0.1:"+listener.address().port,
  nativeAuthorization(){if(!current())throw Error("Onboarding closed.");return "Bearer "+token;},
  authorizeClick(command){
   if(!current()||running||!gated.has(command))return null;
   const grant=mint();tickets.set(command,{id:grant,until:clock()+ticketTtl});return grant;
  },
  async close(){
   if(closed)return;closed=true;cancel();listener.closeAllConnections();
   await new Promise(ok=>listener.close(ok));
  },
 });
}

