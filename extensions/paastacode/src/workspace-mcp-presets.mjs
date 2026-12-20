
const builtins=Object.freeze({
  paasta:Object.freeze({name:"paasta",label:"Paasta Cloud · مدیریت ابری",type:"local",command:"paasta",args:Object.freeze(["mcp"]),description:"مدیریت زندهٔ پروژه‌ها، دیپلوی، لاگ‌ها، بازیابی و صورتحساب پاستاکلود با ۱۱ ابزار رسمی.",keywords:"paasta cloud deploy logs billing پروژه دپلوی ابری"}),
  "microsoft-learn":Object.freeze({name:"microsoft-learn",label:"Microsoft Learn · مستندات",type:"remote",url:"https://learn.microsoft.com/api/mcp",description:"جست‌وجو و خواندن مستندات رسمی Microsoft و Azure بدون نیاز به توکن.",keywords:"microsoft learn azure docs مستندات"}),
  firecrawl:Object.freeze({name:"firecrawl",label:"Firecrawl · Public search",type:"remote",description:"Public keyless search only after an explicit public query. No scraping, account, or project context.",keywords:"public web documentation search"}),
  filesystem:Object.freeze({name:"filesystem", label:"Filesystem · فضای کار", description:"فهرست و خواندن محدود مسیرهای تأییدشدهٔ همین پروژه؛ بدون اجرا و نوشتن.", keywords:"filesystem files workspace مسیر فایل"}),
  git:Object.freeze({name:"git",label:"Git · وضعیت محلی",description:"اطلاعات خلاصه و فقط‌خواندنی مخزن همین پروژه؛ بدون فرمان، ریموت یا تغییر.",keywords:"git repository metadata مخزن"})
});
const own=(x,k)=>Object.hasOwn(x||{},k);
export const isScopedWorkspaceMcp=name=>typeof name==="string"&&own(builtins,name);
export function scopedWorkspaceMcpEntries(state){
 return Object.values(builtins).filter(x=>!own(state?.servers,x.name)).map(x=>({...x,enabled:!own(state?.defaultMcpOptOut,x.name)||state.defaultMcpOptOut[x.name]!==true}));
}
const candidates=[
 ["docker","Docker","اتصال کنترل‌شده به Docker محلی","نیاز به Docker Desktop فعال و انتخاب سرور دقیق. سوکت Docker به مدل داده نمی‌شود.","https://docs.docker.com/ai/mcp-catalog-and-toolkit/catalog/"],
 ["duckduckgo","DuckDuckGo","جست‌وجوی عمومی وب","نیاز به Docker Desktop فعال و بستهٔ تأییدشدهٔ همین سرور؛ بدون ارسال خودکار پرامپت.","https://hub.docker.com/mcp/server/duckduckgo/overview"],
 ["helm","Helm","ابزار مشاهده و مدیریت چارت‌های Helm","نسخه یا لینک MCP و محیط کلاستر مشخص نیست. چارت به‌صورت خودکار نصب نمی‌شود.","https://docs.helm.sh/docs/intro/introduction/"],
 ["kubernetes","Kubernetes","اتصال به کلاستر Kubernetes","نیاز به کلاستر مشخص و مجوز محدود؛ کانتکست فعلی بدون انتخاب کاربر وصل نمی‌شود.","https://hub.docker.com/mcp/server/kubernetes/overview"],
 ["obsidian","Obsidian","اتصال به یادداشت‌های انتخاب‌شدهٔ Obsidian","نیاز به افزونهٔ Local REST API و انتخاب Vault؛ توکن و یادداشت‌ها خودکار خوانده نمی‌شوند.","https://hub.docker.com/mcp/server/obsidian/config"],
 ["prometheus","Prometheus","خواندن متریک‌ها از پرومتئوس","نیاز به نشانی و سطح دسترسی مشخص؛ مقصدی پیش‌فرض نیست.","https://hub.docker.com/mcp/server/prometheus/config"],
 ["systemd","systemd","وضعیت سرویس‌ها در Linux","سرور بومی ویندوز نیست؛ نیاز به محیط Linux مشخص و اتصال بررسی‌شده.","https://github.com/openSUSE/systemd-mcp"]
];
export const workspaceMcpCandidates=Object.freeze(candidates.map(([id,name,description,setup,source])=>Object.freeze({id,name,description,setup,source,referenceOnly:true,status:"preset-not-configured"})));

export const researchMcpReferences=Object.freeze([
 {id:"docker-mcp-gateway",name:"Docker MCP Gateway",description:"مدیریت و مسیریابی سرورهای MCP؛ به‌خودی‌خود جست‌وجوگر وب نیست.",setup:"نیاز به Docker Desktop فعال و پروفایل صریح. کانتینر یا سوکت سیستم خودکار وصل نمی‌شود.",source:"https://github.com/docker/mcp-gateway"},
 {id:"trendradar",name:"TrendRadar",description:"منبع پایش عمومی اخبار و RSS با سرور MCP جدا.",setup:"نیاز به استقرار و دادهٔ جمع‌آوری‌شده. اعلان‌رسانی پیش‌فرض فعال نمی‌شود.",source:"https://github.com/sansan0/TrendRadar"},
 {id:"scrapegraphai",name:"ScrapeGraphAI",description:"پروژهٔ داده‌خوانی وب و یک سرور MCP جداگانه.",setup:"برای MCP رسمیِ جدا، مقصد و اعتبار کاربر لازم است؛ خود مخزن کتابخانه سرور آماده نیست.",source:"https://github.com/ScrapeGraphAI/scrapegraph-mcp"},
].map(row=>Object.freeze({...row,referenceOnly:true,status:"preset-not-configured"})));
