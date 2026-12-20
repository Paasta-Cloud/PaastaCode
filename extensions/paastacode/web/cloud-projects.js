import {icon} from './components.js';
import {paintServiceStatus,paintServiceNote} from './service-panels.js';

export function chooseCloudProject({request,name}){
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');dialog.className='cloud-project-dialog';dialog.setAttribute('aria-labelledby','cloud-project-title');
    dialog.innerHTML='<header class="dialog-heading"><div><p class="muted" data-workspace></p><h2 id="cloud-project-title">پروژه‌های فضای کار</h2></div><button type="button" data-close aria-label="بستن">بستن</button></header><p class="muted">هر بار یک پروژه فعال است. فایل‌ها، گفتگوها و ابزارهای هر پروژه جدا نگه داشته می‌شوند.</p><p role="status" aria-live="polite"></p><div data-projects></div><form><label for="cloud-project-name">پروژهٔ تازه</label><div class="cloud-project-create"><input id="cloud-project-name" name="name" required maxlength="80" placeholder="نام پروژه" dir="auto"><button type="submit">ساخت و باز کردن</button></div></form>';
    const q=s=>dialog.querySelector(s),status=q('[role=status]');q('[data-workspace]').textContent=name;
    q('[data-close]').prepend(icon('close'));document.body.append(dialog);dialog.showModal();let busy=false,finished=false,intent;
    function finish(value){if(finished)return;finished=true;dialog.close();dialog.remove();resolve(value);}
    const lock=value=>{busy=value;dialog.setAttribute('aria-busy',String(value));for(const node of dialog.querySelectorAll('button,input'))node.disabled=value;};
    const run=async work=>{
      if(busy)return;lock(true);
      paintServiceNote(status,"در حال دریافت اطلاعات…","running");
      try{await work();}catch(error){paintServiceNote(status,error.message,"failed");}
      finally{lock(false);}
    };
    async function select(project){await request('projects/select','POST',{id:project.id});finish(project);}
    function render(result){
      const projects=q('[data-projects]');projects.replaceChildren();
      for(const project of result.projects){
        const row=document.createElement('button');row.type='button';row.className='cloud-project-option';
        const selected=project.id===result.activeProject;
        row.setAttribute('aria-current',String(selected));row.setAttribute('aria-label',project.name);row.append(icon('folder'));
        const title=document.createElement('bdi');title.textContent=project.name;row.append(title);
        if(selected){
          const badge=document.createElement('span');paintServiceStatus(badge,'فعال','done');row.append(badge);
        }
        row.onclick=()=>run(()=>select(project));projects.append(row);
      }
      paintServiceNote(status,result.projects.length?"":"هنوز پروژه‌ای در این فضای ابری نیست.");
    }
    q('[data-close]').onclick=()=>finish(null);dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)finish(null);});
    q('form').onsubmit=event=>{event.preventDefault();void run(async()=>{const name=q('input').value.trim();if(!intent||intent.name!==name)intent={id:crypto.randomUUID(),name};await request('projects','POST',intent);await select(intent);});};
    void run(async()=>{try{render(await request('projects'));}catch(error){if(error.status===404){finish({id:'default',name:'پروژهٔ اصلی',legacy:true});return;}throw error;}});
  });
}
