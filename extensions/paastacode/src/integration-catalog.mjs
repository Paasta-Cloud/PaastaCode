import {readFile,readdir} from 'node:fs/promises';

// Curated official endpoints. Listing a preset never starts or installs it.
export const mcpPresets=[
  {id:'vibefarsi',name:'VibeFarsi UI',icon:'design',description:'قوانین طراحی RTL، تایپوگرافی فارسی و کامپوننت‌های آمادهٔ وایب‌فارسی.',setup:'بدون نیاز به کلید API — به‌صورت پیش‌فرض آمادهٔ استفاده است.',url:'https://vibefarsi.ir/mcp',source:'https://github.com/TronIsHere/vibefarsiui'},
  {id:'parsi',name:'Parsi MCP',icon:'text',description:'تقویم جلالی، اعتبارسنجی کد ملی/شبا، ابزار متن فارسی و فرانت‌اند RTL.',setup:'اجرای محلی با npx -y parsi-mcp (بدون نیاز به کلید API).',command:['npx','-y','parsi-mcp'],source:'https://www.npmjs.com/package/parsi-mcp'},
  {id:'alphaxiv',name:'alphaXiv Research',icon:'book',description:'جست‌وجو و مرور مقالات علمی (الهام‌گرفته از OpenResearch)؛ مهارت داخلی openresearch به‌صورت پیش‌فرض فعال است.',setup:'نقطه‌پایان عمومی بدون کلید (ممکن است روی برخی شبکه‌ها نیازمند VPN یا حساب alphaXiv باشد).',url:'https://api.alphaxiv.org/mcp/v1/anonymous',source:'https://github.com/alphaXiv/OpenResearch'},
  {id:'bale',name:'بله (Bale)',icon:'tasks',description:'اتصال به پیام‌رسان بله از طریق Bot API.',setup:'نیازمند BALE_BOT_TOKEN از @BotFather داخل بله.',command:['npx','-y','@nabuxai/bale-mcp'],envKey:'BALE_BOT_TOKEN',source:'https://www.npmjs.com/package/@nabuxai/bale-mcp'},
  {id:'eitaa',name:'ایتا (Eitaa)',icon:'tasks',description:'اتصال به پیام‌رسان ایتا از طریق Bot API.',setup:'نیازمند EITAA_BOT_TOKEN از پنل eitaayar.ir.',command:['npx','-y','@nabuxai/eitaa-mcp'],envKey:'EITAA_BOT_TOKEN',source:'https://www.npmjs.com/package/@nabuxai/eitaa-mcp'},
  {id:'rubika',name:'روبیکا (Rubika)',icon:'tasks',description:'اتصال به پیام‌رسان روبیکا از طریق Bot API.',setup:'نیازمند RUBIKA_BOT_TOKEN از @BotFather داخل روبیکا.',command:['npx','-y','@nabuxai/rubika-mcp'],envKey:'RUBIKA_BOT_TOKEN',source:'https://www.npmjs.com/package/@nabuxai/rubika-mcp'},
  {id:'soroushplus',name:'سروش‌پلاس',icon:'tasks',description:'اتصال به پیام‌رسان سروش‌پلاس از طریق Bot API.',setup:'نیازمند SOROUSHPLUS_BOT_TOKEN.',command:['npx','-y','@nabuxai/soroushplus-mcp'],envKey:'SOROUSHPLUS_BOT_TOKEN',source:'https://www.npmjs.com/package/@nabuxai/soroushplus-mcp'},
  {id:'gap',name:'گپ (Gap)',icon:'tasks',description:'اتصال به پیام‌رسان گپ از طریق Bot API.',setup:'نیازمند GAP_BOT_TOKEN.',command:['npx','-y','@nabuxai/gap-mcp'],envKey:'GAP_BOT_TOKEN',source:'https://www.npmjs.com/package/@nabuxai/gap-mcp'},
  {id:'figma',name:'Figma',icon:'design',description:'خواندن طرح، اندازه‌ها و اجزای رابط از فایل‌های فیگما.',setup:'به ورود و مجوز حساب Figma نیاز دارد.',url:'https://mcp.figma.com/mcp',source:'https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/'},
  {id:'context7',name:'Context7',icon:'book',description:'مستندات و نمونه‌کد به‌روز کتابخانه‌ها در کنار کد پروژه.',setup:'پس از فعال‌سازی، ورود به Context7 را تکمیل کنید.',url:'https://mcp.context7.com/mcp/oauth',source:'https://context7.com/docs/resources/all-clients'},
  {id:'linear',name:'Linear',icon:'tasks',description:'بررسی و مدیریت مسئله‌ها و کارهای تیم.',setup:'دسترسی تابع فضای کار و مجوز حساب Linear است.',url:'https://mcp.linear.app/mcp',source:'https://linear.app/docs/mcp'},
  {id:'notion',name:'Notion',icon:'book',description:'جست‌وجو و کار با مستندات و صفحه‌های تیم.',setup:'در زمان ورود، فقط صفحه‌های موردنیاز را مجاز کنید.',url:'https://mcp.notion.com/mcp',source:'https://developers.notion.com/guides/mcp/get-started-with-mcp'},
  {id:'figma-desktop',name:'Figma Desktop',icon:'desktop',description:'اتصال به فایل بازشده در برنامهٔ فیگما روی همین کامپیوتر.',setup:'ابتدا MCP را در Dev Mode برنامهٔ Figma فعال کنید.',url:'http://127.0.0.1:3845/mcp',source:'https://developers.figma.com/docs/figma-mcp-server/local-server-installation/'},
];
export const skillPresets=[
  {id:'ponytail',name:'Ponytail',icon:'code',description:'حل کامل مسئله با تغییر کوچک، خوانا و آزمون متناسب.',setup:'دستورالعمل مهارت؛ افزونه و هوک‌های Ponytail نصب نمی‌شوند.',version:'5.3.2',license:'MIT',source:'https://github.com/DietrichGebert/ponytail'},
  {id:'ui-ux-design',name:'UI/UX Design',icon:'design',description:'طراحی رابط، کامپوننت، دسترس‌پذیری و بررسی نمایش موبایل و RTL.',setup:'مهارت اختصاصی پاستا؛ از طراحی موجود پروژه پیروی می‌کند.',version:'1.0.0',license:'MIT',source:'https://github.com/Paasta-Cloud/PaastaCode'},
  {id:'persian-writing',name:'Persian Writing',icon:'text',description:'نگارش طبیعی فارسی، نیم‌فاصله و چیدمان درست متن راست‌به‌چپ.',setup:'راهنمای نگارش و رابط فارسی؛ مرجع مرتبط هنگام نیاز خوانده می‌شود.',version:'1.3.6',license:'MIT',source:'https://github.com/ali2000hos/persian-writing'},
];

export async function presetSkill(id){
  if(!skillPresets.some(item=>item.id===id))throw new Error('مهارت آماده پیدا نشد.');
  const root=new URL('./bundled-skills/'+id+'/',import.meta.url),files=[];
  async function walk(path=''){
    for(const entry of await readdir(new URL(path,root),{withFileTypes:true})){
      const name=path+entry.name;
      if(entry.isDirectory())await walk(name+'/');
      else if(name!=='SKILL.md')files.push({path:name,data:(await readFile(new URL(name,root))).toString('base64')});
    }
  }
  await walk();return {markdown:await readFile(new URL('SKILL.md',root),'utf8'),files};
}
