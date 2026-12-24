const $=id=>document.getElementById(id);
const capability=new URLSearchParams(location.hash.slice(1)).get('cap')||location.pathname.match(/^\/embed\/([^/]+)$/)?.[1];
// Retain the local capability in the fragment so reload works without persistent token storage.
history.replaceState(null,'',location.pathname+(capability&&!location.pathname.startsWith('/embed/')?'#cap='+encodeURIComponent(capability):''));
const frame=$('workbench'),dialog=$('account-dialog');
let state=null,frameRevision=null,refreshing=null,polling=null,generation=0;
const number=value=>value!==null&&value!==undefined&&Number.isFinite(Number(value))?Number(value).toLocaleString('en-US'):'—';
async function api(path,method='GET',body,timeout=20000){
  const response=await fetch('/api/'+path,{method,headers:{Authorization:'Bearer '+capability,...(method==='GET'?{}:{'Content-Type':'application/json','X-PaastaCode-Account':String(state?.accountRevision||1)})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(timeout)});
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error(response.status===409?'Your account changed. Please try again.':'Unable to connect to Paasta. Please retry or check your account in the console.'),{status:response.status});
  return result;
}
function disconnectFrame(){frame.hidden=true;frame.removeAttribute('src');frameRevision=null;}
function showAccount(){if(!dialog.open)dialog.showModal();}
async function mountWorkbench(epoch){
  if(frameRevision===state.accountRevision)return;
  // First launch may include starting the engine and migrating its local database.
  const workbench=await api('workbench','GET',undefined,120000);if(epoch!==generation)return;
  if(workbench.accountRevision!==state.accountRevision){disconnectFrame();throw new Error('Your account changed. Please refresh the connection.');}
  frame.src=workbench.url+'?language=en#token='+encodeURIComponent(workbench.token);
  frameRevision=state.accountRevision;frame.hidden=false;$('status').hidden=true;
}
function render(){
  const connected=state?.connected&&state.account;
  $('account').textContent=connected?(state.account.name||'Account'):'Sign in';
  $('account-summary').hidden=!connected;$('login').hidden=!!connected;
  $('connected-actions').hidden=!connected;$('identity').hidden=!connected;
  if(!connected){$('balance').textContent='';$('weekly').textContent='';$('billing-mode').textContent='';return;}
  $('identity').textContent=state.account.name||'Paasta account';
  $('reconnect').textContent=state.dailyLimitToman!=null?'Reconnect without app limit':'Refresh connection';
  $('balance').textContent='Balance '+number(state.account.balanceToman)+' toman';
  const coding=state.billingStatus,week=coding?.credits?.week;
  $('weekly').textContent=week?'Weekly '+number(week.remaining)+' / '+number(week.total)+' credits left':coding?.quotas?.week?'Weekly '+number(coding.quotas.week.remainingPercent)+'% remaining':'No active subscription';
  $('weekly').title=week?.resetAt?'Resets '+new Date(week.resetAt).toLocaleString('en-US'):'';
  $('billing-mode').textContent=coding?.mode==='subscription'?'Subscription':coding?.mode==='payg'?'PAYG':'Paused';
  $('billing').href=state.billingUrl||'https://console.paasta.cloud/paastacode';
}
async function refresh(){
  if(refreshing)return refreshing;
  const epoch=generation;
  refreshing=(async()=>{
    const next=await api('state');if(epoch!==generation)return;
    if(state?.accountRevision!==next.accountRevision)disconnectFrame();
    state=next;render();
    if(!state.connected){
      const first=frameRevision!==state.accountRevision;
      await mountWorkbench(epoch);
      if(first){$('account-status').textContent='';showAccount();}
      return;
    }
    if(state.error){disconnectFrame();throw new Error('Your Paasta account could not be refreshed.');}
    if(!state.configured&&state.billingStatus?.canConnectWithoutLimit){await api('connect','POST',{});const connected=await api('state');if(epoch!==generation)return;state=connected;render();}
    if(!state.configured){await mountWorkbench(epoch);$('account-status').textContent='Choose a Paasta subscription or PAYG in your account to continue.';showAccount();return;}
    await mountWorkbench(epoch);
    $('status').hidden=true;$('account-status').textContent='';
    $('verification').hidden=true;$('device-code').hidden=true;
    if(dialog.open&&!dialog.dataset.manual)dialog.close();
  })().catch(error=>{if(epoch!==generation)return;$('account-status').textContent=error.message;$('status').textContent=error.message;$('status').hidden=false;}).finally(()=>{refreshing=null;});
  return refreshing;
}
$('account').onclick=()=>{dialog.dataset.manual='true';showAccount();};
$('close-account').onclick=()=>{delete dialog.dataset.manual;dialog.close();};
$('login').onclick=async()=>{
  $('login').disabled=true;$('account-status').textContent='';
  try{
    const result=await api('login','POST',{});
    $('verification').href=result.url;$('verification').hidden=false;
    $('device-code').textContent='Verification code: '+result.code;$('device-code').hidden=false;
    $('verification').click();
    if(polling)clearInterval(polling);
    let pending=false;
    polling=setInterval(async()=>{if(pending)return;pending=true;try{const result=await api('login/poll','POST',{});if(!result.pending){clearInterval(polling);polling=null;delete dialog.dataset.manual;await refresh();}}catch(error){clearInterval(polling);polling=null;$('account-status').textContent=error.message;}finally{pending=false;}},3000);
  }catch(error){$('account-status').textContent=error.message;}finally{$('login').disabled=false;}
};
$('billing').onclick=async event=>{
  const desktop=window.paastacodeDesktop;
  if(!desktop?.billing)return;
  event.preventDefault();
  $('account-status').textContent='';
  try{await desktop.billing('open');}
  catch(error){dialog.dataset.manual='true';showAccount();$('account-status').textContent=error.message;}
};
$('billing-mode').onclick=()=>$('billing').click();
window.paastacodeDesktop?.onBillingClosed?.(()=>void refresh());
$('reconnect').onclick=async()=>{try{if(state.dailyLimitToman!=null){await $('logout').onclick();await $('login').onclick();return;}await api('connect','POST',{});delete dialog.dataset.manual;await refresh();}catch(error){$('account-status').textContent=error.message;}};
$('logout').onclick=async()=>{
  generation++;disconnectFrame();if(polling){clearInterval(polling);polling=null;}
  $('logout').disabled=true;
  try{await api('logout','POST',{});state=null;render();await window.paastacodeDesktop?.billing?.('sign-out').catch(()=>{});$('verification').hidden=true;$('device-code').hidden=true;$('account-status').textContent='';}
  catch(error){$('account-status').textContent=error.message;}
  finally{$('logout').disabled=false;await refreshing;await refresh();}
};
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data==='paastacode:account'){dialog.dataset.manual='true';showAccount();}});

if(window.paastacodeDesktop?.update){
  const desktop=window.paastacodeDesktop;
  const labels={idle:'Ready to check',checking:'Checking for updates…',available:'Update available',current:'PaastaCode is up to date',downloading:'Downloading update…',ready:'Ready to install',error:'Update failed. Please retry.',unavailable:'Updates are unavailable in this build'};
  const renderUpdate=next=>{$('update-status').textContent=labels[next.phase]+(next.availableVersion?' · '+next.availableVersion:'');$('update-automatic').checked=next.automatic;$('update-download').hidden=next.phase!=='available';$('update-install').hidden=next.phase!=='ready';$('update-check').disabled=['checking','downloading','unavailable'].includes(next.phase);};
  const update=async(action,value)=>{try{renderUpdate(await desktop.update(action,value));}catch{$('update-status').textContent=labels.error;}};
  desktop.onUpdate(renderUpdate);$('updates-open').hidden=false;
  $('updates-open').onclick=()=>{dialog.dataset.manual='true';showAccount();$('update-controls').hidden=false;void update('state');};
  for(const action of ['check','download','install'])$('update-'+action).onclick=()=>void update(action);
  $('update-automatic').onchange=()=>void update('automatic',$('update-automatic').checked);
}
if(capability){await refresh();setInterval(()=>void refresh(),15000);window.addEventListener('focus',()=>void refresh());}
else{$('status').textContent='Open this workspace from PaastaCode.';$('account').disabled=true;}
