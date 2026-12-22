const params=new URLSearchParams(location.hash.slice(1));
const capability=params.get('cap');
history.replaceState(null,'',location.pathname);
document.getElementById('account').href='/?account=1#cap='+encodeURIComponent(capability||'');
try{
  if(!capability)throw new Error('فضای کار را از برنامهٔ پاستاکد باز کنید.');
  const response=await fetch('/api/workbench',{headers:{Authorization:'Bearer '+capability}});
  const result=await response.json();if(!response.ok)throw new Error(result.error);
  if(result.taskBudgetDefault){const budget=document.getElementById('task-budget');budget.textContent='سقف هر درخواست: '+Number(result.taskBudgetDefault).toLocaleString('fa-IR')+' تومان';budget.hidden=false;}
  const frame=document.getElementById('workbench');
  let language='fa';try{language=JSON.parse(localStorage.getItem('opencode.global.dat:language')||'null')?.locale||'fa';}catch{}
  frame.src=result.url+'?language='+encodeURIComponent(language)+'#token='+encodeURIComponent(result.token);frame.hidden=false;
  document.getElementById('status').hidden=true;
}catch(error){document.getElementById('status').textContent=error.message;}
