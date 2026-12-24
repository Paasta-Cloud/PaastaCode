function allowedExternal(value,consoleOrigin){
  let target,consoleUrl;try{target=new URL(value);consoleUrl=new URL(consoleOrigin);}catch{return false;}
  if(target.username||target.password)return false;
  if(target.origin===consoleUrl.origin)return ['/cli/authorize','/paastacode','/api/paastacode/web/billing.html'].includes(target.pathname);
  return target.protocol==='https:';
}
function billingPage(value,consoleOrigin){
  let target;
  try{target=new URL(value);}catch{return null;}
  const managed=['https://paasta.cloud','https://console.paasta.cloud'].includes(consoleOrigin);
  const origin=managed?'https://console.paasta.cloud':consoleOrigin;
  const path=managed?'/paastacode':'/api/paastacode/web/billing.html';
  if(target.origin!==origin||target.pathname!==path||target.username||target.password)return null;
  return target;
}
module.exports={allowedExternal,billingPage};
