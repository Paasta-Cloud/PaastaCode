import {request as httpRequest} from "node:http";
import {pipeline} from "node:stream";
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {createHash} from 'node:crypto';

const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.wav':'audio/wav','.mp3':'audio/mpeg'};
async function localWorkbench(request,response,{runtime,path}){
  if(!['GET','HEAD'].includes(request.method)){response.writeHead(405).end();return;}
  const url=new URL(path,'http://localhost'),name=decodeURIComponent(url.pathname).replace(/^\//,'')||'index.html';
  const root=resolve(runtime.uiDirectory),file=resolve(root,name);
  if(!file.startsWith(root+sep)||name.endsWith('.map')){response.writeHead(404).end();return;}
  let bytes;
  try{bytes=await readFile(file);}catch(error){if(error.code!=='ENOENT')throw error;response.writeHead(404).end();return;}
  let hash='';
  if(name==='index.html'){
    let html=bytes.toString().replace(/<title>[^<]*<\/title>/,'<title>PaastaCode</title>');
    const script=html.match(/<script\b(?![^>]*\bsrc\s*=)[^>]*\bid=(["'])oc-theme-preload-script\1[^>]*>([\s\S]*?)<\/script>/i);
    if(script)hash=" 'sha256-"+createHash('sha256').update(script[2]).digest('base64')+"'";
    bytes=Buffer.from(html);
  }
  response.writeHead(200,{'Content-Type':types[extname(name)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'"+hash+"; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src * data: blob:; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'self' blob:; frame-ancestors 'self'"});
  response.end(request.method==='HEAD'?undefined:bytes);
}

// Rune is served from the pinned engine, including its matching WASM and assets.
// The engine's private server password never enters the web page.
export function proxyWorkbench(request,response,{runtime,path,origin,allowPaastaModels}) {
  if(runtime.uiDirectory&&!/^\/(?:api(?:\/|\?|$)|auth(?:\/|$)|openapi\.json)/.test(path))return localWorkbench(request,response,{runtime,path});
  return new Promise((resolve,reject)=>{
    const target=new URL(path,runtime.url);
    const headers={...request.headers,host:target.host,authorization:"Basic "+Buffer.from("opencode:"+runtime.password).toString("base64")};
    delete headers.cookie;delete headers.origin;delete headers.referer;delete headers['accept-encoding'];
    const upstream=httpRequest(target,{method:request.method,headers},async result=>{
      const outgoing={...result.headers,"cache-control":"no-store","referrer-policy":"no-referrer"};
      delete outgoing['set-cookie'];delete outgoing['access-control-allow-origin'];
      if(outgoing['content-security-policy'])outgoing['content-security-policy']=outgoing['content-security-policy'].replace(/frame-ancestors[^;]*/g,"frame-ancestors 'self'");
      if(outgoing.location){
        const redirect=new URL(outgoing.location,target);
        if(redirect.origin!==target.origin){result.destroy();reject(new Error("تغییر مسیر موتور معتبر نیست."));return;}
        outgoing.location=new URL(request.url,origin).pathname.slice(0,-target.pathname.length)+redirect.pathname+redirect.search;
      }
      if(request.method==='GET'&&target.pathname==='/api/model'&&result.statusCode===200){
        // The engine can briefly publish its built-in models during a location refresh.
        // Limit the catalog at the account boundary while preserving Rune's location data.
        try{
          const chunks=[];
          for await(const chunk of result)chunks.push(chunk);
          const catalog=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          catalog.data=allowPaastaModels?catalog.data.filter(model=>model.providerID==='paasta'):[];
          const bytes=Buffer.from(JSON.stringify(catalog));
          delete outgoing['transfer-encoding'];
          outgoing['content-length']=bytes.length;
          response.writeHead(result.statusCode,outgoing).end(bytes);
          resolve();
        }catch(error){reject(error);}
        return;
      }
      response.writeHead(result.statusCode,outgoing);
      pipeline(result,response,error=>error?reject(error):resolve());
    });
    upstream.on('error',reject);response.on('close',()=>upstream.destroy());
    pipeline(request,upstream,error=>{if(error)reject(error);});
  });
}

export function proxyWorkbenchUpgrade(request,socket,head,{runtime,path}) {
  const target=new URL(path,runtime.url);
  const upstream=httpRequest(target,{headers:{...request.headers,host:target.host,origin:target.origin,authorization:'Basic '+Buffer.from('opencode:'+runtime.password).toString('base64')}});
  upstream.on('upgrade',(response,peer,initial)=>{
    socket.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(response.headers).map(([name,value])=>name+': '+value).join('\r\n')+'\r\n\r\n');
    if(initial.length)socket.write(initial);if(head.length)peer.write(head);
    socket.pipe(peer).pipe(socket);socket.on('error',()=>peer.destroy());peer.on('error',()=>socket.destroy());
    socket.on('close',()=>peer.destroy());peer.on('close',()=>socket.destroy());
  });
  upstream.on('response',()=>{socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');});
  upstream.on('error',()=>socket.destroy());socket.on('close',()=>upstream.destroy());upstream.end();
}
