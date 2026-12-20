import {createHash} from "node:crypto";

const families=Object.freeze([
  ["simple-fix",["file","label"],["src/settings.js","Save changes"]],
  ["multi-file",["entry","module","integration"],["src/main.js","src/queue.js","test/integration.test.js"]],
  ["debugging",["log","threshold"],["Connection timed out","retry=2"]],
  ["refactoring",["contract","invariant"],["parse(input)","preserve ordering"]],
  ["ui",["selector","copy","breakpoint"],["#save","ذخیرهٔ تغییرات","390px"]],
  ["long-context",["decision","verification","rollback"],["do not merge automatically","test first","revert staged changes"]],
]);
const hash=object=>createHash("sha256").update(JSON.stringify(object)).digest("hex");
function makeTask(family,index) {
  const [category,requiredKeys,values]=family;
  const expected=requiredKeys.map((key,i)=>({key,value:values[i]+" ["+index+"]"}));
  const records=[
    ...expected.map((entry,i)=>({id:category+"-"+index+"-current-"+i,...entry,status:"current",text:entry.value})),
    ...expected.map((entry,i)=>({id:category+"-"+index+"-old-"+i,key:entry.key,value:"obsolete "+entry.value,status:"superseded",text:"Retained historical source"})),
    ...Array.from({length:category==="long-context"?60:20},(_,i)=>({id:category+"-"+index+"-other-"+i,key:"unrelated-"+i,value:"independent "+category+" note "+index+":"+i,status:"current",text:("Unrelated project background "+category+" ").repeat(1+i%4)})),
  ];
  // Fixed but non-adjacent evidence positions; nothing in the worker has the reference answers.
  const shift=index*3%records.length;
  const documents=records.slice(shift).concat(records.slice(0,shift));
  return {id:category+"-"+index,category,split:index<5?"development":index<8?"validation":"held-out",
    requiredKeys,documents,expected};
}
const tasks=families.flatMap(family=>Array.from({length:10},(_,i)=>makeTask(family,i)));
export const evolutionDataset=Object.freeze({id:"context-relevance-fixtures",title:"Context relevance fixtures",version:"1",tasks:tasks.length,
  fingerprint:hash(tasks),splits:Object.freeze({development:30,validation:18,"held-out":12}),kind:"deterministic-fixtures"});

// This Lab never evaluates supplied code; exact IDs reference immutable parent-owned fixture records.
export function labFixtures() {return structuredClone(tasks);}
export function verifyFixture(fixture,response,arm) {
  if(!response||!Array.isArray(response.ids)||response.ids.length>fixture.documents.length||
    new Set(response.ids).size!==response.ids.length) return {verified:false,outputBytes:null};
  const known=new Map(fixture.documents.map(row=>[row.id,row]));
  const selected=response.ids.map(id=>known.get(id));
  if(selected.some(row=>!row))return {verified:false,outputBytes:null};
  const selectedIds=new Set(response.ids);
  const integrity=fixture.documents.filter(row=>fixture.requiredKeys.includes(row.key)).every(row=>selectedIds.has(row.id));
  const projection=arm!=="candidate"||selected.every(row=>fixture.requiredKeys.includes(row.key));
  const verified=integrity&&projection&&fixture.expected.every(({key,value})=>{
    const current=selected.filter(row=>row.key===key&&row.status==="current");
    return current.length===1&&current[0].value===value;
  });
  return {verified,outputBytes:Buffer.byteLength(JSON.stringify(selected),"utf8")};
}
