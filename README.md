# مدیریت محتوای گیت‌هاب (GitHub CMS)

سامانه مدیریت محتوای وب‌سایت به سبک وردپرس: یک **بلاگ و پنل مدیریت دو‌زبانه (انگلیسی پیش‌فرض + فارسی RTL)** که به‌صورت کاملاً استاتیک روی **GitHub Pages** منتشر می‌شود و داده‌ها و تصاویر آن روی زیرساخت **Neon** نگهداری می‌شوند. مدیر می‌تواند زبان سایت را از تنظیمات پنل انتخاب کند؛ چیدمان، فونت‌ها، اعداد و تاریخ‌ها و جهت صفحه (`ltr`/`rtl`) بر اساس همان زبان تغییر می‌کنند.

- **فرانت‌اند:** TypeScript + Vite (بدون فریم‌ورک سنگین)، خروجی استاتیک، مسیریابی History API با پیش‌رندر استاتیک صفحات (سازگار با لینک‌های هش قدیمی)
- **بک‌اند:** دو **Neon Function** (اجرای مستقیم TypeScript، بدون سرور جداگانه):
  - `cms`: REST API اصلی (احراز هویت، نوشته‌ها، برگه‌ها، دسته‌بندی‌ها، تنظیمات، رسانه)
  - `media`: پردازش تصویر روی Trigger ذخیره‌سازی (`storage_object_created`) با `sharp`
- **پایگاه‌داده:** PostgreSQL روی Neon (اتصال از طریق `DATABASE_URL` تزریق‌شده به توابع)
- **ذخیره‌سازی تصاویر:** Neon Object Storage، باکت عمومی `media` (خواندن عمومی، نوشتن فقط با کلیدهای شعبه)
- **CI/CD:** GitHub Actions برای تست و انتشار فرانت‌اند روی GitHub Pages (`neon deploy` برای توابع)

---

## معماری

```
┌──────────────────────────┐   HTTPS / JSON + فایل تصویر   ┌─────────────────────────────┐
│ GitHub Pages (استاتیک)    │ ─────────────────────────────▶ │ Neon Function: cms          │
│ index.html + JS/CSS      │   Authorization: Bearer …      │ API، احراز هویت، اعتبارسنجی  │
│ public/token.json        │ ◀───────────────────────────── │ آپلود به باکت               │
└──────────────────────────┘                                └───────┬─────────────┬───────┘
                                                                    │ SQL (TLS)   │ PutObject
                                                                    ▼             ▼
                                                          ┌────────────────┐  ┌──────────────────────┐
                                                          │ Neon PostgreSQL│  │ باکت media           │
                                                          │ users, posts…  │  │ originals/<id>.<ext> │
                                                          └───────▲────────┘  └──────────┬───────────┘
                                                                  │ UPDATE media             │ Trigger
                                                                  │                          │ storage_object_created
                                                                  │                          │ (prefix: originals/)
                                                          ┌───────┴──────────────────────────▼───────┐
                                                          │ Neon Function: media (Node 24 + sharp)   │
                                                          │ دانلود اصل → WebP ≤1600px → media/<id>.webp│
                                                          └───────────────────────────────────────────┘
```

### جریان آپلود تصویر

1. مدیر در ویرایشگر نوشته تصویر را انتخاب می‌کند (`≤ ۵ مگابایت`).
2. `POST /media` روی تابع `cms`: نوع MIME بررسی می‌شود، رکوردی با وضعیت `pending` در جدول `media` ساخته می‌شود و فایل خام در `originals/<uuid>.<ext>` ذخیره می‌شود.
3. Trigger باکت (`media-on-upload`) تابع `media` را در مسیر `/process` صدا می‌زند.
4. تابع `media` با `sharp` تصویر را می‌چرخاند (EXIF)، به حداکثر ابعاد `1600×1600` کوچک می‌کند و با کیفیت ۸۲ به WebP تبدیل می‌کند؛ خروجی را در `media/<uuid>.webp` می‌نویسد (این پیشوند Trigger را دوباره فعال نمی‌کند)، رکورد را `ready` می‌کند و فایل اصل را پاک می‌کند.
5. فرانت‌اند تا ۴۵ ثانیه وضعیت را با `GET /media/:id` دنبال می‌کند؛ در صورت آماده‌شدن، آدرس عمومی WebP در فیلد «آدرس تصویر» (`featured_image`) قرار می‌گیرد. تصویر نامعتبر با وضعیت `failed` و پیام فارسی ثبت می‌شود.

> `image/webp` عمومی و کش‌شونده (`Cache-Control: public, max-age=31536000, immutable`) است، چون نام فایل بر اساس UUID تغییرناپذیر است.

### مدل امنیتی

- **فرانت‌اند فقط `apiUrl` را می‌شناسد** (`public/token.json`)؛ هیچ رمز، کلید S3 یا رشته اتصال دیتابیس در کد یا خروجی استاتیک نیست.
- **`cms`** فقط با `parseEnv(config, "cms")` کار می‌کند؛ رازها از طریق `neon.ts` در محیط تابع تزریق می‌شوند. همه نوشتن‌ها (شامل آپلود و حذف تصویر) به توکن Bearer معتبر نیاز دارند. خواندن نوشته‌ها/برگه‌ها برای کاربر ناشناس فقط رکوردهای `published` را برمی‌گرداند.
- **`media`** ورودی Trigger را با `parseTriggerDelivery` (`@neon/functions/triggers`) بررسی می‌کند: هدر `x-neon-trigger-invocation-id` باید با `invocation_id` بدنه برابر باشد. لبه Neon هدرهای `x-neon-*` ارسالی کاربر را حذف می‌کند، بنابراین فراخوانی مستقیم و جعلی از اینترنت رد می‌شود.
- **باکت `media`** `public_read` است؛ نوشتن و حذف فقط از طریق توابع و با اعتبارنامه‌های S3 تزریق‌شده انجام می‌شود.
- رمزها با `scrypt` + Salt ذخیره می‌شوند؛ توکن‌ها HMAC-SHA256 با انقضای ۷ روزه و مقایسه `timingSafeEqual` هستند.
- رندر Markdown و قالب‌های HTML همه ورودی‌ها را Escape می‌کنند؛ لینک/تصویر فقط با پیشوندهای مجاز ساخته می‌شود.
- `.env`، `.neon` و `Tokens.CMS` در `.gitignore` هستند و هرگز نباید Commit شوند.

---

## امکانات

**سایت عمومی**
- طراحی مینیمال و ادیتوریال با پشتیبانی کامل LTR/RTL (ویژگی‌های منطقی CSS) و فونت‌های مناسب هر زبان (سریف انگلیسی + وزیرمتن فارسی)
- صفحه اصلی با هدر چسبان، جستجو، نوشته ویژه، شبکه نوشته‌ها، موضوعات و صفحه‌بندی
- صفحه نوشته با رندر امن Markdown (شامل جدول GFM)، نوار پیشرفت مطالعه، فهرست مطالب چسبان با هایلایت بخش فعال، مسیر راهنما، برچسب‌ها، تصویر شاخص، زمان مطالعه، تاریخ بومی‌سازی‌شده، اشتراک‌گذاری و نوشته‌های مرتبط
- برگه‌های ثابت در منو و پابرگ، آرشیو دسته‌بندی و **آرشیو برچسب (`/tag/…`)**، جستجو و صفحه ۴۰۴
- پشتیبانی خودکار از حالت تاریک/روشن و `prefers-reduced-motion`

**سئو**
- URLهای تمیز و بدون هش (`/post/…`، `/page/…`، `/category/…`، `/tag/…`)؛ لینک‌های قدیمی `#/…` به‌طور خودکار به مسیر جدید هدایت می‌شوند
- **پیش‌رندر استاتیک** همه صفحات عمومی در زمان Build (HTML کامل برای خزنده‌ها بدون نیاز به اجرای JS) همراه با `<html lang dir>` و متادیتای زبان انتخاب‌شده
- عنوان و توضیحات اختصاصی هر صفحه، `canonical`، Open Graph، Twitter Card، `og:locale` متناسب با زبان (`en_US` / `fa_IR`)، فید RSS با `<language>` صحیح
- داده‌های ساختاریافته JSON-LD: `WebSite` + `SearchAction`، `BlogPosting`، `WebPage`، `CollectionPage`، `BreadcrumbList` و `ItemList`
- `sitemap.xml` خودکار، `rss.xml`، `robots.txt` (مسدودسازی `/admin` و نتایج جستجو) و `noindex` برای پنل مدیریت، جستجو و ۴۰۴
- تنظیمات سئو در پنل: نشانی سایت، تصویر Open Graph، کلیدواژه‌ها و کد تأیید Google Search Console / Bing Webmaster Tools
- **حالت خصوصی و کنترل دسترسی:** قطع/وصل دسترسی عمومی فقط برای فهرست آی‌پی‌های مجاز (IPv4/IPv6/CIDR) و کلید جداگانه «در دسترس بودن برای ربات موتورهای جستجو». در حالت قفل، API برای درخواست‌های غیرمجاز `403 access_denied` و هدر `X-Robots-Tag: noindex, nofollow, noarchive` برمی‌گرداند؛ خروجی Build نیز فقط پوسته `noindex` و `robots.txt` با `Disallow: /` است (بدون محتوای پیش‌رندر، sitemap یا RSS). تغییرات API فوری اعمال می‌شود و robots/sitemap/صفحات استاتیک پس از Build بعدی به‌روزرسانی می‌شوند.

**پنل مدیریت (`/admin`)**
- داشبورد با آمار و آخرین نوشته‌ها
- مدیریت نوشته‌ها: فیلتر وضعیت، جستجو، نامک خودکار فارسی، پیش‌نمایش Markdown، دسته‌بندی، برچسب، پیش‌نویس/انتشار
- **بارگذاری تصویر شاخص** با پیش‌نمایش و بهینه‌سازی خودکار
- **کتابخانه رسانه** (بارگذاری، پیش‌نمایش، کپی نشانی، حذف)
- مدیریت برگه‌ها، دسته‌بندی‌ها و تنظیمات سایت، سئو و **زبان سایت (English / فارسی)** — تغییر زبان بلافاصله جهت صفحه و رابط را عوض می‌کند و در تنظیمات ذخیره می‌شود
- رابط پنل مدیریت و صفحه ورود نیز با زبان انتخاب‌شده هم‌جهت و ترجمه می‌شود

---

## ساختار پروژه

```
.
├─ index.html                       ورودی فرانت‌اند
├─ public/token.json                کانفیگ عمومی (فقط apiUrl)
├─ src/                             فرانت‌اند (TypeScript)
│  ├─ lib/api.ts, cms.ts            کلاینت HTTP و لایه Repository (شامل متدهای media)
│  ├─ lib/router.ts                 مسیریاب History API + سازگاری با هش قدیمی
│  ├─ lib/seo.ts                    متادیتای سئو، canonical، Open Graph، JSON-LD
│  ├─ lib/markdown.ts, html.ts      رندر امن Markdown (با TOC) و قالب Escape خودکار
│  └─ views/admin-posts.ts          ویرایشگر نوشته + بارگذاری تصویر شاخص
├─ scripts/prerender.ts             پیش‌رندر صفحات، sitemap.xml، rss.xml، robots.txt، 404 و پوسته admin
├─ server/
│  ├─ src/
│  │  ├─ app.ts                     هسته REST API (Web-standard Request/Response)
│  │  ├─ media-store.ts             قرارداد ذخیره‌سازی + پیاده‌سازی S3 سازگار با Neon
│  │  ├─ media-processor.ts         منطق Trigger و پردازش تصویر با sharp
│  │  ├─ migrate.ts                 جدول‌ها (شامل media) + مدیر اولیه
│  │  ├─ auth.ts, db.ts             scrypt/HMAC و Pool/normalize
│  │  ├─ adapter.ts                 آداپتور Node برای تست/توسعه محلی
│  │  └─ index.ts, migrate-cli.ts   ورودی‌های Node (اختیاری/مایگریشن)
│  └─ neon/
│     ├─ cms.ts                     نقطه ورود Neon Function `cms`
│     └─ media.ts                   نقطه ورود Neon Function `media`
├─ neon.ts                          سیاست Neon: توابع، باکت، Trigger، env
├─ tests/                           تست‌های Vitest (واحد، DOM، یکپارچه)
└─ .github/workflows/deploy.yml     تست + انتشار GitHub Pages
```

---

## راه‌اندازی محلی

**پیش‌نیاز:** Node.js ۲۴ یا بالاتر و دسترسی به یک پروژه Neon (CLI: `npx neon`).

```bash
npm install

# ۱) اتصال/مقداردهی .env
cp .env.example .env    # سپس مقادیر را پر کنید
# اگر پروژه از قبل به Neon وصل است، متغیرهای شبکه را بگیرید:
# npx neon env pull .env

# ۲) ساخت جدول‌ها و کاربر مدیر اولیه (فقط بار اول کاربر ساخته می‌شود)
npm run db:migrate

# ۳) اجرای فرانت‌اند (http://localhost:5173)
npm run dev
```

فرانت‌اند آدرس API را از `public/token.json` می‌خواند. برای توسعه محلی یا تست بدون دیپلوی، می‌توانید API محلی را هم اجرا کنید:

```bash
npm run api   # http://localhost:8787 — اختیاری؛ تولید روی Neon Function cms است
```

> در حالت محلی، `/media` فقط وقتی کار می‌کند که متغیرهای `AWS_ENDPOINT_URL_S3`، `AWS_REGION`، `AWS_ACCESS_KEY_ID` و `AWS_SECRET_ACCESS_KEY` (که `neon deploy`/`neon env pull` در `.env` می‌نویسد) موجود باشند؛ در غیر این صورت پاسخ `503 media_unavailable` است.

### متغیرهای محیطی (`.env`)

| متغیر | مصرف | توضیح |
| --- | --- | --- |
| `DATABASE_POSTGRES_URI` | مایگریشن محلی / تست یکپارچه / GitHub Actions | رشته اتصال دستی؛ در نبود آن `DATABASE_URL` استفاده می‌شود. در GitHub Secret باید **همان دیتابیس `DATABASE_URL` توابع Neon** باشد تا مدیر و تست‌ها روی دیتابیس واقعی سایت اعمال شوند. `sslmode=require` به SSL با بررسی گواهی تبدیل می‌شود. |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | تزریق Neon به توابع / محلی | توسط `neon env pull` یا `neon deploy` نوشته می‌شوند؛ دستی ویرایش نکنید. |
| `JWT_SECRET` | تابع `cms` (اجباری) | حداقل ۱۶ نویسه؛ با `neon.ts` به تابع تزریق می‌شود. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `npm run db:migrate` / `npm run db:admin` | ساخت مدیر اولیه هنگام خالی‌بودن جدول کاربران؛ `db:admin` حساب مدیر را با این مقادیر همگام می‌کند (رمز حداقل ۸ نویسه). |
| `CORS_ORIGIN` | تابع `cms` (اختیاری) | پیش‌فرض `*`؛ می‌توانید دامنه Pages خود را بگذارید. |
| `AWS_*` | تابع `cms` و `media` | هنگام دیپلوی باکت توسط Neon تزریق و در `.env` هم نوشته می‌شود (برای `neon dev`). |
| `PORT` | فقط API محلی | پیش‌فرض `8787`. |
| `API_URL` | Workflow / پیش‌رندر | اختیاری؛ برای بازنویسی `public/token.json` در زمان Build و اتصال پیش‌رندر به API. |
| `BASE_PATH` | Build فرانت‌اند | مسیر پایه انتشار؛ برای GitHub Pages پروژه‌ای `/githubCMS/` و در دامنه ریشه `/`. |
| `SITE_URL` | Build / پیش‌رندر | نشانی کامل سایت برای canonical، sitemap، RSS و robots (در صورت خالی بودن `site_url` تنظیمات استفاده می‌شود). |

---

## API

همه پاسخ‌ها JSON هستند؛ خطاها شکل `{ "error": "پیام", "code": "…", "fields"?: {…} }` دارند. زبان پیام‌های خطا از هدر `Accept-Language` (`en` پیش‌فرض یا `fa`) پیروی می‌کند.

| متد و مسیر | دسترسی | توضیح |
| --- | --- | --- |
| `GET /health` | عمومی | بررسی سلامت و گرم‌بودن تابع |
| `GET /access` | عمومی | وضعیت دسترسی درخواست جاری `{ allowed, private_mode, allow_search_engines, client_ip }` |
| `POST /auth/login` | عمومی | ورود؛ خروجی `{ token, user }` |
| `GET /auth/me` | کاربر | اطلاعات کاربر جاری |
| `POST /auth/logout` | عمومی | بدون حالت (توکن سمت کلاینت پاک می‌شود) |
| `GET /settings` / `PUT /settings` | عمومی / کاربر | خواندن (بدون `allowed_ips` برای ناشناس) / ویرایش تنظیمات سایت شامل `private_mode`، `allowed_ips` و `allow_search_engines` |
| `GET /collections/:name` | عمومی* | فهرست با `status`, `slug`, `category_id`, `tag` (برچسب دقیق برای نوشته‌ها), `q`, `sort`, `order`, `limit` (۱..۱۰۰), `offset` |
| `GET /collections/:name/:id` | عمومی* | یک رکورد |
| `POST /collections/:name` | کاربر | ایجاد |
| `PATCH /collections/:name/:id` | کاربر | ویرایش جزئی |
| `DELETE /collections/:name/:id` | کاربر | حذف (پاسخ `204`) |
| `GET /media` | کاربر | فهرست تصاویر (`limit`, `offset`) |
| `GET /media/:id` | کاربر | وضعیت و اطلاعات یک تصویر (`pending` / `ready` / `failed`) |
| `POST /media` | کاربر | آپلود خام تصویر؛ هدرهای `Content-Type` (JPEG/PNG/WebP/GIF/AVIF) و `X-File-Name`؛ خروجی `201` با رکورد `pending` |
| `DELETE /media/:id` | کاربر | حذف رکورد و اشیای باکت (`204`) |
| `POST /products/file` | کاربر | آپلود فایل محصول در باکت خصوصی `files` (`Content-Type`، `X-File-Name`، حداکثر ۲۵MB) |
| `POST /orders` | عمومی | ثبت سفارش؛ انتخاب تصادفی یک آدرس فعال هم‌ارز محصول؛ خروجی شامل `token` |
| `GET /orders/:token` | عمومی | مشاهده سفارش با توکن |
| `GET /orders/:token/download` | عمومی | دانلود فایل فقط پس از `status = paid` (وگرنه `403 payment_required`) |
| `GET /orders` | کاربر | فهرست سفارش‌ها (`status`, `q`, `limit`, `offset`) |
| `PATCH /orders/:id` | کاربر | تأیید پرداخت (`status: paid|pending`, `tx_hash`) |

`:name` یکی از `posts`، `pages`، `categories`، `products`، `crypto_addresses` است.
`products` برای کاربر ناشناس فقط `published` را برمی‌گرداند و `file_key` را حذف می‌کند؛ `crypto_addresses` فقط برای کاربر احرازشده قابل دسترسی است. آدرس کیف پول بر اساس ارز (`BTC`/`TRX`/`ETH`) اعتبارسنجی و یکتا می‌شود (`409 address_exists`).
\* برای `posts` و `pages`، کاربر ناشناس فقط رکوردهای `published` را می‌بیند. تلاش برای نوشتن بدون توکن معتبر → `401`. نامک تکراری → `409` (`slug_taken`). خطای اعتبارسنجی → `422` با جزئیات در `fields`. حجم بدنه JSON حداکثر ۱MB و حجم تصویر حداکثر ۵MB است (`413`).

**جداول پایگاه‌داده:** `users`, `categories`, `posts`, `pages`, `settings`, `media`, `products`, `crypto_addresses`, `orders` — مایگریشن idempotent است (`CREATE TABLE IF NOT EXISTS` و `ADD COLUMN IF NOT EXISTS` برای ستون‌های جدید سئو و ایندکس GIN برچسب‌ها).

---

## تست‌ها

```bash
npm run typecheck   # بررسی نوع‌ها
npm test            # همه تست‌ها (Vitest)
npm run build       # typecheck + ساخت dist/
```

- **واحد:** slugify فارسی، Markdown و مقاومت XSS، TOC، جدول GFM، قالب HTML، مسیریاب History/هش، متادیتای سئو، i18n و جهت صفحه (`lang`/`dir`)، تاریخ و اعداد دو‌زبانه، هش رمز و توکن HMAC، نرمال‌سازی URI.
- **DOM (jsdom):** فرم ورود، رندر صفحه اصلی (انگلیسی پیش‌فرض) و جلوگیری از XSS، خروج از حساب.
- **یکپارچه واقعی:** اگر `DATABASE_URL` یا `DATABASE_POSTGRES_URI` موجود باشد، یک Schema موقت در PostgreSQL ساخته می‌شود و کل چرخه (ورود، دسته‌بندی، نوشته، انتشار، جستجو، فیلتر برچسب، تنظیمات سئو، دسترسی‌ها، خطاها، حذف) به‌علاوه **آپلود تصویر، پردازش Trigger با `sharp`، وضعیت `failed` و حذف اشیای باکت** با `ApiClient`/`Cms` واقعی آزمایش و سپس Schema حذف می‌شود.

---

## دیپلوی

### ۱) توابع و باکت Neon (بک‌اند)

پروژه فعلی: `old-frost-77640246`، شاخه `main`، منطقه `aws-eu-central-1`. فایل `neon.ts` تنها منبع حقیقت برای توابع، باکت و Trigger است:

- تابع `cms` از `server/neon/cms.ts` با متغیرهای `JWT_SECRET` (اجباری) و `CORS_ORIGIN`
- تابع `media` از `server/neon/media.ts` با `externalPackages: ["sharp"]` (Neon نسخه `linux-arm64 glibc` را در زمان دیپلوی کنار باندل قرار می‌دهد)
- باکت `media` با دسترسی `public_read`
- باکت `files` با دسترسی `private` (فایل‌های محصول؛ فقط از مسیر دانلود پس از پرداخت سرو می‌شوند)
- Trigger `media-on-upload` از نوع `storage_object_created` با `prefix: "originals/"` و `functionPath: "/process"`

```bash
# بار اول در صورت نبود .neon (یا اتصال پروژه موجود):
npx neon init -y --project-id <PROJECT_ID> --branch main --services postgres,functions

# مقادیر JWT_SECRET، ADMIN_EMAIL، ADMIN_PASSWORD را در .env بگذارید، سپس:
npx neon deploy --env .env

# بررسی نتیجه:
npx neon functions list
npx neon triggers list
```

`neon deploy` علاوه بر ساخت/به‌روزرسانی توابع، متغیرهای شبکه (`DATABASE_URL`, `AWS_*`, `NEON_FUNCTION_HOST_SUFFIX`) را در `.env` می‌نویسد. آدرس تابع `cms` در خروجی چاپ می‌شود؛ همان را در `public/token.json` قرار دهید:

```json
{
  "apiUrl": "https://<branch-id>-cms<host-suffix>"
}
```

مقدار فعلی `public/token.json`: `https://br-odd-mud-ag405msg-cms.compute.c-2.eu-central-1.aws.neon.tech`

> **نکته اولین دیپلوی:** اگر پلتفرم هنگام اولین دیپلوی خطای `function triggers not available for this project` داد، ابتدا بخش `triggers` را موقتاً از `neon.ts` بردارید و `neon deploy --env .env` را اجرا کنید؛ سپس Trigger را برگردانید و دوباره دیپلوی کنید.
>
> **نکته ویندوز:** برای staging بسته native (`sharp`)، CLI به `npm` نیاز دارد. اگر روی ویندوز خطای `Shipping a function's externalPackages requires "npm" on PATH` دیدید، CLI نسخه ۹.۲۵ در `spawn("npm")` پسوند `.cmd` را اضافه نمی‌کند؛ یا از WSL/Linux/macOS استفاده کنید یا در نصب سراسری CLI، `spawn("npm", …)` را روی ویندوز به `spawn("npm.cmd", … , { shell: true })` تغییر دهید.

پس از هر تغییر در کد توابع یا `neon.ts`، دوباره `npx neon deploy --env .env` را اجرا کنید. `neon deploy` را می‌توان به یک Workflow جداگانه در GitHub Actions هم سپرد (با Secretهای `NEON_API_KEY`، `JWT_SECRET` و `DATABASE_POSTGRES_URI` برای مایگریشن).

### ۲) مایگریشن

```bash
npm run db:migrate
```

این دستور جدول‌ها (از جمله `media`) را می‌سازد و در صورت خالی‌بودن جدول کاربران، مدیر اولیه را از `ADMIN_EMAIL`/`ADMIN_PASSWORD` می‌سازد. در دیپلوی فعلی اجرا شده است.

### ۳) فرانت‌اند روی GitHub Pages

Workflow در `.github/workflows/deploy.yml` آماده است:

1. کد را روی شاخه `main` مخزن GitHub قرار دهید (`.env`، `.neon` و `Tokens.CMS` هرگز Push نشوند).
2. در **Settings → Pages → Build and deployment** گزینه **Source** را روی **GitHub Actions** بگذارید.
3. در **Settings → Secrets and variables → Actions**:
   - **Secret:** `DATABASE_POSTGRES_URI` = رشته اتصال همان دیتابیسی که تابع `cms` استفاده می‌کند (در تست‌های یکپارچه CI و همگام‌سازی مدیر به کار می‌رود). مقدار درست همان `DATABASE_URL` است که `neon deploy` در `.env` می‌نویسد.
   - **Secret:** `ADMIN_EMAIL` و `ADMIN_PASSWORD` = اطلاعات ورود مدیر؛ Workflow در هر اجرا با `npm run db:admin` حساب مدیر را می‌سازد یا ایمیل/رمز آن را با این مقادیر همگام می‌کند (در حالت تک‌مدیره، تغییر ایمیل همان حساب را تغییر نام می‌دهد). با تغییر این Secretها، کافی است Workflow را دوباره اجرا کنید (Push جدید یا `workflow_dispatch`).
   - **Variable (اختیاری):** `API_URL` = آدرس تابع `cms`؛ اگر تعریف نشود، همان مقدار موجود در `public/token.json` استفاده می‌شود.
   - **Variable (اختیاری):** `SITE_URL` = نشانی کامل سایت؛ پیش‌فرض `https://ifekri.github.io/githubCMS`.
4. با هر Push روی `main`، مراحل `npm ci`، تست، مایگریشن دیتابیس، همگام‌سازی مدیر، Build (شامل پیش‌رندر و ساخت sitemap/RSS/robots) و انتشار روی Pages انجام می‌شود.
5. آدرس‌های تولیدی: سایت `https://ifekri.github.io/githubCMS/` و پنل مدیریت `https://ifekri.github.io/githubCMS/admin` (لینک مدیریت در صفحات عمومی قرار داده نمی‌شود).

> برای عوض‌کردن آدرس API بدون Build مجدد می‌توانید `token.json` کنار `index.html` در خروجی Pages را ویرایش کنید؛ چون در زمان اجرا با `cache: 'no-store'` خوانده می‌شود.

---

## محدودیت‌ها و مسیر توسعه

- **تصویر:** فقط JPEG/PNG/WebP/GIF/AVIF تا ۵ مگابایت؛ خروجی همیشه WebP (فریم اول برای GIF متحرک) با حداکثر بُعد ۱۶۰۰px است. برای فرمت‌های دیگر یا ویدئو، تابع `media` را گسترش دهید.
- **توکن بدون حالت:** خروج فقط سمت کلاینت است؛ برای ابطال فوری، جدول Session اضافه کنید یا `JWT_SECRET` را بچرخانید.
- **نقش‌ها:** ستون `role` هست، اما API فعلاً همه کاربران معتبر را هم‌سطح می‌بیند؛ برای تفکیک مجوزها یک بررسی نقش در `requireUser` اضافه کنید.
- **رسانه‌های یتیم:** حذف یک تصویر از کتابخانه، آدرس آن را از نوشته‌های ارجاع‌دهنده پاک نمی‌کند؛ در صورت نیاز یک پاک‌سازی دوره‌ای یا بررسی ارجاع اضافه کنید.
- **جستجو/صفحه‌بندی** سمت سرور است؛ برای حجم‌های خیلی زیاد `pg_trgm` یا `tsvector` فارسی اضافه کنید.
- **محدودیت نرخ:** برای `/auth/login` و `/media` در لبه (Proxy/WAF یا Rate limit در تابع) محدودیت نرخ اضافه کنید.
- **API محلی Node:** `server/src/index.ts` فقط برای توسعه/تست نگه داشته شده؛ مسیر تولید همان توابع Neon هستند و به سرور جداگانه‌ای نیاز نیست.
