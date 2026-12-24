const {billingPage}=require('./external-links.cjs');
const billingPartition='persist:paastacode-billing';

function registerBilling({ipcMain,session,BrowserWindow},window,getService){
  let billingWindow,billingTarget;
  ipcMain.handle('paastacode:billing',async(event,action)=>{
    const current=getService();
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
    if(!response.ok||current!==getService())throw new Error('Unable to read the Paasta account.');
    const {billingUrl,connected}=await response.json();
    if(!connected||!billingUrl||current!==getService())throw new Error('Sign in with Paasta to manage billing.');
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
}

module.exports={registerBilling};
