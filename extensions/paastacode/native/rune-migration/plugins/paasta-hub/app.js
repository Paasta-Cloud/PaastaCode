
const plugin=require("@opencode/plugin");
module.exports=plugin.defineApp(ctx=>{
 const i18n=ctx.GetService("I18n"),contracts=ctx.GetService("Contracts");
 const items=["cloud","studio","teams"];
 let seq=0,live=contracts.Provide("paasta-hub",{seq,page:null});
 for(let i=0;i<items.length;i++){
  const id=items[i];
  ctx.AddMenubarItem({menu:"go",id,label:i18n.T("paasta.hub."+id+".title"),order:80+i,run:()=>{
    live=contracts.Provide("paasta-hub",{seq:++seq,page:id});
    // A replacement contribution is cleared with its VM at shutdown.
  }});
 }
});