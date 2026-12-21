// Compatibility boundary for Paasta's account/CLI adapters. The Rune workbench
// talks to the native v2 API; no v1 server or second engine is started.
export const ENGINE_VERSION='2.6.6';
export function permissionsV2(rules) {
  return rules.map(rule=>({action:rule.permission,resource:rule.pattern,effect:rule.action}));
}
export function mcpConfigV2(input){
  const {enabled,timeout,...config}=input;
  return {...config,codemode:false,...(enabled===undefined?{}:{disabled:!enabled}),...(typeof timeout==='number'?{timeout:{connection:timeout,catalog:timeout,execution:timeout}}:timeout?{timeout}:{})};
}

export async function callV2(runtime,path,options={}) {
  const {method="GET",body,timeout}=options;
  const request=(route,init={})=>runtime.requestV2(route,{timeout,...init});
  const session=value=>({...value,directory:value.location.directory,permission:value.permissions});
  const paged=async(route)=>{
    const data=[];let cursor;
    do {const url=new URL(route,"http://localhost");if(cursor){url.searchParams.delete("order");url.searchParams.set("cursor",cursor);}
      const page=await request(url.pathname+url.search);data.push(...page.data);cursor=page.cursor?.next;
    }while(cursor);
    return data;
  };
  if(path==="/global/health")return request("/api/info");
  if(path==="/path")return request("/api/location");
  if(path==="/skill")return (await request("/api/skill")).data;
  if(path==="/mcp"&&method==="GET")return Object.fromEntries((await request("/api/mcp")).data.map(server=>[server.name,server.status]));
  if(path==="/mcp"&&method==="POST"){
    await request('/api/experimental/mcp/'+encodeURIComponent(body.name),{method:'PUT',body:{config:mcpConfigV2(body.config)}});
    return callV2(runtime,'/mcp');
  }
  const auth=path.match(/^\/mcp\/([^/]+)\/auth(?:\/(callback))?$/);
  if(auth){
    runtime.oauthAttempts??=new Map();
    const name=decodeURIComponent(auth[1]);
    const servers=(await request('/api/mcp')).data;
    const server=servers.find(server=>server.name===name);
    if(!server?.integrationID)throw new Error('ورود این سرور هنوز آماده نیست.');
    const integrationRoute='/api/integration/'+encodeURIComponent(server.integrationID);
    const integration=(await request(integrationRoute)).data;
    if(method==='DELETE'){
      const attempt=runtime.oauthAttempts.get(name);
      if(attempt)await request(integrationRoute+'/connect/oauth/'+encodeURIComponent(attempt.attemptID),{method:'DELETE'});
      for(const connection of integration.connections.filter(connection=>connection.type==='credential'))await request('/api/credential/'+encodeURIComponent(connection.id),{method:'DELETE'});
      runtime.oauthAttempts.delete(name);return {ok:true};
    }
    if(auth[2]){
      const attempt=runtime.oauthAttempts.get(name);
      if(!attempt)throw new Error('درخواست ورود منقضی شده است.');
      await request(integrationRoute+'/connect/oauth/'+encodeURIComponent(attempt.attemptID)+'/complete',{method:'POST',body:{code:attempt.paste?body.url||body.code:body.code}});
      runtime.oauthAttempts.delete(name);return {status:'connected'};
    }
    const oauthMethod=integration.methods.find(method=>method.type==='oauth');
    if(!oauthMethod)throw new Error('ورود OAuth برای این سرور فعال نیست.');
    const attempt=(await request(integrationRoute+'/connect/oauth',{method:'POST',body:{methodID:oauthMethod.id}})).data;
    runtime.oauthAttempts.set(name,attempt);
    return {authorizationUrl:attempt.url,oauthState:new URL(attempt.url).searchParams.get('state')};
  }
  if(path==="/session/status")return (await request("/api/session/active")).data;
  if(path==="/session"&&method==="GET")return (await paged("/api/session?directory="+encodeURIComponent(runtime.workspace))).map(session);
  if(path==="/session"&&method==="POST"){
    const {permission,...input}=body;
    return session((await request("/api/session",{method,body:{...input,location:{directory:runtime.workspace},...(permission?{permissions:permissionsV2(permission)}:{})}})).data);
  }
  if(path==="/permission")return (await request("/api/permission/request")).data.map(p=>({...p,permission:p.action,patterns:p.resources}));
  const reply=path.match(/^\/permission\/([^/]+)\/reply$/);
  if(reply){
    const pending=(await request("/api/permission/request")).data.find(p=>p.id===reply[1]);
    if(!pending)throw new Error("درخواست دسترسی دیگر فعال نیست.");
    return request(`/api/session/${pending.sessionID}/permission/${pending.id}/reply`,{method:"POST",body:{decision:body.reply}});
  }
  const match=path.match(/^\/session\/(ses_[\w-]+)(?:\/(.+))?$/);
  if(match){
    const route="/api/session/"+match[1],action=match[2];
    if(!action&&method==="GET")return session((await request(route)).data);
    if(!action&&method==="PATCH"){
      const {permission,...input}=body;
      await request(route,{method,body:{...input,...(permission?{permissions:permissionsV2(permission)}:{})}});
      return session((await request(route)).data);
    }
    if(action==="abort")return request(route+"/interrupt",{method:"POST"});
    if(action==="prompt_async"||action==="message"&&method==="POST"){
      await runtime.prepareSession(match[1]);
      if(body.agent)await request(route+"/agent",{method:"POST",body:{agent:body.agent}});
      if(body.model)await request(route+"/model",{method:"POST",body:{model:{providerID:body.model.providerID,id:body.model.modelID}}});
      const result=await request(route+"/prompt",{method:"POST",body:{text:body.parts.filter(p=>p.type==="text").map(p=>p.text).join("\n"),files:body.parts.filter(p=>p.type==="file").map(p=>({uri:p.url,name:p.filename}))}});
      if(action==='prompt_async')return result;
      await request('/api/experimental/session/'+match[1]+'/wait',{method:'POST'});
      return (await callV2(runtime,'/session/'+match[1]+'/message')).at(-1);
    }
    if(action==="message")return Promise.all((await paged(route+"/message?order=asc")).filter(message=>['user','assistant','system','synthetic'].includes(message.type)).map(async message=>({
      info:{...message,role:message.type,time:message.time,finish:message.finish,error:message.error},
      parts:message.type==="assistant"?await Promise.all(message.content.map(async part=>{
        if(part.type!=='tool')return part;
        const shellID=part.state.data?.shellID||part.state.metadata?.shellID;
        const output=part.name==='shell'&&part.state.status==='running'&&shellID?(await request('/api/shell/'+encodeURIComponent(shellID)+'/output').catch(()=>null))?.data.output:undefined;
        return {...part,tool:part.name==='shell'?'bash':part.name,callID:part.id,state:{...part.state,metadata:{...part.state.metadata,...(output===undefined?{}:{output})},error:part.state.error?.message,output:part.state.content?.filter(item=>item.type==='text').map(item=>item.text).join('\n')}};
      })):[{type:"text",text:message.text||""},...(message.files||[]).map(file=>({type:'file',filename:file.name,mime:file.mime,url:'data:'+file.mime+';base64,'+file.data}))],
    })));
  }
  throw new Error("این عملیات به API جدید OpenCode منتقل نشده است: "+path.split("/")[1]);
}
