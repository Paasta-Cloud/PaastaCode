// shared workbench dialog surface; the original dismiss event and returnValue stay native
const observed=new WeakMap();
let load,headingSequence=0;
const heading=':scope > .dialog-heading,:scope > header,:scope > .modal-header,:scope > form > .dialog-heading,:scope > form > header';
const dismissLabel=button=>(button.getAttribute('aria-label')||button.title||button.textContent).trim();
function findDismiss(dialog){
 for(const area of dialog.querySelectorAll(heading)){
  for(const button of area.querySelectorAll('button')){
   const label=dismissLabel(button);
   if(button.closest('dialog')!==dialog||button.closest('.pa-modal-dismiss')||button.hidden)continue;
   const safeDialogCancel=button.hasAttribute('data-pa-safe-dismiss')&&button.type==='submit'&&
     button.form?.method==='dialog'&&button.formNoValidate&&button.value==='cancel';
   if(button.type==='submit'&&button.form&&!safeDialogCancel)continue;
   if(!button.hasAttribute('data-pa-modal-replaced')&&!button.getClientRects().length)continue;
   if(safeDialogCancel||/^(?:بستن(?:[\s‌]|$)|(?:close)(?:\s|$))/iu.test(label))return button;
  }
 }
 return null;
}
function enhance(dialog){
 if(!dialog.isConnected||!dialog.matches(':modal')||dialog.classList.contains('sidebar-page')||observed.has(dialog))return;
 dialog.dataset.paModal="true";
 if(!dialog.hasAttribute("aria-label")&&!dialog.hasAttribute("aria-labelledby")){
  const title=dialog.querySelector(":scope > h2,:scope > form > h2")||[...dialog.querySelectorAll(heading)].find(node=>node.closest("dialog")===dialog)?.querySelector("h2");
  if(title){
   if(!title.id){
    let id;do{id="pa-dialog-heading-"+(++headingSequence);}while(document.getElementById(id));
    title.id=id;
   }
   dialog.setAttribute("aria-labelledby",title.id);
  }
 }
 let live=true,installed,frame=0;
 const drop=()=>{
  if(installed){const {native,host,mount}=installed;installed=null;mount.unmount();host.remove();delete native.dataset.paModalReplaced;}
 };
 const dispose=()=>{
  if(!live)return;live=false;cancelAnimationFrame(frame);watch.disconnect();drop();observed.delete(dialog);
  dialog.removeEventListener('close',onClose);
 };
 const onClose=()=>{if(!dialog.open)dispose();};
 function sync(){
  if(!live||!dialog.isConnected||!dialog.open){dispose();return;}
  const native=findDismiss(dialog);
  if(installed?.native===native)return;
  drop();
  if(!native)return;
  load??=import('./farsify-activity.js').catch(()=>null);
  const target=native;
  void load.then(module=>{
   if(!live||!dialog.open||!dialog.isConnected||findDismiss(dialog)!==target||installed?.native===target||!module?.mountFarsifyDialogDismiss)return;
   const host=document.createElement('span');host.className='pa-modal-dismiss';host.dataset.farsify='sling-button';
   const restore=document.activeElement===target;target.before(host);
   try{
    const mount=module.mountFarsifyDialogDismiss(host,target,dismissLabel(target));
    installed={native:target,host,mount};target.dataset.paModalReplaced='true';
    if(restore&&!target.disabled)host.querySelector('button').focus({preventScroll:true});
   }catch{host.remove();}
  });
 }
 const watch=new MutationObserver(records=>{
  if(records.some(r=>r.target===dialog||r.target.closest?.(heading.replaceAll(':scope > ',''))||!installed?.native.isConnected)){
   cancelAnimationFrame(frame);frame=requestAnimationFrame(sync);
  }
 });
 observed.set(dialog,{dispose});dialog.addEventListener('close',onClose);
 watch.observe(dialog,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
 sync();
}
const lifecycle=new MutationObserver(records=>{
 for(const {target} of records){
  if(target.localName!=='dialog')continue;
  if(target.open)enhance(target);else observed.get(target)?.dispose();
 }
});
lifecycle.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
for(const dialog of document.querySelectorAll('dialog:modal'))enhance(dialog);
