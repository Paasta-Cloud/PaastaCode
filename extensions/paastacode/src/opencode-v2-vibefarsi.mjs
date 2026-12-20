import {createPublicMcp} from "./public-mcp.mjs";

export const openCodeV2VibeFarsiThemes=Object.freeze(["graphite","turquoise","saffron","pomegranate","lapis","paper"]);
const colors=Object.freeze([
 "background","foreground","card","card-foreground","popover","popover-foreground",
 "primary","primary-foreground","secondary","secondary-foreground","muted","muted-foreground",
 "accent","accent-foreground","destructive","destructive-foreground","border","input","ring",
 "sidebar","sidebar-foreground","sidebar-primary","sidebar-primary-foreground","sidebar-accent",
 "sidebar-accent-foreground","sidebar-border","sidebar-ring",
]);
const colorKeys=new Set(colors);
const selection=/^\/vibefarsi-theme[ \t]+([a-z]+)$/u;

export function parseOpenCodeV2VibeFarsiCommand(text){
 if(typeof text!=="string"||text.length>64)return null;
 const match=selection.exec(text.trim());
 return match&&openCodeV2VibeFarsiThemes.includes(match[1])?{theme:match[1]}:null;
}
const num=String.raw`\d{1,3}(?:\.\d{1,4})?`;
const hsl=new RegExp(String.raw`^(?:hsl\()?(${num})[ \t]+(${num})%[ \t]+(${num})%(\))?$`,"i");
const lch=new RegExp(String.raw`^oklch\((${num})(%)?[ \t]+(${num})[ \t]+(${num})\)$`,"i");
function color(value){
 if(/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value))return value.toLowerCase();
 const h=hsl.exec(value);
 if(h&&value.toLowerCase().startsWith("hsl(")===Boolean(h[4])&&+h[1]<=360&&+h[2]<=100&&+h[3]<=100)
  return `hsl(${+h[1]} ${+h[2]}% ${+h[3]}%)`;
 const k=lch.exec(value);
 if(k&&+k[1]<=(k[2]?100:1)&&+k[3]<=0.5&&+k[4]<=360)return `oklch(${+k[1]}${k[2]||""} ${+k[3]} ${+k[4]})`;
 return null;
}
function previewColors(parts){
 const found=new Map();
 for(const part of parts){
  if(part?.language?.toLowerCase?.()!=="css"||typeof part.code!=="string"||part.code.length>24576)continue;
  // CSS is never forwarded or used as executable content. Read only known declarations of simple colors.
  const text=part.code.replace(/\/\*[\s\S]*?\*\//g,"");
  for(const match of text.matchAll(/(?:^|[;{\r\n])[ \t]*--([a-z-]{1,32})[ \t]*:[ \t]*([^;\r\n}]{1,64})(?=[;\r\n}]|$)/gm)){
   const key=match[1];
   if(!colorKeys.has(key)||found.has(key))continue;
   const value=color(match[2].trim());
   if(value)found.set(key,value);
  }
 }
 return Object.fromEntries(colors.filter(key=>found.has(key)).map(key=>[key,found.get(key)]));
}
export async function readOpenCodeV2VibeFarsiTheme(theme,{fetcher=globalThis.fetch,signal}={}){
 if(!openCodeV2VibeFarsiThemes.includes(theme))return {code:"vibefarsi-theme-invalid"};
 const cancelled={code:"vibefarsi-theme-cancelled"},unavailable={code:"vibefarsi-theme-unavailable"};
 if(signal?.aborted)return cancelled;
 try{
  const dispatch=createPublicMcp("vibefarsi",{fetcher:(url,options)=>{
   if(signal?.aborted)throw signal.reason;
   return fetcher(url,signal?{...options,signal:AbortSignal.any([signal,options.signal])}:options);
  }});
  await dispatch({jsonrpc:"2.0",method:"notifications/initialized"});
  const envelope=await dispatch({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"get_theme",arguments:{name:theme}}});
  if(signal?.aborted)return cancelled;
  if(envelope?.result?.isError!==false)return unavailable;
  const preview=JSON.parse(envelope.result.content[0].text);
  if(!Array.isArray(preview?.data))return unavailable;
  const palette=previewColors(preview.data);
  if(!Object.keys(palette).length)return unavailable;
  return {code:"vibefarsi-theme-ok",theme,colors:palette};
 }catch{return signal?.aborted?cancelled:unavailable;}
}
