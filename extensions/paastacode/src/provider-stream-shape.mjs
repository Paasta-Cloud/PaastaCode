import {StringDecoder} from "node:string_decoder";
import {Transform} from "node:stream";
const maxFrame=131072,maxTools=48,maxArgument=65536,maxArgumentCapture=262144;
const finishNames=new Set(["stop","length","tool_calls","function_call","content_filter","completed","cancelled","failed","incomplete"]);
const bound=v=>Math.min(v,1e9);

// Parse bounded SSE frames only to classify terminal evidence. Output strings
// are transient; no generated text, tool names, IDs, or argument values escape.
export function observeProviderStream(path){
  const responses=path==="/responses",decoder=new StringDecoder("utf8"),tools=new Map();
  let remainder="",discardLine=false,skipLF=false,frame=[],frameBytes=0,discardFrame=false,kind="",events=0,bytes=0,malformed=0;
  let error=null,done=false,finish=null,usage=false,incomplete=false,captured=0;
  let visibleTextBytes=0,reasoningBytes=0,visibleTextSeen=false;
  function observeText(value,reasoning=false){
    if(typeof value!=="string")return;
    if(reasoning)reasoningBytes=bound(reasoningBytes+Buffer.byteLength(value));
    else{
      visibleTextBytes=bound(visibleTextBytes+Buffer.byteLength(value));
      visibleTextSeen||=/\S/u.test(value);
    }
  }
  function observeArgs(key,value,{replace=false}={}){
    if(typeof value!=="string"||!Number.isSafeInteger(key)||key<0||key>=maxTools)return;
    const former=tools.get(key);
    if(replace&&former?.chunks)captured-=former.bytes;
    const state=!replace&&former?former:{depth:0,string:false,escape:false,mismatch:false,bytes:0,chunks:[]};
    const added=Buffer.byteLength(value);
    if(state.chunks){
      if(state.bytes+added>maxArgument||captured+added>maxArgumentCapture||state.chunks.length>=4096){
        captured-=state.bytes;state.chunks=null;
      }else if(value){
        state.chunks.push(value);captured+=added;
      }
    }
    state.bytes=bound(state.bytes+added);
    for(const c of value){
      if(state.string){
        if(state.escape)state.escape=false;
        else if(c==="\\")state.escape=true;
        else if(c==='"')state.string=false;
      }else if(c==='"')state.string=true;
      else if(c==="{"||c==="[")state.depth++;
      else if(c==="}"||c==="]"){state.depth--;if(state.depth<0)state.mismatch=true;}
    }
    tools.set(key,state);
  }
  function consume(){
    const lines=frame,signal=kind,drop=discardFrame;
    frame=[];frameBytes=0;discardFrame=false;kind="";
    if(drop||!lines.length)return;
    events=bound(events+1);
    const raw=lines.join("\n").trim();
    if(raw==="[DONE]"){done=true;return;}
    let json;
    try{json=JSON.parse(raw);}catch{malformed=bound(malformed+1);return;}
    if(!json||typeof json!=="object"||Array.isArray(json)){malformed=bound(malformed+1);return;}
    // Paasta may emit its error as a flat SSE payload instead of {error:{...}}.
    // Recognize only exact structural signals; ordinary generated text is never inspected.
    const flatStreamError=json.type==="stream_error"||json.code==="stream_error"||signal==="stream_error";
    if(json.error||json.type==="error"||signal==="error"||flatStreamError||json.type==="response.failed"||signal==="response.failed"){
      const candidate=json.error??json.response?.error??(flatStreamError?{code:"stream_error",type:"stream_error"}:null);
      error={error:{code:typeof candidate?.code==="string"?candidate.code.slice(0,100):null,
        type:typeof candidate?.type==="string"?candidate.type.slice(0,100):null}};
      return;
    }
    if(responses){
      const type=typeof json.type==="string"?json.type:signal;
      if(type==="response.output_text.delta")observeText(json.delta);
      if(type==="response.reasoning_text.delta"||type==="response.reasoning_summary_text.delta")observeText(json.delta,true);
      if(type==="response.completed"){done=true;finish="completed";}
      if(type==="response.incomplete"){done=true;incomplete=true;finish=json.response?.incomplete_details?.reason==="max_output_tokens"?"length":"incomplete";}
      if(type==="response.cancelled"){done=true;incomplete=true;finish="cancelled";}
      if(type==="response.function_call_arguments.delta"||type==="response.function_call_arguments.done"||type==="response.output_item.done"&&json.item?.type==="function_call"){
        const value=type==="response.output_item.done"?json.item.arguments:type==="response.function_call_arguments.done"?json.arguments:json.delta;
        if(!Number.isSafeInteger(json.output_index)||json.output_index<0||json.output_index>=maxTools||typeof value!=="string")
          malformed=bound(malformed+1);
        else observeArgs(json.output_index,value,{replace:type!=="response.function_call_arguments.delta"});
      }
      if(json.response?.usage&&typeof json.response.usage==="object")usage=true;
    }else{
      const choices=Array.isArray(json.choices)?json.choices.slice(0,4):[];
      for(const choice of choices){
        if(!choice||typeof choice!=="object"||Array.isArray(choice)||choice.index!==undefined&&
          (!Number.isSafeInteger(choice.index)||choice.index<0||choice.index>=4)){malformed=bound(malformed+1);continue;}
        const delta=choice.delta;
        observeText(delta?.content);
        if(Array.isArray(delta?.content))for(const part of delta.content)if(part?.type==="text")observeText(part.text);
        observeText(delta?.reasoning_content??delta?.reasoning,true);
        if(finishNames.has(choice?.finish_reason))finish=choice.finish_reason;
        for(const t of Array.isArray(choice?.delta?.tool_calls)?choice.delta.tool_calls.slice(0,maxTools):[]){
          if(!t||typeof t!=="object"||Array.isArray(t)||!Number.isSafeInteger(t.index)||t.index<0||t.index>=12||
            t.function?.arguments!==undefined&&typeof t.function.arguments!=="string"){malformed=bound(malformed+1);continue;}
          const index=(choice.index??0)*12+t.index;
          observeArgs(index,t.function?.arguments??"");
        }
        if(choice?.delta?.function_call)observeArgs(47,choice.delta.function_call.arguments);
      }
      if(json.usage&&typeof json.usage==="object")usage=true;
    }
  }
  function line(text){
    const l=text.endsWith("\r")?text.slice(0,-1):text;
    if(!l){consume();return;}
    if(l.startsWith("event:"))kind=l.slice(6).trim().slice(0,40);
    if(!l.startsWith("data:")||discardFrame)return;
    const data=l.slice(5).replace(/^ /,"");
    frameBytes+=Buffer.byteLength(data)+1;
    if(frameBytes>maxFrame){frame=[];discardFrame=true;malformed=bound(malformed+1);return;}
    frame.push(data);
  }
  function feed(text){
    if(!text.length)return;
    const append=slice=>{
      if(discardLine)return;
      if(remainder.length+slice.length>maxFrame){remainder="";discardLine=true;discardFrame=true;frame=[];malformed=bound(malformed+1);}
      else remainder+=slice;
    };
    let start=skipLF&&text.charCodeAt(0)===10?1:0;
    skipLF=false;
    for(let i=start;i<text.length;i++){
      const c=text.charCodeAt(i);
      if(c!==10&&c!==13)continue;
      append(text.slice(start,i));
      if(!discardLine)line(remainder);
      remainder="";discardLine=false;
      if(c===13){
        if(text.charCodeAt(i+1)===10)i++;
        else if(i+1===text.length)skipLF=true;
      }
      start=i+1;
    }
    append(text.slice(start));
  }
  let ended=false;
  return {
    note(chunk){
      if(ended)return;
      bytes=bound(bytes+chunk.byteLength);feed(decoder.write(chunk));
    },
    finish(socketFailed=false){
      if(!ended){ended=true;feed(decoder.end());}
      const tail=!!(remainder.length||frame.length||discardLine||discardFrame);
      let open=0,bad=0,unchecked=0,largest=0;
      for(const state of tools.values()){
        largest=Math.max(largest,state.bytes);
        if(state.string||state.escape||state.depth!==0||state.mismatch)open++;
        if(!state.chunks){unchecked++;continue;}
        try{
          const args=JSON.parse(state.chunks.join(""));
          if(!args||typeof args!=="object"||Array.isArray(args))bad++;
        }catch{bad++;}
      }
      const toolTerminal=done||["stop","tool_calls","function_call","completed","length"].includes(finish);
      const end=error?"in-band-error":socketFailed?"socket-closed":incomplete||toolTerminal&&open>0?"incomplete":
        toolTerminal&&bad>0?"invalid-tool-input":tail&&!done?"framing-incomplete":done?(finish?"complete":"done-only"):finish?"finish-only":"missing-terminal";
      const flags={streamEnd:end,streamBytes:bytes,streamEvents:events,streamMalformedFrames:malformed,streamUnfinishedFrame:tail,streamUsageSeen:usage,streamFinish:finish,
        streamVisibleTextBytes:visibleTextBytes,streamVisibleTextSeen:visibleTextSeen,streamReasoningBytes:reasoningBytes,
        streamToolArgumentCount:tools.size,streamUnclosedToolArguments:open,streamMalformedToolArguments:bad,
        streamUncheckedToolArguments:unchecked,streamLargestToolArgumentBytes:bound(largest)};
      return {flags,error};
    }
  };
}


// The pinned Chat Completions SDK recognizes an error envelope, but not
// Paasta's flat stream_error event. Normalize only that exact typed event.
// Keep every other event byte-for-byte, including frames above the buffer cap.
export function normalizePaastaChatStreamErrors(){
  let stage=[],size=0,lineSize=0,firstByte=0,passthrough=false;
  function normalize(frame){
    if(!frame.includes("stream_error"))return frame;
    const raw=frame.toString("utf8"),newline=raw.includes("\r\n")?"\r\n":"\n";
    const lines=raw.split(newline),data=lines.filter(line=>line.startsWith("data:"));
    if(data.length!==1)return frame;
    let item;
    try{item=JSON.parse(data[0].slice(5));}catch{return frame;}
    if(!item||typeof item!=="object"||Array.isArray(item)||typeof item.message!=="string"||
      (item.code!=="stream_error"&&item.type!=="stream_error")||
      Object.keys(item).some(key=>key!=="type"&&key!=="code"&&key!=="message"))return frame;
    const nested={error:{type:"stream_error",code:"stream_error",message:"The provider interrupted the response stream."}};
    return Buffer.from(lines.map(line=>line===data[0]?"data: "+JSON.stringify(nested):line).join(newline));
  }
  return new Transform({
    transform(chunk,_,next){
      for(let offset=0;offset<chunk.length;){
        const newline=chunk.indexOf(10,offset);
        const end=newline===-1?chunk.length:newline+1;
        const fragment=chunk.subarray(offset,end);
        if(!lineSize&&fragment[0]!==10)firstByte=fragment[0];
        lineSize+=fragment.length-(newline===-1?0:1);
        if(!passthrough&&(size+fragment.length>maxFrame||stage.length>=4096)){
          for(const piece of stage)this.push(piece);
          stage=[];size=0;passthrough=true;
        }
        if(passthrough)this.push(fragment);
        else{stage.push(fragment);size+=fragment.length;}
        if(newline!==-1){
          const blank=lineSize===0||(lineSize===1&&firstByte===13);
          lineSize=0;firstByte=0;
          if(blank){
            if(!passthrough&&size){
              const frame=Buffer.concat(stage,size);
              let emitted=frame;
              try{emitted=normalize(frame);}catch{/* Keep the original frame. */}
              this.push(emitted);
            }
            stage=[];size=0;passthrough=false;
          }
        }
        offset=end;
      }
      next();
    },
    flush(next){for(const piece of stage)this.push(piece);next();}
  });
}
