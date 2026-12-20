// Receiver for an isolated, mock-only binary's exact inherited stdout frame.
// A receipt is synthetic test evidence, never authority to send any real prompt.
import {createHash,timingSafeEqual} from "node:crypto";
const prefix="PAASTA-RUNE-COMPOSER-FIXTURE/1 ";
const text="سلام\nWindows offline fixture";
const expected=Object.freeze({
 sessionID:"ses_OfflineFixture",messageID:"msg_native_fixture",modelID:"z-ai/glm-5.3-flash",
 textDigest:createHash("sha256").update(text,"utf8").digest("hex"),
});
const valid=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}$/u.test(v);
export function createPaastaGestureFixtureReceiver({nonce,approved=false}={}){
 if(approved!==true||!valid(nonce))throw TypeError("Dedicated synthetic native process required.");
 let consumed=false;
 return Object.freeze({
  accept(frame){
   if(consumed||!Buffer.isBuffer(frame)||frame.length>384)return null;
   const line=frame.toString("utf8");
   if(!line.startsWith(prefix)||!line.endsWith("\n")||line.indexOf("\n")!==line.length-1)return null;
   // A bad frame bearing the probe prefix ends the one-shot channel, not a retry.
   consumed=true;
   let body;
   try{body=JSON.parse(line.slice(prefix.length,-1));}catch{return null;}
   if(!body||Object.values(body).length!==5||!valid(body.nonce)||
      !timingSafeEqual(Buffer.from(nonce),Buffer.from(body.nonce))||
      Object.entries(expected).some(([k,v])=>body[k]!==v))return null;
   return Object.freeze({classification:"synthetic-native-button-evidence",productionDispatch:false,...expected});
  },
 });
}
