import assert from "node:assert/strict";
import {chromium} from "playwright";
import {fileURLToPath} from "node:url";
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage();
 await page.setContent('<main id="conversation"><section id="messages"><article class="message assistant"><details open class="tool pc-farsify-tool pc-activity-row" data-kind="note"><summary class="tool-summary">Review</summary><div class="pc-tool-panel"><pre tabindex="0" id="note" class="tool-output" data-prose>Reasoning text</pre></div></details><details open class="tool pc-farsify-tool pc-activity-row" data-terminal><summary class="tool-summary">Terminal</summary><div class="pc-tool-panel"><div class="pc-terminal-frame"><div class="pc-terminal-top"><code class="pc-terminal-token-executable">node</code></div><pre class="tool-output pc-terminal-output"><span class="pc-ansi-3">Success</span></pre></div></div></details></article></section></main>');
 for(const file of ["style.css","farsify-tool-cards.css","liquid-glass.css"])
  await page.addStyleTag({path:fileURLToPath(new URL("../web/"+file,import.meta.url))});
 for(const theme of ["dark","light"]){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  for(const prefGlass of ["plain","liquid"]){
   await page.evaluate(prefGlass=>document.documentElement.dataset.prefGlass=prefGlass,prefGlass);
   await page.locator("#note").hover();
   const a=await page.evaluate(()=>{
    const css=s=>getComputedStyle(document.querySelector(s)),note=css("#note");
    return {edge:note.borderTopColor,frame:css(".pc-terminal-frame").backgroundColor,top:css(".pc-terminal-top").backgroundColor,
     ansi:css(".pc-ansi-3").color,terminalText:css(".pc-terminal-frame").color};
   });
   assert.match(a.edge,/(?:0\.13|\/ 0\.13)/);
   assert.equal(a.frame,theme==="light"?"rgb(250, 250, 250)":"rgb(26, 26, 26)");
   assert.equal(a.top,theme==="light"?"rgb(239, 239, 239)":"rgb(36, 36, 36)");
   assert.notEqual(a.ansi,a.terminalText);
   await page.locator(".tool-summary").first().focus();await page.keyboard.press("Tab");
   assert.equal(await page.locator("#note").evaluate(e=>e.matches(":focus-visible")),true);
   assert.equal(await page.locator("#note").evaluate(e=>getComputedStyle(e).outlineWidth),"2px");
  }
 }
 console.log("Reasoning edge, keyboard focus, neutral terminal surfaces and ANSI accents passed in dark/light and plain/liquid.");
}finally{await browser.close();}
