import {readFile,readdir} from 'node:fs/promises';

// Curated official endpoints. Listing a preset never starts or installs it.
export const mcpPresets=[
  {id:'telegram',name:'تلگرام',icon:'telegram',setupKind:'messenger',keywords:'Telegram بات bot',description:'تأیید هویت ربات و بررسی نوع گفتگوی مجاز. بدون دسترسی به حساب شخصی.',setup:'با @BotFather و /newbot ربات بسازید. توکن بات و chat_id یا @نام‌کانال مجاز را وارد کنید؛ در گفتگوی خصوصی ابتدا ربات را Start کنید. هویت و نوع مقصد قابل بررسی است. ارسال یا ویرایش فقط از گردش‌کار و بعد از تأیید جداگانهٔ متن و مقصد انجام می‌شود. حساب شخصی و getUpdates یا وب‌هوک تغییر نمی‌کنند.',source:'https://core.telegram.org/bots/api'},
  {id:'bale',name:'بله',icon:'bale',setupKind:'messenger',keywords:'Bale بازو bot',description:'تأیید هویت بازو و بررسی مقصد مجاز، با Bot API بله.',setup:'با @botfather بازو بسازید و توکن را ثبت کنید. در گفتگوی خصوصی بازو را شروع کنید یا مجوز کانال را بدهید، سپس chat_id یا @نام‌کانال را وارد کنید. ارسال یا ویرایش متن پس از تأیید در گردش‌کار انجام می‌شود. این اتصال به حساب شخصی، خدمات بانکی یا ارسال انبوه دسترسی نمی‌دهد.',source:'https://docs.bale.ai/'},
  {id:'rubika',name:'روبیکا',icon:'rubika',setupKind:'messenger',keywords:'Rubika بات bot',description:'تأیید هویت بات و بررسی مقصد مجاز با Bot API v3.',setup:'با @BotFather بات بسازید. توکن بات و chat_id واقعی دریافت‌شده از ابزار بات را وارد کنید؛ شمارهٔ تلفن یا لینک صفحه جایگزین شناسه نیست. ابزار خواندنی هویت و مقصد را بررسی می‌کند. ارسال و ویرایش متن در گردش‌کار نیاز به تأیید جداگانه دارد.',source:'https://rubika.ir/botapi/methods/'},
  {id:'eitaa',name:'ایتا · ایتایار',icon:'eitaa',setupKind:'messenger',keywords:'Eitaa Eitaayar',description:'قالب نگهداری پیکربندی ایتایار؛ اجرای زنده و آزمون شبکه فعال نیست.',setup:'توکن اختصاصی پنل ایتایار و شناسهٔ کانال یا گروه ثبت‌شده را وارد کنید. مسیر فقط‌خواندنی در مستندات عمومی تأیید نشده است؛ فقط قالب محلی ذخیره می‌شود و به ایتا درخواست نمی‌فرستد.',source:'https://eitaayar.ir/'},
  {id:'github',name:'گیت‌هاب · GitHub',icon:'github',setupKind:'github',keywords:'مخزن pull request issue repository actions',description:'سرور رسمی MCP گیت‌هاب با نقطهٔ اتصال فقط‌خواندنی.',setup:'در تنظیمات حساب GitHub یک Fine-grained PAT محدود به مخازن لازم و با انقضا بسازید. برای کد Contents: Read و برای Issueها Issues: Read را انتخاب کنید. از مسیر فقط‌خواندنی استفاده می‌شود و ورود OAuth فعال نیست.',source:'https://github.com/github/github-mcp-server#remote-github-mcp-server',url:'https://api.githubcopilot.com/mcp/readonly'},
  {id:'microsoft-learn',name:'Microsoft Learn',icon:'microsoft-learn',keywords:'مایکروسافت لرن Azure داکیومنت',description:'جست‌وجو و خواندن مستندات عمومی Microsoft و Azure و نمونه‌کدها.',setup:'توکن لازم نیست. اتصال رسمی را اضافه کنید. دسترسی به حساب Microsoft 365، ایمیل یا وان‌درایو نمی‌دهد.',source:'https://learn.microsoft.com/en-us/training/support/mcp-developer-reference',url:'https://learn.microsoft.com/api/mcp'},
  {id:'figma',name:'Figma',icon:'design',description:'خواندن طرح، اندازه‌ها و اجزای رابط از فایل‌های فیگما.',setup:'به ورود و مجوز حساب Figma نیاز دارد.',url:'https://mcp.figma.com/mcp',source:'https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/'},
  {id:'context7',name:'Context7',icon:'book',description:'مستندات و نمونه‌کد به‌روز کتابخانه‌ها در کنار کد پروژه.',setup:'پس از فعال‌سازی، ورود به Context7 را تکمیل کنید.',url:'https://mcp.context7.com/mcp/oauth',source:'https://context7.com/docs/resources/all-clients'},
  {id:'linear',name:'Linear',icon:'tasks',description:'بررسی و مدیریت مسئله‌ها و کارهای تیم.',setup:'دسترسی تابع فضای کار و مجوز حساب Linear است.',url:'https://mcp.linear.app/mcp',source:'https://linear.app/docs/mcp'},
  {id:'notion',name:'Notion',icon:'book',description:'جست‌وجو و کار با مستندات و صفحه‌های تیم.',setup:'در زمان ورود، فقط صفحه‌های موردنیاز را مجاز کنید.',url:'https://mcp.notion.com/mcp',source:'https://developers.notion.com/guides/mcp/get-started-with-mcp'},
  {id:'figma-desktop',name:'Figma Desktop',icon:'desktop',description:'اتصال به فایل بازشده در برنامهٔ فیگما روی همین کامپیوتر.',setup:'ابتدا MCP را در Dev Mode برنامهٔ Figma فعال کنید.',url:'http://127.0.0.1:3845/mcp',source:'https://developers.figma.com/docs/figma-mcp-server/local-server-installation/'},
];
export const skillPresets=[
  {id:'windows-check',name:'Windows Check',icon:'code',description:'عیب‌یابی ابزارها و خطاهای ساخت در PowerShell',setup:'راهنمای اختیاری پاستاکد برای بررسی هدفمند',version:'1.0.0',license:'MIT',source:'https://github.com/Paasta-Cloud/PaastaCode'},
  {id:'focused-review',name:'Focused Review',icon:'code',description:'بررسی تغییرات Git با خواندن بخش‌های مرتبط',setup:'راهنمای اختیاری پاستاکد برای بررسی هدفمند',version:'1.0.0',license:'MIT',source:'https://github.com/Paasta-Cloud/PaastaCode'},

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
