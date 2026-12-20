# نقشهٔ پوشش سرویس‌های PaastaCloud در PaastaCode

تاریخ ممیزی: 2026-12-19 (تهران)

## وضعیت پیاده‌سازی پس از ممیزی

- صفحهٔ «پاستاکلود» در نسخهٔ دسکتاپ: فهرست فقط‌خواندنی پروژه، دیتابیس، دیسک، بکاپ، CDN و دامنه؛ سوابق انتشار هر پروژه. سرویس‌های بدون رابط اجرایی با عنوان راهنما از اتصال واقعی جدا هستند.
- ابزارهای ایجنت: نمای خدمات، تاریخچهٔ انتشار و استعلام رسمی دامنه. استعلام نه سفارش است نه مجوز پرداخت.
- پیشنهاد انتشار، انتشار مجدد یا راه‌اندازی دوباره در صف بررسی انسانی می‌ماند. کارت گفتگو همان درخواست را باز می‌کند؛ پلن، ناحیه، مقصد، نرخ و فایل‌ها قبل از اقدام قابل بررسی‌اند. مبلغ نهایی به نوع عملیات و مصرف بستگی دارد. برچسب فقط‌خواندنی سرور مجوز تغییر نمی‌دهد.
- ساخت دیتابیس/دیسک، ثبت دامنه، تغییر DNS/CDN، مدیریت خدمات وردپرس و اتصال قابلیت‌های AI هنوز عملیات نوشتنی بومی نیستند. برای هرکدام قرارداد قیمت و حد مجوز باید جداگانه اضافه و بدون مصرف واقعی آزموده شود.

## جمع‌بندی

هر 128 صفحهٔ عمومیِ پیوندشده در [فهرست مستندات](https://paasta.cloud/docs) باز شد و عنوان معتبر داشت. تعداد صفحهٔ راهنما با تعداد محصول فرق دارد؛ راهنماهای فریم‌ورک‌ها و قالب‌های آماده قابلیت‌های روی یک سکوی انتشارند. دو قرارداد ماشین‌خوان رسمی هم بررسی شدند: [مدیریت زیرساخت](https://paasta.cloud/docs/api/openapi.json)، 76 مسیر و 128 عملیات؛ [هوش مصنوعی](https://paasta.cloud/docs/ai-api/openapi.json)، 45 مسیر و 58 عملیات. این شمارش اسنپ‌شات است و همهٔ عملیات مستندشده الزاماً در دسترس هر حساب یا مناسب آوردن مستقیم به دسکتاپ نیستند. هیچ حساب واقعی یا عملیات پولی/تخریبی برای این ممیزی استفاده نشد.

وضعیت‌ها: **بومی** یعنی مسیر قابل‌استفاده در اپ وجود دارد؛ **جزئی** یعنی بخشی بومی یا فقط در دسترس از مسیر ابزار/CLI است؛ **فاقد رابط بومی** یعنی در پوشهٔ بررسی‌شده گردش کار اختصاصی دیده نشد؛ **کنسول** یعنی تا یافتن قرارداد عمومی قابل‌اتکا، مسیر ساده و صادقانه لینک رسمی است.

| خانواده | امروز در پاستاکد | پیشنهاد برای ساده‌ترین پشتیبانی | منبع رسمی |
|---|---|---|---|
| پروژه و انتشار | جزئی: ZIP سورس پروژهٔ محلی، پیش‌نمایش، تأیید هزینه/مقصد، وضعیت و لاگ همین انتشار؛ نه داشبورد کامل | همهٔ سرویس‌های پروژه در یک صفحه؛ آخرین انتشار، سابقه، لاگ ساخت/اجرا و آدرس؛ سپس مسیرهای Git، Docker/Compose، قالب و استاتیک در یک فرم | [دیپلوی](https://paasta.cloud/docs/deploy)، [منابع](https://paasta.cloud/docs/sources)، [نسخه‌ها](https://paasta.cloud/docs/releases) |
| Git و نسخه‌های آزمایشی | جزئی: اتصال Git محلی با Git استقرار یکی نیست؛ انتشار مجدد تأییدشدهٔ محدود وجود دارد | اتصال مخزن، شاخه و پوشه؛ Preview مستقل؛ Promote و Rollback فقط با تأیید جدا | [Git](https://paasta.cloud/docs/git-deployments)، [محیط‌ها](https://paasta.cloud/docs/environments) |
| اجرا و پایش | جزئی: لاگ و وضعیت ساخت محدود؛ نه لاگ اجرای پایدار، Uptime، هشدار و منابع در یک نمای پروژه | تب «لاگ و سلامت» فقط‌خواندنی، بعد Worker/Cron/Job و مقیاس با تأیید | [پایش](https://paasta.cloud/docs/observe)، [فرایندها](https://paasta.cloud/docs/processes)، [دسترس‌پذیری](https://paasta.cloud/docs/availability) |
| دیتابیس‌ها | فاقد رابط بومی؛ CLI جداگانه فهرست و عملیات دارد | PostgreSQL/MySQL/MongoDB/Redis/SQL Server: نوع، وضعیت، ناحیه و آخرین بکاپ؛ نمایش رمز فقط با تعامل صریح، هرگز در چت | [دیتابیس](https://paasta.cloud/docs/databases)، [SQL Server](https://paasta.cloud/docs/managed-sql-server) |
| دیسک، بکاپ و ذخیره‌سازی اشیا | فاقد رابط بومی؛ فایل‌منیجر محلی دیسک ابری نیست | فهرست دیسک و بکاپ، مسیر Mount و تازگی؛ بازیابی جداگانه و قابل پیش‌نمایش؛ Object Storage در کنسول تا تأیید قرارداد | [دیسک](https://paasta.cloud/docs/storage)، [بکاپ](https://paasta.cloud/docs/backups) |
| دامنه، DNS و CDN | جزئی: لینک خروجی انتشار؛ نه مدیریت DNS/TLS/CDN | نمایش اتصال، SSL و رکوردهای لازم؛ پیش‌نمایش تغییر DNS و کش. ثبت و تمدید با قیمت زنده و تأیید؛ نمایندگی مسیر جدا | [دامنه](https://paasta.cloud/docs/domain-registration)، [CDN](https://paasta.cloud/docs/cdn)، [نمایندگی](https://paasta.cloud/docs/domain-reseller) |
| وردپرس و ووکامرس هدلس | فاقد رابط بومی؛ «استقرار قالب WordPress» با مدیریت هاست اکو/توربو فرق دارد | ورود مستقیم به بخش سایت در کنسول، سپس اتصال‌های مستند با مجوز کافی؛ مدیریت بکاپ، تست بازیابی، staging، PHP، کش و افزودن فروشگاه جداگانه | [مدیریت وردپرس](https://paasta.cloud/docs/managed-wordpress-workspace)، [هدلس](https://paasta.cloud/docs/headless-connector) |
| ایمیل | فاقد رابط بومی | راه‌اندازی DNS و وضعیت تحویل در کنسول؛ راهنمای ساخت SMTP از پروژه، بدون گذاشتن رمز در گفتگو | [ایمیل، SMTP و API](https://paasta.cloud/docs/email) |
| حساب، تیم، اعلان، پشتیبانی و پرداخت | جزئی: ورود دستگاه، اشتراک کدنویسی و سهمیه؛ تیم ایجنت با تیم زیرساخت یکی نیست | حساب واحد؛ تفکیک هزینهٔ پروژه از کردیت کدنویسی؛ وضعیت نقش، اعلان‌ها و تیکت؛ خرید، دعوت و ارسال تیکت با کنترل صریح | [تیم](https://paasta.cloud/docs/team)، [مالی](https://paasta.cloud/docs/billing)، [اعلان](https://paasta.cloud/docs/notifications)، [پشتیبانی](https://paasta.cloud/docs/support) |
| مدل‌ها، اشتراک و مکالمه | بومی/جزئی: چت سازگار با Chat Completions، مسیر Responses برای برخی مدل‌ها، کاتالوگ اجرایی، اشتراک/کیف پول، رسید و گزارش؛ نه کل API عمومی | نمایش سلامت و قابلیت هر مدل؛ تخمین رسمی قبل از پیشنهاد اجرای گران؛ Messages و سوابق ذخیره‌شده فقط برای استفادهٔ واقعی و مسیر سازگار | [شروع AI](https://paasta.cloud/docs/ai-api/quickstart)، [گفت‌وگو](https://paasta.cloud/docs/ai-api/chat)، [اشتراک](https://paasta.cloud/docs/coding-subscription) |
| استودیو تصویر و ویدیو | جزئی: تولید تصویر و ساخت/پیگیری/دانلود ویدیو؛ نه ویرایش/حذف پس‌زمینه، Batch تصویر، رفرنس ویدیو و برآورد رسمی تمام مسیرها | سه بخش تصویر، ویدیو، صدا؛ پارامتر فقط مطابق مدل؛ برآورد هزینه، تأیید سقف، پیشرفت و رسید | [تصویر](https://paasta.cloud/docs/ai-api/images)، [ویدیو](https://paasta.cloud/docs/ai-api/videos) |
| صدا و موسیقی | فاقد اتصال بومی به Paasta audio؛ ضبط محلی جایگزین API نیست | کارت تبدیل صوت به متن، متن به صوت و تولید موسیقی در استودیو | [صدا](https://paasta.cloud/docs/ai-api/audio)، [OpenAPI](https://paasta.cloud/docs/ai-api/openapi.json) |
| ابزارهای AI توسعه‌دهنده | فاقد اتصال بومی برای OCR، جست‌وجوی منبع‌دار پاستا، Embedding، RAG مدیریت‌شده، Rerank، استخراج، Batch، وب‌هوک، Moderation و Guardrails؛ دانش محلی و ابزار جست‌وجوی عمومی جایگزین نیستند | چند ابزار پرمصرف در چت/استودیو با پیش‌نمایش هزینه و مقصد داده؛ Playground جدا برای تست Endpointهای تخصصی | [همهٔ AI API](https://paasta.cloud/docs/ai-api)، [ابزار توسعه](https://paasta.cloud/docs/ai-api/developers) |

## ترتیب اجرا

1. **یک ورودی «پاستاکلود» در منو**، نه یک منو برای هر سرویس. نمای «پروژهٔ من» با انتشار، وضعیت، لاگ ساخت/اجرا، دامنه و منابع. فهرست پروژه/دیتابیس/دیسک/بکاپ نخست فقط‌خواندنی و متصل به حساب/فضای کاری فعال؛ خطای مجوز، عدم وجود و در دسترس نبودن جدا باشند.
2. **انتشار یکپارچه**: تشخیص نوع سورس، انتخاب مقصد و تنظیمات، پیش‌نمایش قیمت و تغییرات، سپس تأیید. فریم‌ورک‌ها، n8n و بقیهٔ خدمات قالب‌دار همان فرم را استفاده کنند، نه صفحهٔ جدید برای هر قالب.
3. **داده، دامنه و عملیات**: اتصال مرحله‌ای دیتابیس/Mount، DNS و SSL، سپس Preview/Cron/هشدار/بکاپ. سمت اپ بررسی حساب و مقصد دوباره انجام شود؛ برای عملیات حساس روی کنترل سمت سرور و کمترین سطح دسترسی هم تکیه شود.
4. **تکمیل استودیو و ابزارهای AI**: اول صدا، OCR و جست‌وجوی منبع‌دار؛ سپس ویرایش رسانه، RAG، Batch و Playground. مدل، پرداخت اشتراکی/کیف پول و قابلیت‌ها جدا نمایش داده شوند؛ جابه‌جایی خودکار به کیف پول ممنوع، داده و ضمیمه با رضایت روشن ارسال شوند.
5. **قابلیت‌های کنسول‌محور**: اول راه کوتاه و واضح به همان صفحهٔ رسمی؛ تا قرارداد عمومی و آزمون زنده وجود ندارد برچسب «بومی» یا «متصل» نزن. برای انتشار، پرداخت، دعوت، ارسال، بازیابی، حذف و مدیریت دسترسی هرگز به برچسب readOnlyHint ارائه‌دهنده به‌تنهایی اعتماد نشود.

## ملاک آماده‌بودن هر اتصال

یک مسیر موفق و آزمون عدم دسترسی/حساب عوض‌شده/timeout، حالت قابل‌فهم خطا در فارسی و انگلیسی، بدون نگه‌داری کلید یا دیتای حساس در گزارش، کنترل حرکت و صفحهٔ باریک، و بدون تکرار خودکار عملیات پولی یا نامطمئن. بررسی قرارداد عمومی اثبات نمی‌کند کارایی حساب زنده یا هزینهٔ واقعی آزموده شده است.

## پیوندهای بررسی‌شده


<details>
<summary>راهنماهای AI (17)</summary>

- [ai-api](https://paasta.cloud/docs/ai-api)
- [ai-api/audio](https://paasta.cloud/docs/ai-api/audio)
- [ai-api/batch](https://paasta.cloud/docs/ai-api/batch)
- [ai-api/billing](https://paasta.cloud/docs/ai-api/billing)
- [ai-api/chat](https://paasta.cloud/docs/ai-api/chat)
- [ai-api/compatibility](https://paasta.cloud/docs/ai-api/compatibility)
- [ai-api/developers](https://paasta.cloud/docs/ai-api/developers)
- [ai-api/embeddings](https://paasta.cloud/docs/ai-api/embeddings)
- [ai-api/errors](https://paasta.cloud/docs/ai-api/errors)
- [ai-api/images](https://paasta.cloud/docs/ai-api/images)
- [ai-api/moderation](https://paasta.cloud/docs/ai-api/moderation)
- [ai-api/ocr](https://paasta.cloud/docs/ai-api/ocr)
- [ai-api/quickstart](https://paasta.cloud/docs/ai-api/quickstart)
- [ai-api/rag-chatbot](https://paasta.cloud/docs/ai-api/rag-chatbot)
- [ai-api/rerank](https://paasta.cloud/docs/ai-api/rerank)
- [ai-api/search](https://paasta.cloud/docs/ai-api/search)
- [ai-api/videos](https://paasta.cloud/docs/ai-api/videos)

</details>

<details>
<summary>الگوهای استقرار (56)</summary>

- [deploy-9router](https://paasta.cloud/docs/deploy-9router)
- [deploy-ai-agent](https://paasta.cloud/docs/deploy-ai-agent)
- [deploy-bun](https://paasta.cloud/docs/deploy-bun)
- [deploy-changedetection](https://paasta.cloud/docs/deploy-changedetection)
- [deploy-confluence](https://paasta.cloud/docs/deploy-confluence)
- [deploy-deno](https://paasta.cloud/docs/deploy-deno)
- [deploy-directus](https://paasta.cloud/docs/deploy-directus)
- [deploy-django](https://paasta.cloud/docs/deploy-django)
- [deploy-docker](https://paasta.cloud/docs/deploy-docker)
- [deploy-docker-compose](https://paasta.cloud/docs/deploy-docker-compose)
- [deploy-dotnet](https://paasta.cloud/docs/deploy-dotnet)
- [deploy-emdash](https://paasta.cloud/docs/deploy-emdash)
- [deploy-fastapi](https://paasta.cloud/docs/deploy-fastapi)
- [deploy-flask](https://paasta.cloud/docs/deploy-flask)
- [deploy-frontend](https://paasta.cloud/docs/deploy-frontend)
- [deploy-ghost](https://paasta.cloud/docs/deploy-ghost)
- [deploy-gitea](https://paasta.cloud/docs/deploy-gitea)
- [deploy-gitlab](https://paasta.cloud/docs/deploy-gitlab)
- [deploy-go](https://paasta.cloud/docs/deploy-go)
- [deploy-gradio](https://paasta.cloud/docs/deploy-gradio)
- [deploy-gradle](https://paasta.cloud/docs/deploy-gradle)
- [deploy-grafana](https://paasta.cloud/docs/deploy-grafana)
- [deploy-hermes](https://paasta.cloud/docs/deploy-hermes)
- [deploy-java](https://paasta.cloud/docs/deploy-java)
- [deploy-jira](https://paasta.cloud/docs/deploy-jira)
- [deploy-jitsi](https://paasta.cloud/docs/deploy-jitsi)
- [deploy-laravel](https://paasta.cloud/docs/deploy-laravel)
- [deploy-matomo](https://paasta.cloud/docs/deploy-matomo)
- [deploy-mattermost](https://paasta.cloud/docs/deploy-mattermost)
- [deploy-metabase](https://paasta.cloud/docs/deploy-metabase)
- [deploy-n8n](https://paasta.cloud/docs/deploy-n8n)
- [deploy-nestjs](https://paasta.cloud/docs/deploy-nestjs)
- [deploy-nextcloud](https://paasta.cloud/docs/deploy-nextcloud)
- [deploy-nextjs](https://paasta.cloud/docs/deploy-nextjs)
- [deploy-nodejs](https://paasta.cloud/docs/deploy-nodejs)
- [deploy-nuxt](https://paasta.cloud/docs/deploy-nuxt)
- [deploy-odoo](https://paasta.cloud/docs/deploy-odoo)
- [deploy-open-notebook](https://paasta.cloud/docs/deploy-open-notebook)
- [deploy-openmuse](https://paasta.cloud/docs/deploy-openmuse)
- [deploy-php](https://paasta.cloud/docs/deploy-php)
- [deploy-plane](https://paasta.cloud/docs/deploy-plane)
- [deploy-python](https://paasta.cloud/docs/deploy-python)
- [deploy-rails](https://paasta.cloud/docs/deploy-rails)
- [deploy-react](https://paasta.cloud/docs/deploy-react)
- [deploy-rocketchat](https://paasta.cloud/docs/deploy-rocketchat)
- [deploy-ruby](https://paasta.cloud/docs/deploy-ruby)
- [deploy-rust](https://paasta.cloud/docs/deploy-rust)
- [deploy-static](https://paasta.cloud/docs/deploy-static)
- [deploy-streamlit](https://paasta.cloud/docs/deploy-streamlit)
- [deploy-supermemory](https://paasta.cloud/docs/deploy-supermemory)
- [deploy-sveltekit](https://paasta.cloud/docs/deploy-sveltekit)
- [deploy-telegram-bot](https://paasta.cloud/docs/deploy-telegram-bot)
- [deploy-umami](https://paasta.cloud/docs/deploy-umami)
- [deploy-uptime-kuma](https://paasta.cloud/docs/deploy-uptime-kuma)
- [deploy-vaultwarden](https://paasta.cloud/docs/deploy-vaultwarden)
- [deploy-wordpress](https://paasta.cloud/docs/deploy-wordpress)

</details>

<details>
<summary>سایر راهنماهای زیرساخت و محصول (55)</summary>

- [api](https://paasta.cloud/docs/api)
- [availability](https://paasta.cloud/docs/availability)
- [backups](https://paasta.cloud/docs/backups)
- [billing](https://paasta.cloud/docs/billing)
- [build-network](https://paasta.cloud/docs/build-network)
- [cdn](https://paasta.cloud/docs/cdn)
- [cli](https://paasta.cloud/docs/cli)
- [coding-subscription](https://paasta.cloud/docs/coding-subscription)
- [compose](https://paasta.cloud/docs/compose)
- [compose-service-domains](https://paasta.cloud/docs/compose-service-domains)
- [configuration](https://paasta.cloud/docs/configuration)
- [console-navigation](https://paasta.cloud/docs/console-navigation)
- [databases](https://paasta.cloud/docs/databases)
- [deploy](https://paasta.cloud/docs/deploy)
- [deploy-button](https://paasta.cloud/docs/deploy-button)
- [domain-registration](https://paasta.cloud/docs/domain-registration)
- [domain-reseller](https://paasta.cloud/docs/domain-reseller)
- [eco-wordpress-backup-verification](https://paasta.cloud/docs/eco-wordpress-backup-verification)
- [eco-wordpress-cache-flush](https://paasta.cloud/docs/eco-wordpress-cache-flush)
- [eco-wordpress-cache-usage](https://paasta.cloud/docs/eco-wordpress-cache-usage)
- [eco-wordpress-dual-region](https://paasta.cloud/docs/eco-wordpress-dual-region)
- [eco-wordpress-object-cache](https://paasta.cloud/docs/eco-wordpress-object-cache)
- [eco-wordpress-php-settings](https://paasta.cloud/docs/eco-wordpress-php-settings)
- [eco-wordpress-private-copies](https://paasta.cloud/docs/eco-wordpress-private-copies)
- [eco-wordpress-safe-updates](https://paasta.cloud/docs/eco-wordpress-safe-updates)
- [email](https://paasta.cloud/docs/email)
- [environments](https://paasta.cloud/docs/environments)
- [git-deployments](https://paasta.cloud/docs/git-deployments)
- [headless](https://paasta.cloud/docs/headless)
- [headless-connector](https://paasta.cloud/docs/headless-connector)
- [managed-sql-server](https://paasta.cloud/docs/managed-sql-server)
- [managed-wordpress-workspace](https://paasta.cloud/docs/managed-wordpress-workspace)
- [manifest](https://paasta.cloud/docs/manifest)
- [mcp-agent](https://paasta.cloud/docs/mcp-agent)
- [notifications](https://paasta.cloud/docs/notifications)
- [observe](https://paasta.cloud/docs/observe)
- [paastacode](https://paasta.cloud/docs/paastacode)
- [postgres-connection](https://paasta.cloud/docs/postgres-connection)
- [processes](https://paasta.cloud/docs/processes)
- [quick-start](https://paasta.cloud/docs/quick-start)
- [releases](https://paasta.cloud/docs/releases)
- [rwo-releases](https://paasta.cloud/docs/rwo-releases)
- [security](https://paasta.cloud/docs/security)
- [sources](https://paasta.cloud/docs/sources)
- [status](https://paasta.cloud/docs/status)
- [storage](https://paasta.cloud/docs/storage)
- [support](https://paasta.cloud/docs/support)
- [team](https://paasta.cloud/docs/team)
- [templates](https://paasta.cloud/docs/templates)
- [troubleshoot](https://paasta.cloud/docs/troubleshoot)
- [trust-safety](https://paasta.cloud/docs/trust-safety)
- [vscode](https://paasta.cloud/docs/vscode)
- [welcome-and-affiliate-wallet](https://paasta.cloud/docs/welcome-and-affiliate-wallet)
- [wordpress-cron](https://paasta.cloud/docs/wordpress-cron)
- [wordpress-sftp](https://paasta.cloud/docs/wordpress-sftp)

</details>
