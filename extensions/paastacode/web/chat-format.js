import {enhanceTranscriptCopy,writeTranscriptText} from "./transcript-copy.js";
import "./review-ui.js";
import {icon} from './components.js';
const add=(parent,tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;parent.append(el);return el;};
function inline(el,text){
  const regex=/(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|\[[^\]\n]+\]\([^\s)]+\))/g;
  for(const token of text.split(regex)){
    if(token.startsWith('`')&&token.endsWith('`')&&token.length>2)add(el,'code',token.slice(1,-1)).dir='ltr';
    else if(token.startsWith('**')&&token.endsWith('**')&&token.length>4)add(el,'strong',token.slice(2,-2));
    else if(token.startsWith('~~')&&token.endsWith('~~')&&token.length>4)add(el,'del',token.slice(2,-2));
    else if(token.startsWith('*')&&token.endsWith('*')&&token.length>2)add(el,'em',token.slice(1,-1));
    else {
      const match=/^\[([^\]]+)\]\(([^\s)]+)\)$/.exec(token);
      if(match&&/^https?:\/\//i.test(match[2])){try{const url=new URL(match[2]);if(!url.username&&!url.password){const a=add(el,'a',match[1]);a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';continue;}}catch{/* Keep invalid links as text. */}}
      el.append(document.createTextNode(token));
    }
  }
}
function codeBlock(parent,language,lines,key,views){
  const box=add(parent,'figure');box.className='chat-code-box';box.dataset.codeKey=key;
  const cap=add(box,'figcaption'),title=add(cap,'bdi',language||'کد');title.dir=language?'ltr':'rtl';
  const actions=add(cap,'div');actions.className='chat-code-actions';
  const codeText=lines.join('\n'),long=lines.length>24;
  const prev=views?.get(key);
  box.dataset.wrap=String(prev?.wrap??false);box.dataset.expanded=String(prev?.expanded??!long);if(prev?.expanded!==undefined)box.dataset.expandTouched='true';
  const control=(name,glyph,action)=>{
    const button=add(actions,'button',name);button.type='button';button.prepend(icon(glyph));button.onclick=action;return button;
  };
  const brief=add(box,'span');brief.className='sr-only';brief.setAttribute('role','status');
  const copyCode=async event=>{
    try{
      if(!await writeTranscriptText(codeText,event))throw Error("Copy unavailable");
      if(!box.isConnected)return false;
      copy.replaceChildren(icon('check'),document.createTextNode('کپی شد'));
      brief.textContent='کد در کلیپ‌بورد کپی شد.';
      clearTimeout(copy.timer);
      copy.timer=setTimeout(()=>{if(copy.isConnected){copy.replaceChildren(icon('copy'),document.createTextNode('کپی'));brief.textContent='';}},1600);
      return true;
    }catch{
      if(!box.isConnected)return false;
      if(long&&box.dataset.expanded!=='true')expand.click();
      const range=document.createRange(),selection=getSelection();
      range.selectNodeContents(code);selection?.removeAllRanges();selection?.addRange(range);
      brief.classList.remove('sr-only');brief.classList.add('chat-code-warning');
      brief.textContent='کد انتخاب شد. برای کپی Ctrl+C یا ⌘C را بزن.';
    }
    return false;
  };
  const copy=control('کپی','copy',copyCode);
  copy.setAttribute('aria-label','کپی کد');
  const wrap=control('شکستن خط','textWrap',()=>{
    box.dataset.wrap=String(box.dataset.wrap!=='true');wrap.setAttribute('aria-pressed',box.dataset.wrap);
    if(box.dataset.wrap==='true')pre.scrollLeft=0;
  });
  wrap.setAttribute('aria-pressed',box.dataset.wrap);
  const expand=control('نمایش کامل','chevron',()=>{
    box.dataset.expandTouched='true';box.dataset.expanded=String(box.dataset.expanded!=='true');paintExpand();
  });
  const paintExpand=()=>{
    expand.setAttribute('aria-expanded',box.dataset.expanded);
    expand.replaceChildren(icon('chevron'),document.createTextNode(box.dataset.expanded==='true'?'جمع کردن':'نمایش کامل'));
  };
  expand.hidden=!long;paintExpand();
  const pre=add(box,'pre');pre.dir='ltr';pre.tabIndex=0;pre.setAttribute('aria-label',language?'کد '+language:'کد نمونه');
  const code=add(pre,'code');
  globalThis.PaastaReview.highlight(code,codeText,language);
  const gutter=document.createElement("span");
  gutter.className="code-gutter";gutter.setAttribute("aria-hidden","true");
  gutter.textContent=lines.map((_,i)=>String(i+1)).join("\n");
  pre.prepend(gutter);
  enhanceTranscriptCopy(copy,copyCode);
  title.textContent=(language||"کد")+"  ·  "+lines.length.toLocaleString("fa-IR-u-nu-latn")+" خط";
  if(prev)requestAnimationFrame(()=>{if(pre.isConnected){pre.scrollLeft=prev.left;pre.scrollTop=prev.top;}});
}
function tableCells(line){
  const text=line.trim().replace(/^\|/,'').replace(/(?<!\\)\|$/,'');
  return text.split(/(?<!\\)\|/).map(x=>x.replace(/\\\|/g,'|').trim());
}
function divider(line,count){
  if(!line?.includes('|'))return false;
  const cells=tableCells(line);
  return cells.length===count&&cells.every(c=>/^:?-{3,}:?$/.test(c));
}

const startsTableFormula=value=>/^[=+@\-]/.test(value.trimStart())&&!/^-[\d.,]+$/.test(value.trim());
function safeTableHtml(table){
  const copy=document.createElement('table');
  copy.style.setProperty('border-collapse','collapse');
  const permitted=new Set(['THEAD','TBODY','TR','TH','TD','STRONG','EM','DEL','CODE','A']);
  function appendSafe(target,node){
    if(node.nodeType===3){target.append(document.createTextNode(node.textContent));return;}
    if(node.nodeType!==1||!permitted.has(node.tagName))return;
    if(node.tagName==='A'){
      try{
        const url=new URL(node.getAttribute('href')||'');
        if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error();
        const link=add(target,'a',node.textContent);link.href=url.href;
      }catch{target.append(document.createTextNode(node.textContent));}
      return;
    }
    const clean=add(target,node.tagName.toLowerCase());
    if(node.tagName==='TH')clean.scope='col';
    if(['TH','TD'].includes(node.tagName)){
      clean.dir='auto';clean.style.cssText='border:1px solid #999;padding:4px 8px;vertical-align:top';
      if(['left','center','right'].includes(node.dataset.align))clean.style.textAlign=node.dataset.align;
      if(node.tagName==='TH')clean.style.fontWeight='bold';
      if(startsTableFormula(node.textContent))clean.append(document.createTextNode(String.fromCharCode(39)));
    }
    for(const child of node.childNodes)appendSafe(clean,child);
  }
  for(const node of table.childNodes)appendSafe(copy,node);
  return copy.outerHTML;
}
function tableControls(parent){
  const box=add(parent,'figure');box.className='chat-table-box';
  const actions=add(box,'figcaption');actions.className='chat-table-actions';
  const copy=add(actions,'button','کپی جدول');copy.type='button';copy.prepend(icon('copy'));
  const status=add(actions,'span');status.setAttribute('role','status');
  const area=add(box,'div');area.className='chat-table-scroll';area.tabIndex=0;
  area.setAttribute('role','region');area.setAttribute('aria-label','جدول پیام');
  const table=add(area,'table');
  copy.onclick=async()=>{
    copy.disabled=true;
    const plain=Array.from(table.rows,row=>Array.from(row.cells,cell=>{
      const text=cell.textContent.replace(/[\t\r\n]+/g,' ');
      return startsTableFormula(text)?String.fromCharCode(39)+text:text;
    }).join('\t')).join('\n');
    try{
      if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw Error();
      const html=safeTableHtml(table);
      await navigator.clipboard.write([new ClipboardItem({
        'text/html':new Blob([html],{type:'text/html'}),
        'text/plain':new Blob([plain],{type:'text/plain'})
      })]);
      status.textContent='جدول با قالب‌بندی کپی شد.';
    }catch{
      try{await navigator.clipboard.writeText(plain);status.textContent='متن جدول کپی شد.';}
      catch{
        const range=document.createRange(),selection=getSelection();
        range.selectNodeContents(table);selection?.removeAllRanges();selection?.addRange(range);
        status.textContent='جدول انتخاب شد؛ Ctrl+C یا ⌘C را بزن.';
      }
    }finally{copy.disabled=false;}
  };
  return table;
}

export function renderChatMarkdown(parent,text,{views,partKey='0'}={}){
  let ordinal=0;
  const lines=String(text).replace(/\r\n?/g,'\n').split('\n');
  parent.classList.add('chat-markdown');
  const listKind=line=>/^\s*\d+[.)] +/.test(line)?'ol':/^\s*[-+*] +/.test(line)?'ul':'';
  const sourceLine=line=>/^\s*(?:(?:export\s+)?(?:async\s+)?(?:function\s+[\w$]+\s*\(|(?:let|const|var)\s+[\w$]+\s*[:=]|def\s+\w+\s*\(|class\s+\w+\s*[{:(])|(?:import|from)\s+[^;]+\s+(?:from|import)\s+|<[/]?(?:div|html|button|script|section|main|body|style)\b|(?:SELECT|INSERT INTO|CREATE TABLE)\s+\S+)/i.test(line);
  const block=line=>sourceLine(line)||/^\s*(?:```|~~~|#{1,6} |>|---+\s*$)/.test(line)||listKind(line);
  for(let i=0;i<lines.length;){
    const line=lines[i++];
    if(!line.trim())continue;
    if(sourceLine(line)){
      const raw=[line];
      while(i<lines.length&&lines[i].trim()&&!/^\s*(?:\x60{3}|~{3})/.test(lines[i])&&
        (sourceLine(lines[i])||/^(?:\s+|[{}[\]);]|\/\/|return\b|[\w$.]+\s*[=(]|<)/.test(lines[i])))raw.push(lines[i++]);
      const lang=/^\s*</.test(line)?"HTML":/^\s*(def|from)\b/.test(line)?"Python":/^\s*(SELECT|INSERT|CREATE)\b/i.test(line)?"SQL":"Code";
      codeBlock(parent,lang,raw,partKey+':'+ordinal++,views);continue;
    }
    const fence=/^\s*(`{3,}|~{3,})\s*([\w.+-]{0,40})/.exec(line);
    if(fence){
      const code=[],end=new RegExp('^\\s*'+fence[1][0]+'{'+fence[1].length+',}\\s*$');
      while(i<lines.length&&!end.test(lines[i]))code.push(lines[i++]);
      if(i<lines.length)i++;
      codeBlock(parent,fence[2],code,partKey+':'+ordinal++,views);continue;
    }
    if(line.includes('|')){
      const cells=tableCells(line);
      if(cells.length>=1&&cells.length<=12&&divider(lines[i],cells.length)){
        const align=tableCells(lines[i++]).map(marker=>marker.endsWith(':')?(marker.startsWith(':')?'center':'right'):marker.startsWith(':')?'left':'');
        const table=tableControls(parent),head=add(add(table,'thead'),'tr'),body=add(table,'tbody');
        function put(tr,kind,value,index){
          const cell=add(tr,kind);cell.dir='auto';
          if(kind==='th')cell.scope='col';
          if(align[index])cell.dataset.align=align[index];
          inline(cell,value);
        }
        cells.forEach((value,index)=>put(head,'th',value,index));
        while(i<lines.length&&lines[i].includes('|')&&!block(lines[i])){
          const row=tableCells(lines[i]);
          if(row.length!==cells.length)break;
          i++;const tr=add(body,'tr');row.forEach((value,index)=>put(tr,'td',value,index));
        }
        continue;
      }
    }
    const h=/^(#{1,6}) +(.*)$/.exec(line);
    if(h){inline(add(parent,'h'+Math.max(2,h[1].length)),h[2]);continue;}
    if(/^\s*---+\s*$/.test(line)){add(parent,'hr');continue;}
    if(/^\s*>/.test(line)){const quote=add(parent,'blockquote');const body=[line.replace(/^\s*> ?/,'')];while(i<lines.length&&/^\s*>/.test(lines[i]))body.push(lines[i++].replace(/^\s*> ?/,''));inline(quote,body.join('\n'));continue;}
    const kind=listKind(line);
    if(kind){const list=add(parent,kind);if(kind==='ol')list.start=Number(line.match(/\d+/)[0]);const li=l=>inline(add(list,'li'),l.replace(/^\s*(?:\d+[.)]|[-+*]) +/,''));li(line);while(i<lines.length&&listKind(lines[i])===kind)li(lines[i++]);continue;}
    const parts=[line];while(i<lines.length&&lines[i].trim()&&!block(lines[i])&&!(lines[i].includes('|')&&divider(lines[i+1],tableCells(lines[i]).length)))parts.push(lines[i++]);inline(add(parent,'p'),parts.join('\n'));
  }
}

