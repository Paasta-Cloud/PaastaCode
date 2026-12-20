import {createHash} from "node:crypto";
import path from "node:path";

const MAX_HISTORY=4000,MAX_PARTS=20000,MAX_CHECKS=80;
const trustedActors=new WeakSet();
const types=Object.freeze({
  lint:1,typecheck:1,build:1,check:1,unit:2,integration:3,browser:4,runtime:4,security:5,independent:5,
});
const simpleToken=/^(?:[a-z0-9_.][a-z0-9_.:/\\*?@-]*|--?[a-z0-9][a-z0-9_.:-]*(?:=[a-z0-9_,./:\\*-]+)?)$/i;
const blockedArg=/^--?(?:help|h|version|v|watch(?:all)?|list(?:tests)?|showconfig|dry-run|passwithnotests|collect-only|co|bail=0)(?:=|$)/i;
const readOnly=new Set(["read","glob","grep","list","skill","todowrite","todoread","question","websearch","codesearch","webfetch",
  "paasta_workspace_code_map","paasta_workspace_project_brief","paasta_workspace_git_changes"]);
const noTests=/\b(?:no tests? (?:found|ran|collected|to run)|0\s+(?:tests?|items)\s+(?:collected|executed)|\[\s*no test files\s*\]|node:test run\(\) is being called recursively|tests?\s+0\b|# tests\s+0\b)/i;
const testsSkipped=/\b(?:skipped|todo)\s+[1-9]\d*\b/i;
const timeValue=v=>Number.isSafeInteger(v)&&v>0?v:null;
const ID=/^(?:msg|prt)_[A-Za-z0-9]{1,125}$/;
const digest=(a,b)=>createHash("sha256").update(a).update("\0").update(b).digest("hex").slice(0,20);

function namedScript(name){
  if(/^test(?::unit)?$/.test(name))return "unit";
  if(/^test:(?:integration|api)$/.test(name))return "integration";
  if(/^test:(?:e2e|browser|playwright)$/.test(name))return "browser";
  if(/^lint(?::check)?$/.test(name))return "lint";
  if(/^(?:typecheck|type-check|check:types)$/.test(name))return "typecheck";
  if(name==="build")return "build";
  if(name==="check")return "check";
  return null;
}

// This checks a recorded command's identity. It neither evaluates nor runs a command.
export function classifyVerificationCommand(command){
  if(typeof command!=="string"||command.length>4096||/[\r\n;&|<>()$!%\x00-\x1f'"\u0060]/.test(command))return null;
  const args=command.trim().split(/ +/);
  if(!args.length||args.length>96||args.some(a=>!simpleToken.test(a)||blockedArg.test(a)))return null;
  const cmd=args[0].toLowerCase().replace(/\.(?:cmd|exe)$/,"");
  const sub=args[1];
  if(["npm","pnpm","yarn","bun"].includes(cmd)){
    if(sub==="test"&&args.length===2)return "unit";
    if(sub==="run"&&args.length===3)return namedScript(args[2]);
    if(cmd==="yarn"&&args.length===2)return namedScript(sub);
    return null;
  }
  if(cmd==="node"&&sub==="--test"&&args.slice(2).every(a=>!a.startsWith("-")||/^--test-(?:reporter|name-pattern|concurrency)=[a-z0-9_:.-]+$/i.test(a)))return "unit";
  if(cmd==="node"&&sub==="--check"&&args.length===3&&!args[2].startsWith("-"))return "check";
  if(cmd==="pytest"||(cmd==="python"&&sub==="-m"&&args[2]==="pytest"))return "unit";
  if(cmd==="go"&&sub==="test")return "unit";
  if(cmd==="cargo"&&sub==="test")return "unit";
  if(cmd==="eslint"&&!args.includes("--fix"))return "lint";
  if(cmd==="ruff"&&sub==="check"&&!args.some(a=>/^--fix/.test(a)))return "lint";
  if(cmd==="tsc"&&args.includes("--noEmit"))return "typecheck";
  if(cmd==="playwright"&&sub==="test")return "browser";
  return null;
}

// Server-side capability: call only after independently authenticating the verifier, checking
// the workspace, and observing the result. Plain parsed JSON is not a trusted observation.
export function attestVerification({kind,status,timestamp,startedAt=timestamp}={}){
  if(!Object.hasOwn(types,kind)||!["PASSED","FAILED","SKIPPED"].includes(status)||!timeValue(timestamp)||!timeValue(startedAt)||startedAt>timestamp)
    throw new TypeError("Invalid trusted verification observation.");
  const row=Object.freeze({kind,status,timestamp,startedAt});trustedActors.add(row);
  return row;
}

const substantive=item=>item?.info?.role==="user"&&item.parts?.some(part=>
  !part.synthetic&&(part.type==="text"&&typeof part.text==="string"&&part.text.trim()||part.type==="file"));
const checkValue=(state,kind)=>{
  if(state.status!=="completed")return {status:"SKIPPED",reason:state.status==="error"?"execution-error":"incomplete",exitCode:null};
  const exit=state.metadata?.exit;
  if(!Number.isSafeInteger(exit)||exit<0||exit>0xffffffff)return {status:"SKIPPED",reason:"exit-not-reported",exitCode:null};
  if(exit!==0)return {status:"FAILED",reason:"nonzero-exit",exitCode:exit};
  // Output can disqualify an exit-0 check, but can never independently prove success.
  const test=types[kind]>=2;
  const output=typeof state.output==="string"?state.output:"";
  if(test&&(!output.trim()||noTests.test(output)||testsSkipped.test(output)||state.metadata?.truncated===true))
    return {status:"SKIPPED",reason:"test-execution-not-confirmed",exitCode:exit};
  return {status:"PASSED",reason:"zero-exit",exitCode:exit};
};

function compatibleDirectory(workdir,workspace){
  if(!workspace)return true;
  if(!workdir)return true; // OpenCode's default shell cwd is the loaded workspace.
  const windows=/^[a-z]:[\\/]/i.test(workspace)||workspace.startsWith("\\\\");
  const p=windows?path.win32:path.posix;
  if(!p.isAbsolute(workdir)||workdir.startsWith("\\\\?\\")||workdir.includes("\0"))return false;
  const from=p.resolve(workspace),to=p.resolve(workdir);
  const delta=p.relative(from,to);
  return delta===""||!p.isAbsolute(delta)&&delta!==".."&&!delta.startsWith(".."+p.sep);
}
export function verificationEvidence(engineHistory,{afterMessageId,requiredLevel=1,actorChecks=[],workspace}={}){
  if(!Number.isInteger(requiredLevel)||requiredLevel<0||requiredLevel>5)throw new TypeError("Invalid verification level.");
  const history=Array.isArray(engineHistory)?engineHistory.slice(-MAX_HISTORY):[];
  let base=afterMessageId===undefined?history.findLastIndex(substantive):history.findIndex(m=>m?.info?.id===afterMessageId&&substantive(m));
  let staleCount=0,processed=0,mutationAt=null,mutationSeq=-1,unknownMutation=false,truncated=false;
  const checks=new Map();
  if(base>=0){
    const lowerBound=timeValue(history[base].info?.time?.created);
    for(const message of history.slice(base+1)){
      if(message?.info?.role!=="assistant"||message.info.summary===true||!Array.isArray(message.parts))continue;
      for(const part of message.parts){
        if(++processed>MAX_PARTS){truncated=true;break;}
        if(part?.type!=="tool"||!part.state)continue;
        const state=part.state,kind=part.tool==="bash"?classifyVerificationCommand(state.input?.command):null;
        const timestamp=timeValue(state.time?.end),startedAt=timeValue(state.time?.start);
        if(!kind){
          if(!readOnly.has(part.tool)&&["completed","error","running"].includes(state.status)){
            mutationSeq=processed;
            if(!timestamp){unknownMutation=true;}
            else mutationAt=Math.max(timestamp,mutationAt??0);
          }
          continue;
        }
        const workdir=typeof state.input?.workdir==="string"?state.input.workdir.slice(0,4096):"";
        const id=digest(state.input.command.trim().replace(/ +/g," "),workdir);
        const row=compatibleDirectory(workdir,workspace)?checkValue(state,kind):{status:"SKIPPED",reason:"outside-workspace",exitCode:null};
        if((row.status==="PASSED"||row.status==="FAILED")&&(!timestamp||!startedAt||startedAt>timestamp)){
          row.status="SKIPPED";row.reason="timing-not-reported";
        }
        checks.set(id,{id:ID.test(part.id||"")?part.id:id,kind,level:types[kind],...row,timestamp,source:"engine",startedAt,seq:processed});
      }
      if(truncated)break;
    }
    const actors=Array.isArray(actorChecks)?actorChecks.slice(0,MAX_CHECKS):[];
    for(const row of actors){
      if(!trustedActors.has(row)||!lowerBound||row.startedAt<lowerBound)continue;
      const id="actor-"+row.kind+"-"+row.timestamp;
      checks.set(id,{id,kind:row.kind,level:types[row.kind],status:row.status,reason:"actor-observed",exitCode:null,
        timestamp:row.timestamp,source:"actor",startedAt:row.startedAt,seq:++processed});
    }
  }
  const counts={passed:0,failed:0,skipped:0};
  let verifiedLevel=null;
  const publicChecks=[];
  for(const entry of checks.values()){
    const {seq,startedAt,...row}=entry;
    // Serial ordering protects older checks; timestamps also detect an overlapping workspace change.
    if(mutationSeq>=0&&(unknownMutation||seq<mutationSeq||mutationAt&&startedAt!==null&&startedAt<=mutationAt)){
      staleCount++;row.status="SKIPPED";row.reason="workspace-may-have-changed";
    }
    if(row.status==="PASSED"){counts.passed++;verifiedLevel=Math.max(verifiedLevel??0,row.level);}
    else if(row.status==="FAILED")counts.failed++;
    else counts.skipped++;
    publicChecks.push(row);
  }
  const status=counts.failed?"FAILED":!truncated&&verifiedLevel!==null&&verifiedLevel>=requiredLevel?"PASSED":"NOT_VERIFIED";
  return {schemaVersion:1,status,verifiedLevel,requiredLevel,counts,checks:publicChecks.slice(-MAX_CHECKS),staleCount,truncated};
}
