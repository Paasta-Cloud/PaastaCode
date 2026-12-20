// Read-only reusable Rune Native view. The trusted consumer supplies only a current projection.
const copy={
 fa:{title:'مدل‌ها و مصرف',readOnly:'فقط نمایش. این صفحه مدل را اجرا نمی‌کند و روش پرداخت را عوض نمی‌کند.',missing:'دادهٔ تأییدشدهٔ مدل و مصرف در دسترس نیست.',stale:'حساب تغییر کرده؛ دادهٔ قبلی نمایش داده نمی‌شود.',subscription:'اشتراک',wallet:'کیف پول',models:'مدل‌ها',usage:'مصرف',query:'جست‌وجوی مدل',placeholder:'نام مدل یا ارائه‌دهنده',all:'همه',coding:'کدنویسی',economic:'اقتصادی',original:'ترتیب فهرست',low:'ارزان‌ترین',high:'گران‌ترین',empty:'مدلی مطابق این فیلتر نیست.',unknown:'نامشخص',more:'بعدی',previous:'قبلی',price:'برآورد برای 1 میلیون توکن',mix:'90٪ ورودی، 10٪ خروجی، بدون کش؛ هزینهٔ قطعی نیست.',credits:'کردیت',toman:'تومان',image:'تصویر',file:'فایل',tools:'ابزار',webSearch:'وب‌سرچ',burst:'بازهٔ کوتاه',fiveHour:'5 ساعته',week:'هفتگی',period:'دورهٔ اشتراک',remaining:'مانده',used:'مصرف',total:'سقف',reset:'تازه‌سازی (UTC)',walletNote:'فقط تعرفهٔ API را نشان می‌دهد؛ پرداخت انجام نمی‌شود.',inactive:'روش پرداخت فعال نیست',active:'روش پرداخت فعلی'},
 en:{title:'Models and usage',readOnly:'Read only. This view cannot send requests or change funding.',missing:'Verified model and usage data is unavailable.',stale:'The account changed; previous data is hidden.',subscription:'Subscription',wallet:'Wallet',models:'Models',usage:'Usage',query:'Search models',placeholder:'Model or provider name',all:'All',coding:'Coding',economic:'Economical',original:'Catalogue order',low:'Lowest cost',high:'Highest cost',empty:'No models match these filters.',unknown:'Unknown',more:'Next',previous:'Back',price:'Estimate per 1 million tokens',mix:'90% input, 10% output, no cache; not a final charge.',credits:'credits',toman:'toman',image:'Image',file:'File',tools:'Tools',webSearch:'Web search',burst:'Short window',fiveHour:'5-hour',week:'Weekly',period:'Subscription period',remaining:'Remaining',used:'Used',total:'Limit',reset:'Resets (UTC)',walletNote:'Displays API rates only; it does not make a payment.',inactive:'Funding is inactive',active:'Current funding method'},
};
const labels=['image','file','tools','webSearch'];
const identity=/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/;
const categories=['all','coding','economic'];
const sorting=['original','low','high'];
const modes=['subscription','payg','paused'];
const number=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1e15?x:null;
const clean=x=>typeof x==='string'?x.slice(0,255).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim():'';
const norm=x=>clean(x).toLowerCase().replace(/\u064A/g,'\u06CC').replace(/\u0643/g,'\u06A9').replace(/[\u200c\u200d]/g,' ');
function verifiedEnvelope(v){
 return v?.schemaVersion===1&&v.status==='ready'&&v.readOnly===true&&v.dispatchEnabled===false&&v.walletFallback===false&&modes.includes(v.view?.activeMode)?v.view:null;
}
function priceOf(row,unit){
 const p=row.price;
 return p?.unit===unit&&p.tokens===1e6&&p.inputShare===.9&&p.outputShare===.1&&p.cacheShare===0&&p.estimate===true?number(p.value):null;
}
function modelRows(view,group,{query='',category='all',sort='original'}={}){
 const raw=view?.groups?.[group],unit=group==='wallet'?'toman':'credits';
 if(!Array.isArray(raw)||raw.length>200)return [];
 const terms=norm(query).split(/\s+/).filter(Boolean).slice(0,12),rows=[],seen=new Set();
 for(const row of raw){
  if(!row||row.group!==group||row.selectable!==false||row.previewOnly!==true||typeof row.id!=='string'||!identity.test(row.id)||seen.has(row.id))continue;
  seen.add(row.id);
  const name=clean(row.name)||row.id,provider=clean(row.provider),price=priceOf(row,unit);
  if(!terms.every(q=>[name,row.id,provider].some(f=>norm(f).includes(q))))continue;
  if(category==='coding'&&(!Array.isArray(row.categories)||!row.categories.includes('coding'))||category==='economic'&&price===null)continue;
  const badges=labels.filter(k=>row.capabilities?.[k]===true&&Array.isArray(row.badges)&&row.badges.includes(k));
  rows.push({id:row.id,name,provider,price,badges,unit});
 }
 if(sort==='low'||sort==='high'||category==='economic')rows.sort((a,b)=>a.price===null?b.price===null?0:1:b.price===null?-1:(sort==='high'?-1:1)*(a.price-b.price));
 return rows;
}
function display(n,unknown){
 const value=number(n);
 if(value===null)return unknown;
 if(value>0&&value<.0001)return '< 0.0001';
 const [whole,decimals]=value.toFixed(4).replace(/\.?0+$/,'').split('.'); return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(decimals?'.'+decimals:'');
}
function utc(x){return typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(x)?x.slice(0,19).replace('T',' '):null;}
function createModelUsageView({ctx,ui,read,changed,language=()=> 'fa',direction}){
 if(typeof read!=='function')throw new Error('Current projected read is required');
 const editor=ctx.CreateEditor(''),fire=()=>changed.Fire();
 let group='subscription',filter='all',sort='original',pane='models',page=0;
 function reset(tab='models'){group='subscription';filter='all';sort='original';pane=tab==='usage'?'usage':'models';page=0;editor.SetText('');fire();}
 editor.Changed.Connect(()=>{page=0;fire();});
 function render(){
  const en=language()==='en',t=key=>copy[en?'en':'fa'][key],dir=typeof direction==='function'?direction():en?'ltr':'rtl';
  const txt=(value,more={})=>ui.text(value,{dir,wrap:true,w:'full',size:13,...more});
  const title=(key)=>txt(t(key),{role:'heading',size:19,weight:'medium'});
  const btn=(key,label,run,active=false)=>ui.button({key:'paasta-data-'+key,text:t(label),variant:active?'contrast':'ghost',onPress:run});
  const stack=(key,children)=>ui.col({key:'paasta-data-'+key,w:'full',gap:8},children);
  const frame=(key,children)=>ui.frame({key:'paasta-data-'+key,w:'full',pad:12,gap:6,radius:10,border:'border-base',fill:'bg-base'},children);
  const pair=(key,children)=>ui.row({key:'paasta-data-'+key,w:'full',gap:7},children);
  const response=read(),view=verifiedEnvelope(response);
  const heading=[title('title'),txt(t('readOnly'),{color:'text-muted'})];
  if(!view)return stack('unavailable',[...heading,txt(t(response?.status==='stale-context'?'stale':'missing'),{role:'status',key:'paasta-data-missing'})]);
  const tabs=pair('tabs',['models','usage'].map(x=>btn('tab-'+x,x,()=>{pane=x;page=0;fire();},pane===x)));
  if(pane==='usage'){
   const cards=['burst','week','period'].map(key=>{
    const source=view.quota?.[key],credit=source?.unit==='credits'&&view.activeMode==='subscription'?source:null;
    const time=utc(credit?.resetAt);
    const amount=k=>t(k)+': '+display(credit?.[k],t('unknown'))+(number(credit?.[k])===null?'':' '+t('credits'));
    return frame('quota-'+key,[txt(t(key==='burst'&&view.quotaMeta?.burstSeconds===18000&&view.quotaMeta.verifiedFiveHour===true?'fiveHour':key),{weight:'medium'}),
      credit?txt(amount('remaining')+' · '+amount('used')+' · '+amount('total')):txt(t('unknown')),
      ...(time?[txt(t('reset')+': '+time,{dir:'ltr'})]:[])]);
   });
   return stack('usage',[...heading,tabs,...cards]);
  }
  const rows=modelRows(view,group,{query:editor.Text(),category:filter,sort});
  page=Math.min(page,Math.max(0,Math.ceil(rows.length/5)-1));const start=page*5;
  const slices=rows.slice(start,start+5).map(row=>frame('model-'+row.id,[
    txt(row.name,{dir:'auto',weight:'medium',key:'paasta-data-model-title-'+row.id}),
    ...(row.provider?[txt(row.provider,{dir:'auto',color:'text-muted'})]:[]),
    txt(t('price')+': '+display(row.price,t('unknown'))+(row.price===null?'':' '+t(row.unit)),{key:'paasta-data-price-'+row.id}),
    ...(row.badges.length?[txt(row.badges.map(t).join(' · '),{key:'paasta-data-capabilities-'+row.id,color:'text-muted'})]:[])]));
  function modeLabel(){return group==='wallet'?t('walletNote'):t(view.activeMode==='subscription'?'active':'inactive');}
  return stack('models',[...heading,tabs,
    pair('funding',['subscription','wallet'].map(x=>btn('funding-'+x,x,()=>{group=x;page=0;fire();},group===x))),
    txt(modeLabel(),{role:'status',color:'text-muted'}),
    ui.field({key:'paasta-data-search',editor,label:t('query'),placeholder:t('placeholder'),dir:'auto',w:'full'}),
    pair('filters',categories.map(x=>btn('filter-'+x,x,()=>{filter=x;page=0;fire();},filter===x))),
    pair('sort',sorting.map(x=>btn('sort-'+x,x,()=>{sort=x;page=0;fire();},sort===x))),
    txt(t('mix'),{color:'text-muted'}),
    ...(slices.length?slices:[txt(t('empty'),{role:'status'})]),
    ...(start||rows.length>start+5?[pair('pages',[
       ...(start?[btn('previous','previous',()=>{page--;fire();})]:[]),
       ...(rows.length>start+5?[btn('more','more',()=>{page++;fire();})]:[])])]:[])]);
 }
 return {render,reset};
}
module.exports={createModelUsageView,modelRows,verifiedEnvelope};
