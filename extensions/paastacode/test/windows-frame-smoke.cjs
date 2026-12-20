const assert=require("node:assert/strict");
const {mkdtempSync,mkdirSync,writeFileSync}=require("node:fs");
const {tmpdir}=require("node:os");
const {join}=require("node:path");
const {app,shell,BrowserWindow}=require("electron");
const captionCalls=[],originalCaption=BrowserWindow.prototype.setTitleBarOverlay;
BrowserWindow.prototype.setTitleBarOverlay=function(options){captionCalls.push({...options});return originalCaption.call(this,options);};
const opened=[];shell.openExternal=async address=>{opened.push(address);};

const home=mkdtempSync(join(tmpdir(),"paasta-frame-"));
const workspace=join(home,"workspace"), userData=join(home,"electron");
mkdirSync(workspace);mkdirSync(userData);
app.setPath("userData",userData);
process.env.PAASTACODE_HOME=join(home,"state");
process.argv.push("--workspace="+workspace);
const abort=setTimeout(()=>{console.error("Windows frame smoke timed out");app.exit(1);},30000);
app.once("browser-window-created",(_event,win)=>{
  const inspect=()=>win.webContents.executeJavaScript("(" + (() => {
    const rect=navigator.windowControlsOverlay?.getTitlebarAreaRect(),bar=document.getElementById("desktop-bar")?.getBoundingClientRect();
    const workspace=document.querySelector(".workspace")?.getBoundingClientRect();
    const controls=[...document.querySelectorAll("#desktop-bar>img,#desktop-bar>strong,#desktop-bar button,#desktop-native-menu>summary")].filter(el=>el.getClientRects().length).map(el=>el.getBoundingClientRect().toJSON());
    return {visible:navigator.windowControlsOverlay?.visible,width:innerWidth,rect:rect?.toJSON(),top:workspace?.top,bar:bar?.toJSON(),controls};
  }).toString()+")()");
  const settle=async accept=>{
    for(let i=0;i<80;i++){const result=await inspect().catch(()=>null);if(result&&accept(result))return result;await new Promise(r=>setTimeout(r,80));}
    throw Error("Viewport did not settle: "+JSON.stringify(await inspect()));
  };
  win.once("ready-to-show",async()=>{
    try{
      await settle(result=>result.visible&&result.rect?.width>0&&result.bar);
      const drive=expression=>win.webContents.executeJavaScript(expression);
      async function expectCaption(theme,color,rgb){
        await drive(`if(document.documentElement.dataset.theme!==${JSON.stringify(theme)})document.getElementById("theme-toggle").click()`);
        for(let i=0;i<60&&captionCalls.at(-1)?.color!==color;i++)await new Promise(r=>setTimeout(r,30));
        assert.equal(captionCalls.at(-1)?.color,color);
        assert.equal(await drive(`getComputedStyle(document.getElementById("desktop-bar")).backgroundColor`),rgb);
      }
      await expectCaption("light","#fafafa","rgb(250, 250, 250)");
      if(process.env.PAASTACODE_UNIFIED_VISUAL){await new Promise(r=>setTimeout(r,200));const image=await win.webContents.capturePage();writeFileSync(join(process.cwd(),".artifacts","windows-caption-light.png"),image.toPNG());}
      await expectCaption("dark","#18191c","rgb(24, 25, 28)");
      for(let i=0;i<80&&await drive("document.getElementById('workspace-editor').hidden");i++)await new Promise(r=>setTimeout(r,80));
      if(await drive("document.body.dataset.firstLaunch==='active'")){
        assert(await drive("getComputedStyle(document.querySelector('.workspace')).display==='none'"));
        assert(await drive("Array.from(document.querySelectorAll('#desktop-bar button')).every(b=>!b.getClientRects().length)") );
        await drive("document.getElementById('first-launch-skip').click()");
        for(let i=0;i<60&&await drive("Boolean(document.body.dataset.firstLaunch)");i++)await new Promise(r=>setTimeout(r,40));
        assert(await drive("!document.body.dataset.firstLaunch"));
        assert.equal(await drive("window.paastacodeDesktop.setupComplete()"),true);
      }
      assert(await drive("!document.getElementById('onboarding').hidden && !document.getElementById('workspace-editor').hidden"));
      assert(await drive("document.getElementById('workspace-editor').click(); document.body.classList.contains('split')"));
      assert(await drive("document.querySelector('#desktop-bar #desk-files')===null && document.querySelector('#desktop-bar #desk-terminal')===null && !document.getElementById('desktop-workspace-tabs').hidden"));
      const native=win.contentView.children.find(v=>v.webContents?.getURL()?.endsWith('/desk.html'));
      assert(native,"the real workspace view is mounted");
      await win.webContents.executeJavaScript("document.getElementById('desk-terminal').click()");
      for(let i=0;i<60&&!await native.webContents.executeJavaScript("Boolean(document.querySelector('.xterm'))");i++)await new Promise(r=>setTimeout(r,60));
      assert(await native.webContents.executeJavaScript("Boolean(document.querySelector('.xterm'))"),"native terminal initialized; no commands entered");
      assert(await drive("document.getElementById('desk-terminal').getAttribute('aria-pressed')==='true' && document.querySelector('.workspace > main').getBoundingClientRect().width>0 && !document.getElementById('onboarding').hidden"));
      assert(native.getBounds().width>0);
      await drive("document.getElementById('desk-files').click()");
      assert(await drive("document.getElementById('desk-files').getAttribute('aria-pressed')==='true'"));
      await drive("document.querySelector('.desktop-workspace-close').click()");
      assert(await drive("document.getElementById('desktop-workspace-tabs').hidden && !document.body.classList.contains('split')"));

      await drive("document.getElementById('media-studio-open').click()");
      for(let i=0;i<80&&!await drive("document.getElementById('media-studio-page')?.open");i++)await new Promise(r=>setTimeout(r,80));
      assert(await drive("document.getElementById('media-studio-page')?.open"));
      await drive("document.getElementById('media-studio-back').click()");
      await drive("document.querySelector('.rail-cloud-group summary').click();");
      assert(await drive("Boolean(document.getElementById('hosted-open').getClientRects().length)"));
      await drive("document.getElementById('hosted-open').click()");
      assert(await drive("document.querySelector('main > #desktop-cloud-page.sidebar-page[open]:not(:modal)')!==null"));
      for(let i=0;i<60&&!await drive("document.querySelector('#desktop-cloud-page [data-login]:not([hidden])')!==null");i++)await new Promise(r=>setTimeout(r,60));
      assert(await drive("document.querySelector('#desktop-cloud-page [data-login]:not([hidden])')!==null"));
      await drive("document.querySelector('#desktop-cloud-page [data-close]').click()");
      assert(await drive("!document.getElementById('desktop-cloud-page')"));
      await drive("document.querySelector('.rail-cloud-group').open=false");

      assert(await drive("!document.getElementById('login').hidden && !document.getElementById('onboarding').hidden && !document.getElementById('local-preview') && !document.getElementById('studio')"));
      const owner="12345678-1234-4234-8234-123456789abc:12345678-1234-4234-8234-123456789abc";
      const official="https://console.paasta.cloud/paastacode";
      const target=official+"?owner="+encodeURIComponent(owner);
      assert.equal(await drive(`window.paastacodeDesktop.billing(${JSON.stringify(official+"?token=fake")})`),false);
      assert.deepEqual(opened,[]);
      const windows=BrowserWindow.getAllWindows().length;
      await drive(`(()=>{const link=document.getElementById("subscription-buy");link.href=${JSON.stringify(target)};link.click();})()`);
      for(let i=0;i<50&&!opened.length;i++)await new Promise(r=>setTimeout(r,40));
      assert.deepEqual(opened,[target]);
      assert.equal(BrowserWindow.getAllWindows().length,windows);
      assert(await drive("!document.querySelector('#desktop-bar :is(#project-switch,#desk-chat,#media-tab,#desk-search,#publish)')"));
      assert(await drive("document.querySelector('#rail #project-switch')!==null"));
      await drive("document.getElementById('project-switch').click()");
      for(let i=0;i<60&&!await drive("Boolean(document.querySelector('dialog.projects[open]'))");i++)await new Promise(r=>setTimeout(r,40));
      assert(await drive("Boolean(document.querySelector('dialog.projects[open]'))"));
      await drive("document.querySelector('dialog.projects[open]').close()");
      await drive("document.activeElement?.blur()");
      const tested=[];
      for(const target of [1440,820,460,360]){
        win.setSize(target,700);
        await new Promise(resolve=>setTimeout(resolve,300));
        const [width]=win.getContentSize();
        tested.push(width);
        const result=await settle(result=>Math.abs(result.width-width)<=2&&result.rect.right<=result.width&&result.rect.width>0);
        const checked=await settle(item=>Math.abs(item.width-width)<=2&&item.controls.every(el=>el.right<=item.rect.right+1&&el.left>=item.rect.left-1));
        assert(checked.top>=checked.rect.bottom-1,JSON.stringify(result));
        if(process.env.PAASTACODE_UNIFIED_VISUAL){const image=await win.webContents.capturePage();writeFileSync(join(process.cwd(),".artifacts","unified-windows-"+checked.width+".png"),image.toPNG());}
      }
      await win.webContents.executeJavaScript("document.getElementById('desk-rail').click()");
      assert(await win.webContents.executeJavaScript("document.querySelector('.rail .brand').getBoundingClientRect().top>=navigator.windowControlsOverlay.getTitlebarAreaRect().bottom"));
      await win.webContents.executeJavaScript("document.getElementById('rail-close').click(); document.getElementById('desktop-bar').remove(); document.body.classList.remove('desktop');");
      const boot=await inspect();
      assert(boot.visible&&boot.top>=boot.rect.bottom-1,JSON.stringify(boot));
      console.log("Windows Electron WCO verified at "+tested.join("/")+"; fallback boot layout reserves caption.");
      clearTimeout(abort);app.exit(0);
    }catch(error){clearTimeout(abort);console.error(error);app.exit(1);}
  });
});
require("../desktop/main.cjs");

