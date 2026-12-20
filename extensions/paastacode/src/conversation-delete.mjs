// Ordered deletion of explicitly selected branches. Normal branches are never
// deleted indirectly; the caller checks each remaining child at commit time.
export function leafFirst(entries){
  const byId=new Map(entries.map(row=>[row.id,row]));
  const children=new Map();
  for(const row of entries){
    if(!byId.has(row.parentID)||row.id===row.parentID)continue;
    if(!children.has(row.parentID))children.set(row.parentID,[]);
    children.get(row.parentID).push(row);
  }
  const visiting=new Set(),done=new Set(),out=[];
  function walk(row){
    if(done.has(row.id)||visiting.has(row.id))return;
    visiting.add(row.id);
    for(const child of children.get(row.id)||[])walk(child);
    visiting.delete(row.id);done.add(row.id);out.push(row);
  }
  for(const row of entries)walk(row);
  return out;
}

// A lost response is not a failure or an invitation to dispatch a second
// deletion. Only a scoped 404 on an independent read proves absence.
export async function confirmedRemoval({remove,read,isSuccess}){
  let error;
  try{
    if(isSuccess(await remove()))return {state:"removed"};
  }catch(caught){error=caught;}
  try{await read();}
  catch(caught){if(caught?.status===404)return {state:"removed"};return {state:"uncertain"};}
  const status=error?.status;
  return {state:Number.isInteger(status)&&status>=400&&status<500&&status!==408&&status!==429?"blocked":"uncertain"};
}
