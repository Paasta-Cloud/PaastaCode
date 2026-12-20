// Counts are evidence, not estimates. Never count strings from tool input or
// model prose; a completed write alone does not establish a line-wise delta.
const fileTools=new Set(["edit","write","multiedit","apply_patch"]);
const safeNumber=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER;
export function linePair(value){
  return value&&safeNumber(value.additions)&&safeNumber(value.deletions)?
    {additions:value.additions,deletions:value.deletions}:null;
}
const add=(a,b)=>{
 const sum={additions:a.additions+b.additions,deletions:a.deletions+b.deletions};
 return linePair(sum);
};
const pathOf=(...sources)=>sources.find(x=>typeof x==="string"&&x.length>0&&x.length<=2048&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x))||"";
export const pathKey=path=>/^[A-Za-z]:[\\/]|^\\\\/.test(path)?path.replaceAll("\\","/").toLowerCase():path.replaceAll("\\","/").replace(/^\.\//,"");
export function diffLinePair(diff){
  if(typeof diff!=="string"||!diff||diff.length>512000)return null;
  const lines=diff.split(/\r?\n/);if(lines.at(-1)==="")lines.pop();
  if(lines.length>12000)return null;
  let old=0,newer=0,additions=0,deletions=0,hunks=0;
  for(const line of lines){
    const header=/^@@ -(\d{1,9})(?:,(\d{1,9}))? \+(\d{1,9})(?:,(\d{1,9}))? @@(?: .*)?$/.exec(line);
    if(header){
      if(old||newer)return null;
      old=Number(header[2]??1);newer=Number(header[4]??1);hunks++;continue;
    }
    if(line==="\\ No newline at end of file"){if(!hunks)return null;continue;}
    if(old||newer){
      if(line.startsWith("+")){newer--;additions++;}
      else if(line.startsWith("-")){old--;deletions++;}
      else if(line.startsWith(" ")){old--;newer--;}else return null;
      if(old<0||newer<0)return null;
    }else if(!/^(?:diff --git |Index: |={3,}$|index |--- |\+\+\+ |new file mode |deleted file mode |old mode |new mode |similarity index |rename (?:from|to) |$)/.test(line))return null;
  }
  return hunks&&!old&&!newer?{additions,deletions}:null;
}
export function observedFileChange(part){
  if(part?.type!=="tool"||!fileTools.has(part.tool)||part.state?.status!=="completed")return null;
  const state=part.state, meta=state.metadata??{}, input=state.input??{};
  const fallback=pathOf(meta.filepath,input.filePath,input.path);
  const records=Array.isArray(meta.files)?meta.files:meta.filediff?[meta.filediff]:[];
  const rowOf=(record,fallbackPath)=>{
    const path=pathOf(record?.file,record?.filePath,record?.filepath,record?.path,record?.movePath,record,fallbackPath);
    // Native numeric fields are computed by the file tool itself, even when
    // the outer text was trimmed independently of the typed metadata.
    const counts=linePair(record)||(!meta.truncated?diffLinePair(record?.patch??record?.diff):null);
    return {path,counts};
  };
  let files;
  if(records.length){
    files=records.slice(0,120).map(record=>rowOf(record,records.length===1?fallback:""));
    if(records.length>120)files.push({path:"",counts:null});
  }else if(fallback)files=[{path:fallback,counts:linePair(meta)||(!meta.truncated?diffLinePair(meta.diff):null)}];
  else files=[{path:"",counts:linePair(meta)||(!meta.truncated?diffLinePair(meta.diff):null)}];
  return {id:part.callID||part.id||null,files};
}
export function byChangedFile(operations){
  const files=new Map(),seen=new Set();let unknown=0,known=0,total={additions:0,deletions:0};
  for(const operation of operations){
    if(operation.id){
      if(seen.has(operation.id))continue;
      seen.add(operation.id);
    }
    for(const entry of operation.files){
      const counts=linePair(entry.counts);
      if(counts){const next=add(total,counts);if(next){total=next;known++;}else unknown++;}
      else unknown++;
      if(!entry.path){if(counts)unknown++;continue;}
      const key=pathKey(entry.path);
      if(!files.has(key))files.set(key,{path:entry.path,counts:null,complete:true});
      const row=files.get(key);
      if(counts){const sum=row.counts?add(row.counts,counts):counts;if(sum)row.counts=sum;else row.complete=false;}
      else row.complete=false;
    }
  }
  return {files:[...files.values()],total:known?total:null,complete:unknown===0};
}
const format=new Intl.NumberFormat("fa-IR-u-nu-latn");
export function lineBadge(counts,{complete=true,unknownLabel=false}={}){
 const row=document.createElement("span");row.className="pc-line-delta";
 if(!linePair(counts)){
   if(!unknownLabel)return null;
   row.classList.add("pc-line-unknown");row.textContent="تعداد خطوط ثبت نشده";return row;
 }
 row.dir="ltr";
 const more=document.createElement("bdi"),less=document.createElement("bdi");
 more.className="pc-lines-added";less.className="pc-lines-removed";
 more.textContent="+"+format.format(counts.additions);less.textContent="−"+format.format(counts.deletions);
 row.setAttribute("aria-label",format.format(counts.additions)+" خط افزوده، "+format.format(counts.deletions)+" خط حذف شده"+(complete?"":"؛ فقط موارد ثبت‌شده"));
 row.title=complete?"خط‌های اضافه و حذف‌شده":"فقط تغییراتی که تعداد خطوطشان ثبت شده است";
 row.append(more,less);return row;
}
