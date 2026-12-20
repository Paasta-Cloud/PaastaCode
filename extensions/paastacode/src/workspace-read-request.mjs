// An explicit relative path and line range in a single user request can
// authorize the same bounded read as the previous form. Never infer this
// permission from pasted multi-line text.
const location="([\\p{L}\\p{N}_][\\p{L}\\p{N}_./-]{0,199}:[0-9۰-۹٠-٩]{1,7}(?:-[0-9۰-۹٠-٩]{1,7})?)";
const quote=String.fromCharCode(96);
const prefix=new RegExp("^(?:please\\s+)?(?:read|inspect|show|بخون|بخوان|بررسی\\s+کن)\\s+"+quote+"?"+location+quote+"?(?:\\s|[؟?،!,؛;]|$)","iu");
const suffix=new RegExp("^"+quote+"?"+location+quote+"?\\s+(?:رو|را)\\s+(?:بخون|بخوان|بررسی\\s+کن)(?:\\s|[؟?،!,؛;]|$)","iu");
// A sentence of follow-up prose cannot add local paths. Only consider
// boundaries outside quoted paths or the literal query in find requests.
export function* workspaceScopeCandidates(text){
  let quoted="";
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c===quoted)quoted="";
      continue;
    }
    if(c==="\x60"||c==='"'){quoted=c;continue;}
    if(c==="\u2014"||c==="."&&(i+1===text.length||/\s/u.test(text[i+1]))){
      const scope=text.slice(0,i).trimEnd();
      if(scope)yield scope;
    }
  }
  yield text;
}
export function requestedWorkspaceRead(text){
  if(typeof text!=="string"||text.length>500||/[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(text))return null;
  const normalized=text.trim();
  let target;
  for(const scope of workspaceScopeCandidates(normalized)){
    // Do not downgrade unvalidated batch syntax to a one-file read.
    const match=prefix.exec(scope)||suffix.exec(scope);
    if(match){
      const index=scope.indexOf(match[1]);
      const tail=scope.slice(index+match[1].length);
      if((scope[index-1]===quote)!==tail.startsWith(quote))return null;
      const remaining=tail.replace(/^\x60/u,"");
      if(/^\s*[,;\u060c\u061b]/u.test(remaining))return null;
      target=match[1];
      break;
    }
  }
  if(!target)return null;
  const [path,line]=target.split(":");
  if(path.split("/").some(part=>!part||part.startsWith(".")||part.endsWith("."))||
     !/\.[\p{L}\p{N}]{1,12}$/u.test(path))return null;
  const [start,end=start]=line.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d>="۰"?0x6f0:0x660))).split("-").map(Number);
  if(!Number.isSafeInteger(start)||start<1||end<start||end-start>31)return null;
  return {path,start,end,confirmed:true};
}
