import assert from "node:assert/strict";
import {chromium} from "playwright";
import {mkdtemp, mkdir, rm, realpath} from "node:fs/promises";
import {join, dirname} from "node:path";
import {tmpdir} from "node:os";

const temp=await realpath(tmpdir()),root=await mkdtemp(join(temp,"paasta-pdf-compose-"));
const workspace=join(root,"workspace");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"account");
const {startServer}=await import("../src/server.mjs");
let app,browser;
try{
 app=await startServer({workspace,account:{credentials:null},runtime:{restricted:true,workspaceReadEnabled:true,engineVersion:"2.6.4",async stop(){}},auraCanary:false});
 const policy=await fetch(app.url+"/pdfjs/pdf.worker.min.js");assert.ok(policy.ok);assert.match(policy.headers.get("content-security-policy"),/connect-src 'none'/);
 const privateFile=await fetch(app.url+"/pdfjs/PROVENANCE.md");assert.equal(privateFile.status,404);
 browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
 const page=await browser.newPage();const calls=[],workers=[];
 page.on("request",r=>calls.push([r.method(),new URL(r.url()).origin,new URL(r.url()).pathname]));
 page.on("worker",worker=>workers.push(new URL(worker.url()).pathname));
 await page.goto(app.launchUrl);await page.locator("#first-launch-skip").click();
 const stream="BT /F1 14 Tf 48 700 Td (Standalone PDF document) Tj ET";
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Count 1 /Kids [3 0 R] >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream"];
 let pdf="%PDF-1.4\n";const offsets=[];
 for(const [i,obj] of objects.entries()){offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";}
 const xref=pdf.length;pdf+="xref\n0 6\n0000000000 65535 f \n";
 for(const o of offsets)pdf+=String(o).padStart(10,"0")+" 00000 n \n";
 pdf+="trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 await page.locator("#attachment-files").setInputFiles({name:"synthetic.pdf",mimeType:"application/pdf",buffer:Buffer.from(pdf)});
 // The offline fixture has an unsigned account, so the real composer is kept hidden.
 await page.locator(".pc-attachment-name[title='synthetic.pdf']").waitFor({state:"attached",timeout:20000});
 assert.match(await page.locator(".pc-attachment-kind").textContent(),/PDF.*1\/1/);
 assert.ok(workers.includes("/pdfjs/pdf.worker.min.js"));
 assert.equal(calls.some(([m,o,p])=>o!==app.url||m==="POST"&&p==="/api/prompt"),false);
 console.log("App composer PDF fixture: local worker, text-only output badge, no model dispatch.");
}finally{await browser?.close();await app?.close();if(await realpath(root)===root&&dirname(root)===temp)await rm(root,{recursive:true,force:true});}
