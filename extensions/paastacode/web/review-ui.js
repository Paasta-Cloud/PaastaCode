// Shared safe DOM rendering for the web client and VS Code's nonce-protected view.
globalThis.PaastaReview={
// Only create text nodes and fixed token classes. Never insert model HTML.
highlight(code,text,language){
  if(text.length>64000||/^(txt|text|plain|plaintext)$/i.test(language)){
    code.textContent=text;
    return;
  }
  const matcher=/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|^\s*#[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\b(import|export|from|as|let|const|var|function|return|async|await|if|else|for|while|throw|try|catch|finally|class|static|new|interface|type|extends|implements|public|private|def|in|of|yield|pass|except|with|fn|func|struct|enum|package|use|switch|case|break|continue|default|select|where|insert|into|update|delete|join|order|by|group|and|or|not|void|int|string|bool|number)\b|\b(true|false|null|undefined|none|0x[\da-f]+|\d+(?:\.\d+)?)\b|([a-z_$][\w$]*)(?=\s*\()|(<\/?[\w-]+)|([a-z_$][\w$-]*)(?=\s*:)/gim;
  const kinds=["comment","string","keyword","literal","function","tag","property"];
  const fragment=document.createDocumentFragment();
  let end=0,amount=0;
  for(const token of text.matchAll(matcher)){
    if(++amount>2500)break;
    fragment.append(text.slice(end,token.index));
    const span=document.createElement("span");span.textContent=token[0];fragment.append(span);
    span.className="syntax-"+kinds[token.slice(1).findIndex(Boolean)];
    end=token.index+token[0].length;
  }
  fragment.append(text.slice(end));
  code.append(fragment);
},
  fileDiff(container,result){
    container.replaceChildren();container.className='diff-collection';
    const scopes=[['تغییرات ثبت‌نشده',result.worktree],['آمادهٔ کامیت',result.staged],['فایل تازه',result.untracked]].filter(([,text])=>text);
    for(const [title,text] of scopes.length?scopes:[['پیش‌نمایش',result.text]]){
      const section=document.createElement('section'),heading=document.createElement('h3'),code=document.createElement('pre');heading.dir='rtl';heading.textContent=title;globalThis.PaastaReview.diff(code,text||'تفاوت متنی ثبت نشده است.');section.append(heading,code);container.append(section);
    }
  },
  checks(container,checks=[]){
    const signature=JSON.stringify(checks);if(container.dataset.signature===signature)return;
    const expanded=new Set(Array.from(container.querySelectorAll('details[open]')).map(row=>row.dataset.key)),focused=document.activeElement?.closest('details')?.dataset.key,scroll=container.scrollTop;
    container.replaceChildren();container.dataset.signature=signature;container.className='verification-list';
    const title=document.createElement('h3');title.textContent='بررسی‌ها و تست‌ها';container.append(title);
    if(!checks.length){const empty=document.createElement('p');empty.className='muted';empty.textContent='هنوز نتیجهٔ قابل تأییدی برای تست، lint یا build ثبت نشده است.';container.append(empty);return;}
    const labels={passed:'موفق',failed:'ناموفق',running:'در حال اجرا',unknown:'نتیجه نامشخص'},symbols={passed:'',failed:'×',running:'◷',unknown:'?'};
    for(const [index,check] of checks.entries()){
      const row=document.createElement('details');row.dataset.outcome=check.status;row.dataset.key=index+':'+check.command;row.open=expanded.has(row.dataset.key);
      const summary=document.createElement('summary'),status=document.createElement('span'),command=document.createElement('bdi');
      status.className='verification-status';status.textContent=[symbols[check.status],labels[check.status]].filter(Boolean).join(' ');command.dir='ltr';command.textContent=check.command;summary.append(status,command);
      const description=document.createElement('p');description.textContent=check.exit===null?'کد خروج ثبت نشده است؛ خروجی را بررسی کنید.':'کد خروج: '+check.exit.toLocaleString('fa-IR-u-nu-latn');
      const output=document.createElement('pre');output.dir='ltr';output.textContent=check.output||'خروجی متنی ثبت نشده است.';row.append(summary,description,output);container.append(row);if(focused===row.dataset.key)summary.focus({preventScroll:true});
    }
    container.scrollTop=scroll;
  },
  // Validate whole hunks before presenting source line offsets in chat. An
  // incomplete or malformed patch is still readable, but does not get numbers.
  chatDiff(container,text,language){
    const lines=text.replace(/\r\n/g,"\n").split("\n");
    if(lines.at(-1)==="")lines.pop();
    const header=/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?:.*)$/;
    const sections=[];
    let current=null;
    for(const [index,line] of lines.entries()){
      const match=header.exec(line);
      if(line.startsWith("@@ ")||line.startsWith("diff --git ")){
        if(current)current.end=index;
        current=null;
        if(!match)continue;
        const bounds=[Number(match[1]),Number(match[2]??1),Number(match[3]),Number(match[4]??1)];
        if(!bounds.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=0x7fffffff))continue;
        current={start:index+1,end:lines.length,bounds};sections.push(current);
      }
    }
    const numbers=new Map();
    for(const {start,end,bounds} of sections){
      let [before,oldLeft,after,newLeft]=bounds, valid=(before>0||!oldLeft)&&(after>0||!newLeft);
      const positions=[];
      for(let index=start;valid&&index<end;index++){
        const marker=lines[index][0];
        if(lines[index]==="\\ No newline at end of file")continue;
        if(marker==="+"&&newLeft>0){positions.push([index,"added","",after++]);newLeft--;continue;}
        if(marker==="-"&&oldLeft>0){positions.push([index,"removed",before++,""]);oldLeft--;continue;}
        if(marker===" "&&oldLeft>0&&newLeft>0){positions.push([index,"context",before++,after++]);oldLeft--;newLeft--;continue;}
        if(!oldLeft&&!newLeft&&lines[index]==="")continue;
        valid=false;
      }
      if(valid&&!oldLeft&&!newLeft)for(const [index,...value] of positions)numbers.set(index,value);
    }
    const fragment=document.createDocumentFragment();
    for(const [index,line] of lines.entries()){
      const [kind,before,after]=numbers.get(index)??["context","",""];
      const row=document.createElement("span"),code=document.createElement("code");
      row.className="diff-line diff-"+kind;
      if(!numbers.has(index))row.classList.add("pc-diff-meta");
      for(const value of [before,after]){
        const number=document.createElement("span");number.className="diff-number";
        number.setAttribute("aria-hidden","true");number.textContent=value;row.append(number);
      }
      if(numbers.has(index)&&line.length<2500&&index<450)globalThis.PaastaReview.highlight(code,line,language);
      else code.textContent=line||" ";
      row.append(code);fragment.append(row);
    }
    container.replaceChildren(fragment);
    container.dataset.numbered=numbers.size?"true":"false";
  },
  diff(container,text){
    container.replaceChildren();container.className='diff-code';container.dir='ltr';
    let before=0,after=0,oldLeft=0,newLeft=0;
    for(const line of text.split('\n')){
      const hunk=/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      const consumes=oldLeft>0||newLeft>0;
      const marker=line[0];
      const kind=consumes&&marker==='+'&&newLeft>0?'added':consumes&&marker==='-'&&oldLeft>0?'removed':'context';
      const row=document.createElement('span');row.className='diff-line diff-'+kind;
      const oldNumber=document.createElement('span'),newNumber=document.createElement('span'),code=document.createElement('span');
      oldNumber.className=newNumber.className='diff-number';oldNumber.setAttribute('aria-hidden','true');newNumber.setAttribute('aria-hidden','true');
      if(hunk){
        before=Number(hunk[1]);oldLeft=Number(hunk[2]??1);
        after=Number(hunk[3]);newLeft=Number(hunk[4]??1);
      }else if(kind==='added'){newNumber.textContent=String(after++);newLeft--;}
      else if(kind==='removed'){oldNumber.textContent=String(before++);oldLeft--;}
      else if(marker===' '&&oldLeft>0&&newLeft>0){
        oldNumber.textContent=String(before++);oldLeft--;newNumber.textContent=String(after++);newLeft--;
      }else if(line&&!line.startsWith('\\ No newline at end of file')){
        oldLeft=newLeft=0;
      }
      if(line&&line.length<2500&&container.childElementCount<450)globalThis.PaastaReview.highlight(code,line);else code.textContent=line||' ';row.append(oldNumber,newNumber,code);container.append(row);
    }
  }
};
