import {readFile,writeFile,copyFile,mkdir,cp,rm} from 'node:fs/promises';
import {resolve,join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url)),desktop=resolve(root,'../../packages/desktop'),out=join(desktop,'target/web');
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8')),version=pkg.dependencies['@opencode/cli'];
if(!/^\d+\.\d+\.\d+$/.test(version))throw new Error('The engine must use an exact stable release');
// web.ps1 uses a staging directory beside Out. Both paths remain inside this checkout.
if(!resolve(out+'.next').startsWith(desktop+sep))throw new Error('UI staging must remain inside the desktop checkout');
const args=['-NoProfile','-File','scripts/web.ps1','-NoServe','-Out',out,...(process.argv.includes('--fast')?['-FastRelease']:[])];
const result=await new Promise((resolveExit,reject)=>{
  const child=spawn('pwsh',args,{cwd:desktop,windowsHide:true,stdio:'inherit',env:{...process.env,PAASTACODE_BRAND:'1',OPENCODE_RUNE_VERSION:version,OPENCODE_RUNE_BUILD_CHANNEL:'stable'}});
  child.once('error',reject);child.once('exit',resolveExit);
});
if(result!==0)throw new Error('Rune Web build failed: '+result);
await mkdir(join(out,'icons'),{recursive:true});await copyFile(join(root,'web/brand.png'),join(out,'icons/paastacode.png'));
for(const name of ['icon-192.png','icon-512.png','maskable-512.png'])await copyFile(join(root,'web/icons',name),join(out,'icons',name));
const manifestPath=join(out,'manifest.webmanifest'),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
await writeFile(manifestPath,JSON.stringify({...manifest,name:'پاستاکد | PaastaCode',short_name:'پاستاکد',lang:'fa',dir:'rtl',icons:[
  {src:'icons/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},
  {src:'icons/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},
  {src:'icons/maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'},
]},null,2)+'\n');
const index=join(out,'index.html');let html=await readFile(index,'utf8');
html=html.replace(/<title>[^<]*<\/title>/,'<title>PaastaCode</title>').replace(/<link\b[^>]*\brel=["'](?:icon|apple-touch-icon)["'][^>]*>/g,'');
html=html.replace(/(<meta name="apple-mobile-web-app-title" content=")[^"]*(">)/,'$1PaastaCode$2');
html=html.replace('<meta charset="utf-8">','<meta charset="utf-8"><link rel="icon" href="icons/paastacode.png"><link rel="apple-touch-icon" href="icons/icon-192.png">');
await writeFile(index,html);
await Promise.all(['index.html.br','index.html.gz','manifest.webmanifest.br','manifest.webmanifest.gz'].map(name=>rm(join(out,name),{force:true})));
const wasm=await readFile(join(out,'app_bg.wasm'));
await writeFile(join(out,'paastacode-ui.json'),JSON.stringify({brand:'PaastaCode',engineVersion:version,wasmSha256:createHash('sha256').update(wasm).digest('hex')},null,2)+'\n');
const destination=resolve(root,'engine-ui');
if(!destination.startsWith(resolve(root)+sep))throw new Error('UI bundle must remain inside the client');
await rm(destination,{recursive:true,force:true});await cp(out,destination,{recursive:true});
console.log('PaastaCode Rune '+version+' built at '+out);
