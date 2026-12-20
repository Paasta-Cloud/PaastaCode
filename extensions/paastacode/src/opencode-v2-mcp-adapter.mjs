// Isolated migration adapter: only the authenticated OpenCode status endpoint.
const statuses=new Set(["connected","pending","disabled","failed","needs_auth"]);
const safeName=/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const record=value=>!!value&&typeof value==="object"&&!Array.isArray(value);
const fault=(status,message)=>Object.assign(new Error(message),{status,route:"GET /api/mcp"});

export function createOpenCodeV2McpAdapter(transport,configured){
  if(typeof transport?.request!=="function"||!Array.isArray(configured)||configured.length>100||
     configured.some(name=>typeof name!=="string"||!safeName.test(name))||new Set(configured).size!==configured.length)
    throw new TypeError("MCP status requires the isolated transport and known configured names.");
  const names=new Set(configured);
  return Object.freeze({async status(){
    if(!names.size)return {};
    const response=await transport.request("/api/mcp",{method:"GET"});
    if(response?.status!==200)throw fault(response?.status,"OpenCode 2 MCP status request failed.");
    const entries=response.data?.data;
    if(!Array.isArray(entries)||entries.length>512)throw fault(502,"Unexpected OpenCode 2 MCP list envelope.");
    const found=new Map();
    for(const entry of entries){
      if(!record(entry)||!names.has(entry.name))continue;
      if(found.has(entry.name))throw fault(502,"Ambiguous OpenCode 2 MCP status.");
      const status=record(entry.status)&&statuses.has(entry.status.status)?entry.status.status:"unavailable";
      // Error strings, server titles and integration IDs are untrusted and may
      // contain provider secrets from discovery; never forward them.
      found.set(entry.name,status);
    }
    return Object.fromEntries([...names].map(name=>[name,{status:found.get(name)||"unavailable"}]));
  }});
}
