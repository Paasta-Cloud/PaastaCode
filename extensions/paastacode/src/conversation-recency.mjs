const keyLike=/^ses_[A-Za-z0-9]{1,120}$/;
const timeValue=x=>typeof x==="number"&&Number.isFinite(x)?x:typeof x==="string"?Date.parse(x)||0:0;
export function orderConversations(items,lastOpened={}){
  return [...items].sort((a,b)=>{
    const recency=m=>Math.max(timeValue(lastOpened[m.id]),timeValue(m.time?.updated??m.updated_at),timeValue(m.time?.created??m.created_at));
    return recency(b)-recency(a);
  });
}
export function openedConversations(previous,id,now=Date.now()){
  if(!keyLike.test(id))throw Error("شناسهٔ گفتگو معتبر نیست.");
  return Object.fromEntries(Object.entries({...previous,[id]:now}).filter(([key,value])=>keyLike.test(key)&&Number.isSafeInteger(value)&&value>0)
    .sort((a,b)=>b[1]-a[1]).slice(0,400));
}
