import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const base=await realpath(tmpdir()),qa=await realpath(await mkdtemp(join(base,'paastacode-startup-')));
const documents=join(qa,'documents'),profile=join(qa,'profile'),fixture=join(qa,'app');
for(const directory of [documents,profile,fixture])await mkdir(directory,{recursive:true});
process.env.PAASTACODE_HOME=join(qa,'account');
const {stopWorkspace}=await import('../src/workspace-service.mjs');
const {readPrivate}=await import('../src/account.mjs');
const {workspaceKey}=await import('../src/runtime.mjs');
const source=fileURLToPath(new URL('../desktop/main.cjs',import.meta.url));
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
await writeFile(join(fixture,'package.json'),JSON.stringify({name:'paastacode-startup-fixture',version,main:'index.cjs'}));
await writeFile(join(fixture,'index.cjs'),`const {app}=require('electron');app.setPath('documents',${JSON.stringify(documents)});app.setPath('userData',${JSON.stringify(profile)});require(${JSON.stringify(source)});`);
const env={...process.env,PAASTACODE_DESKTOP_VISIBLE_SMOKE:'0'};
delete env.PAASTACODE_DESKTOP_SMOKE;delete env.ELECTRON_RUN_AS_NODE;
let application,pid;
try{
  // No --workspace argument: exercise the actual first-run path with isolated OS paths.
  application=await _electron.launch({executablePath:require('electron'),args:[fixture],env,timeout:60000});
  pid=await application.evaluate(()=>process.pid);
  const page=await application.firstWindow({timeout:30000});
  await page.locator('#account-dialog').waitFor({state:'visible',timeout:60000});
  assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
  assert.equal(await page.locator('#login').innerText(),'ورود با پاستا');
  await page.frameLocator('#workbench').getByRole('button',{name:'از اشتراک کدنویسی یا موجودی پرداخت به‌ازای مصرف پاستا استفاده کنید'}).waitFor({timeout:60000});
  assert.equal(await page.locator('#account-status').textContent(),'');
  assert.equal(new URL(page.url()).search,'');
  const directory=await realpath(join(documents,'Default Project'));
  const connection=await readPrivate(join(process.env.PAASTACODE_HOME,'workspace-'+workspaceKey(directory)+'.json'));
  assert.equal(connection.workspace,directory);
  await page.waitForFunction(()=>document.fonts.check('13px Vazirmatn')||document.fonts.check('13px Geist'),null,{timeout:30000});
  await mkdir('.artifacts',{recursive:true});await page.screenshot({path:'.artifacts/native-first-run.png'});
  console.log('Actual first run opened the original workbench directly, without online/local or folder prompts.');
}finally{
  await stopWorkspace(join(documents,'Default Project')).catch(()=>{});
  if(application)await Promise.race([application.evaluate(({app})=>app.exit(0)).catch(()=>{}),new Promise(resolve=>setTimeout(resolve,5000))]);
  if(pid)try{process.kill(pid,0);if(process.platform==='win32')spawnSync('taskkill',['/PID',String(pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else process.kill(pid,'SIGKILL');}catch{}
  assert(qa.startsWith(base+sep)&&qa.includes('paastacode-startup-'));
  await rm(qa,{recursive:true,force:true,maxRetries:10,retryDelay:500});
}
