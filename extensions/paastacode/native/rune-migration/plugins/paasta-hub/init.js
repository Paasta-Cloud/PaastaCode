
const plugin=require("@opencode/plugin");
const ui=require("@opencode/ui");
const entries=[
 {id:"cloud",icon:"globe"},
 {id:"studio",icon:"paasta-studio"},
 {id:"teams",icon:"paasta-teams"}
];
module.exports=plugin.defineWindow(ctx=>{
 const dialog=ctx.GetService("Dialog"),i18n=ctx.GetService("I18n"),changed=ctx.CreateSignal();
 const t=k=>i18n.T("paasta.hub."+k);
 let page="menu";
 function show(id){page=entries.some(x=>x.id===id)?id:"menu";changed.Fire();}
 function open(id){show(id);dialog.Open("hub");}
 function text(k,more={}){return ui.text(t(k),{dir:i18n.Direction(),wrap:true,w:"full",...more});}
 i18n.Changed.Connect(()=>changed.Fire());
 const feed=ctx.GetService("Contracts").Use("paasta-hub");
 let menuSequence=feed.State()==="active"?feed.Get()?.seq??0:0,focused=true;
 ctx.FocusChanged.Connect(value=>{focused=value;});
 feed.Changed.Connect(()=>{
  if(feed.State()!=="active")return;
  const event=feed.Get();if(!event||event.seq===menuSequence)return;
  menuSequence=event.seq;
  if(focused&&entries.some(x=>x.id===event.page))open(event.page);
 });
 for(const entry of entries) ctx.AddCommand({id:entry.id,title:t(entry.id+".title"),description:t(entry.id+".desc"),slash:{name:"paasta-"+entry.id},run:()=>open(entry.id)});
 ctx.AddCommand({id:"hub",title:t("title"),description:t("intro"),slash:{name:"paasta"},run:()=>open("menu")});
 ctx.AddDialog({id:"hub",title:t("title"),size:"normal",layer:"standard",render:()=>ui.col({key:"paasta-hub",w:"full",gap:12,pad:8},[
  ui.dialogHeader({title:t("title"),closeLabel:t("close")}),
  text("intro",{size:13,color:"text-muted"}),
  ...(page==="menu"
   ? entries.map(e=>ui.frame({key:"paasta-hub-row-"+e.id,w:"full",pad:12,gap:9,radius:10,border:"border-base",fill:"bg-base"},[
      ui.row({w:"full",gap:10},[ui.icon(e.icon,{size:17,color:"icon-base"}),ui.button({key:"paasta-hub-open-"+e.id,text:t(e.id+".title"),variant:"ghost",onPress:()=>show(e.id)})]),
      text(e.id+".desc",{size:13,color:"text-muted"})
   ]))
   : [ui.frame({key:"paasta-hub-view-"+page,w:"full",pad:16,gap:10,radius:10,border:"border-base",fill:"bg-base"},[
     text(page+".title",{role:"heading",weight:"medium",size:21,color:"text-strong"}),text(page+".desc",{size:14}),
     text(page+".state",{key:"paasta-hub-status-"+page,role:"status",size:13,color:"text-muted"}),
     ui.button({key:"paasta-hub-back",text:t("back"),variant:"ghost",onPress:()=>show("menu")})
   ])])
 ])});
});
