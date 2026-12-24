const {app,BrowserWindow,shell,dialog,ipcMain,Menu,session}=require("electron");
const path=require("node:path"),fs=require("node:fs/promises");
const {allowedExternal,billingPage}=require('./external-links.cjs');
let service,window,billingWindow,billingTarget,changing=false,updates;
const billingPartition="persist:paastacode-billing";
app.setName("PaastaCode");
// CI runners lack a usable GPU; keep native renderer acceptance on supported CPU rendering.
if(process.env.PAASTACODE_DESKTOP_SMOKE&&process.env.CI)app.disableHardwareAcceleration();
const requested=process.argv.find(arg=>arg.startsWith("--workspace="))?.slice(12);
const preferences=()=>path.join(app.getPath("userData"),"workspace.json");
async function folder(){
  const result=await dialog.showOpenDialog(...(window?[window]:[]),{title:"Open project",properties:["openDirectory","createDirectory"],defaultPath:app.getPath("documents"),buttonLabel:"Open project"});
  return result.canceled?null:result.filePaths[0];
}
async function openWorkspace(workspace){
  const {connectWorkspace}=await import("../src/workspace-service.mjs");
  const next=await connectWorkspace({workspace});
  if(service&&service.url!==next.url)await service.close();service=next;
  await window.loadURL(service.launchUrl);
  window.setTitle("PaastaCode "+app.getVersion());
  const {newer}=await import("../src/updates.mjs");
  if(service.version&&newer(app.getVersion(),service.version)){
    await window.webContents.executeJavaScript(`(()=>{const note=document.createElement('div');note.id='runtime-upgrade-notice';note.setAttribute('role','status');note.textContent='This project uses an older shared service. Finish active tasks, stop the project service from the Project menu, then reopen PaastaCode.';note.style.cssText='padding:12px 20px;background:#24344d;color:#f0f1f3;font:14px/1.9 Tahoma,sans-serif;flex-shrink:0';(document.querySelector('main')||document.body).prepend(note);})()`);
  }
  if(!process.env.PAASTACODE_DESKTOP_SMOKE){await fs.mkdir(path.dirname(preferences()),{recursive:true});await fs.writeFile(preferences(),JSON.stringify({workspace}),{mode:0o600});}
}
app.whenReady().then(async()=>{
  let workspace=requested;
  if(!workspace&&!process.env.PAASTACODE_DESKTOP_SMOKE)try{workspace=JSON.parse(await fs.readFile(preferences(),"utf8")).workspace;await fs.access(workspace);}catch{workspace=null;}
  if((!workspace||!requested&&workspace===path.join(app.getPath('userData'),'cloud-client'))&&!process.env.PAASTACODE_DESKTOP_SMOKE){
    workspace=path.join(app.getPath('documents'),'Default Project');
    await fs.mkdir(workspace,{recursive:true});
  }
  if(!workspace&&process.env.PAASTACODE_DESKTOP_SMOKE)workspace=process.cwd();
  if(!workspace){app.quit();return;}
  window=new BrowserWindow({title:"PaastaCode",width:1280,height:880,minWidth:360,minHeight:580,
    icon:path.join(__dirname,"icon.png"),show:process.env.PAASTACODE_DESKTOP_VISIBLE_SMOKE!=="0"&&(!process.env.PAASTACODE_DESKTOP_SMOKE||process.env.PAASTACODE_DESKTOP_VISIBLE_SMOKE==="1"),autoHideMenuBar:true,backgroundColor:"#f5f7fa",
    webPreferences:{preload:path.join(__dirname,"preload.cjs"),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
  window.webContents.setWindowOpenHandler(({url})=>{
    if(allowedExternal(url,process.env.PAASTACODE_CONSOLE||"https://console.paasta.cloud"))void shell.openExternal(url).catch(()=>dialog.showErrorBox('Unable to open browser','Open console.paasta.cloud/paastacode in your browser.'));
    return {action:"deny"};
  });
  window.webContents.on("page-title-updated",event=>event.preventDefault());
  window.webContents.on("will-navigate",(event,url)=>{if(new URL(url).origin!==service?.url)event.preventDefault();});
  window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  ipcMain.handle("paastacode:choose-workspace",async event=>{
    if(event.sender!==window.webContents||changing)return false;changing=true;
    try{
      const workspace=await folder();if(!workspace)return false;
      const result=await dialog.showMessageBox(window,{type:"question",title:"Open project",message:"Open another project?",detail:"Tasks in the previous project continue in its shared service. Files and sessions are preserved.",buttons:["Cancel","Open project"],defaultId:0,cancelId:0});
      if(result.response!==1)return false;await openWorkspace(workspace);return true;
    }finally{changing=false;}
  });
  ipcMain.handle('paastacode:billing',async(event,action)=>{
    const current=service;
    if(!current||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame
      ||new URL(event.senderFrame.url).origin!==current.url)throw new Error('Access denied.');
    const partition=session.fromPartition(billingPartition);
    if(action==='sign-out'){
      billingWindow?.destroy();
      await partition.clearStorageData();
      return;
    }
    if(action!=='open')throw new Error('Invalid billing action.');
    const response=await fetch(current.url+'/api/state',{
      headers:{Authorization:'Bearer '+current.capability},signal:AbortSignal.timeout(20000),
    });
    if(!response.ok||current!==service)throw new Error('Unable to read the Paasta account.');
    const {billingUrl,connected}=await response.json();
    if(!connected||!billingUrl||current!==service)throw new Error('Sign in with Paasta to manage billing.');
    const {consoleUrl}=await import('../src/account.mjs');
    const target=billingPage(billingUrl,consoleUrl());
    if(!target)throw new Error('Invalid Paasta billing address.');
    const billingOrigin=target.origin;
    if(billingWindow&&billingTarget===target.href){billingWindow.focus();return;}
    billingWindow?.destroy();
    partition.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    partition.setPermissionCheckHandler(()=>false);
    const panel=new BrowserWindow({parent:window,title:'PaastaCode Billing',width:1060,height:780,minWidth:360,minHeight:520,
      autoHideMenuBar:true,webPreferences:{partition:billingPartition,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}});
    billingWindow=panel;billingTarget=target.href;
    const allowNavigation=event=>{if(new URL(event.url).origin!==billingOrigin)event.preventDefault();};
    panel.webContents.on('will-navigate',allowNavigation);
    panel.webContents.on('will-redirect',allowNavigation);
    panel.webContents.on('page-title-updated',event=>event.preventDefault());
    panel.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    panel.on('closed',()=>{
      if(billingWindow===panel){billingWindow=null;billingTarget=null;}
      if(!window.isDestroyed())window.webContents.send('paastacode:billing-closed');
    });
    try{await panel.loadURL(target.href);}
    catch(error){if(!panel.isDestroyed()){panel.destroy();throw new Error('The Paasta billing page could not be opened.');}}
  });
  const {createUpdates}=require("./update-controller.cjs");
  let autoUpdater;try{({autoUpdater}=require("./updater-vendor.cjs"));}catch{({autoUpdater}=require("electron-updater"));}
  const {prepareDesktopUpdate}=await import("../src/workspace-service.mjs");
  const updatePreferences=path.join(app.getPath("userData"),"updates.json");
  updates=createUpdates({updater:autoUpdater,version:app.getVersion(),enabled:app.isPackaged&&!process.env.PAASTACODE_DESKTOP_SMOKE&&!process.env.PORTABLE_EXECUTABLE_FILE,
    load:async()=>{try{return JSON.parse(await fs.readFile(updatePreferences,"utf8"));}catch{return {};}},
    save:async value=>{await fs.mkdir(path.dirname(updatePreferences),{recursive:true});await fs.writeFile(updatePreferences,JSON.stringify(value),{mode:0o600});},
    prepare:()=>prepareDesktopUpdate(path.resolve(__dirname,"..").replace(/app\.asar(?=[\\/]|$)/,"app.asar.unpacked")+path.sep),beforeInstall:()=>{closing=true;},
    emit:state=>{if(!window.isDestroyed())window.webContents.send("paastacode:update-state",state);}});
  ipcMain.handle("paastacode:update",async(event,action,value)=>{
    if(event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)throw new Error("Access denied.");
    if(action==="state")return updates.state();
    if(action==="check")return updates.check();
    if(action==="download")return updates.download();
    if(action==="automatic")return updates.automatic(value);
    if(action==="install"){await updates.install();return updates.state();}
    throw new Error("Invalid action.");
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform==="darwin"?[{role:"appMenu"}]:[]),
    {label:"Project",submenu:[{label:"Open folder…",accelerator:"CmdOrCtrl+O",click:()=>window.webContents.executeJavaScript("window.paastacodeDesktop.chooseWorkspace()")},{label:"Stop project service and quit",click:async()=>{
      const result=await dialog.showMessageBox(window,{type:"question",title:"Stop project service",message:"Stop this project service?",detail:"This disconnects the web app, CLI and extension for this project. Files and sessions are preserved. Paasta deployments continue on the server.",buttons:["Cancel","Stop and quit"],defaultId:0,cancelId:0});
      if(result.response===1){await fetch(service.url+"/api/shutdown",{method:"POST",headers:{Authorization:"Bearer "+service.capability}});app.quit();}
    }},{role:"quit",label:"Close window"}]},
    {role:"editMenu",label:"Edit"},{role:"viewMenu",label:"View"},
    {label:"Help",submenu:[{label:"Check for updates",click:()=>window.webContents.executeJavaScript("document.getElementById('updates-open').click()")},{label:"About PaastaCode",click:()=>dialog.showMessageBox(window,{title:"PaastaCode",message:"PaastaCode "+app.getVersion(),detail:"Powered by OpenCode\nOpen-source fork under the MIT license\nGeist and Vazirmatn fonts: SIL OFL"})}]}
  ]));
  await openWorkspace(workspace);
  void updates.start();const updateTimer=setInterval(()=>{if(updates.state().automatic)void updates.check();},6*60*60*1000);updateTimer.unref();
  if(process.env.PAASTACODE_DESKTOP_SMOKE){
    if(process.env.PAASTACODE_EXPECT_VERSION&&app.getVersion()!==process.env.PAASTACODE_EXPECT_VERSION)throw new Error("Desktop package version does not match the release being verified.");
    const result=await window.webContents.executeJavaScript("document.fonts.ready.then(()=>({rtl:document.documentElement.dir,login:!!document.getElementById('login'),fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family.replaceAll(String.fromCharCode(34),'')),desktop:!!window.paastacodeDesktop,updates:!!document.getElementById('updates-open')}))");
    const requiredFont="Geist";
    const loaded=requiredFont?result.fonts.includes(requiredFont):result.fonts.some(font=>["YekanBakh","Vazirmatn"].includes(font));
    if(result.rtl!=="ltr"||!result.login||!loaded||!result.desktop||!result.updates)throw new Error("Desktop smoke failed: "+requiredFont+" must actually load.");
    if(process.env.PAASTACODE_DESKTOP_VISIBLE_SMOKE==="1")await window.webContents.executeJavaScript("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    const directory=process.env.PAASTACODE_SMOKE_OUTPUT||path.join(app.getPath("temp"),"paastacode-smoke");await fs.mkdir(directory,{recursive:true});
    await fs.writeFile(path.join(directory,"desktop.png"),(await window.webContents.capturePage()).toPNG());
    console.log("PaastaCode desktop smoke passed");app.quit();
  }
}).catch(error=>{console.error(error.message);app.exit(1);});
app.on("window-all-closed",()=>app.quit());
let closing=false;
app.on("before-quit",event=>{
  if(service&&!closing){event.preventDefault();closing=true;Promise.resolve(updates?.install(true)).then(installed=>{if(!installed)service.close().finally(()=>app.quit());});}
});
