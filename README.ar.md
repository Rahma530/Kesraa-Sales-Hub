# Kesra Sales CRM (TeleSales CRM)

منصة عمليات Sales داخلية لكسرة: استقبال الـ leads (يدوي، أو رفع Excel/CSV بالجملة، أو مزامنة تلقائية من شيت Google مرتبط بمنصات الإعلانات)، مسار تسليم من Tele-Sales لـ Sales، جدولة اجتماعات حقيقية بمساعدة AI في التفريغ (transcription) واقتراح خطوات المتابعة، شات داخلي، notifications، ومتابعة أداء/مدفوعات الـ marketing — كل ده في تطبيق واحد مبني بـ Next.js + PostgreSQL (عن طريق Prisma).

> **ملحوظة عن الحالة:** الملف ده بيوثّق النظام زي ما هو موجود فعليًا في الكود النهاردة، اتأكد منه بقراءة الكود نفسه مش افتراض.

---

## جدول المحتويات

1. [ليه النظام ده موجود](#ليه-النظام-ده-موجود)
2. [الـ Roles](#الـ-roles)
3. [المميزات الأساسية](#المميزات-الأساسية)
4. [الـ Technology Stack](#الـ-technology-stack)
5. [الـ Architecture](#الـ-architecture)
6. [هيكل الـ Repository](#هيكل-الـ-repository)
7. [المتطلبات الأساسية](#المتطلبات-الأساسية)
8. [Environment Variables](#environment-variables)
9. [التشغيل محليًا](#التشغيل-محليًا)
10. [إعداد قاعدة البيانات](#إعداد-قاعدة-البيانات)
11. [الاختبارات وCI](#الاختبارات-وci)
12. [الـ Deployment](#الـ-deployment)
13. [ملاحظات الأمان والخصوصية](#ملاحظات-الأمان-والخصوصية)
14. [المساهمة في الكود](#المساهمة-في-الكود)
15. [الـ License](#الـ-license)

---

## ليه النظام ده موجود

فريق الـ Sales في كسرة متقسّم لفريقين: **Tele-Sales** (أول تواصل — مكالمات وشات مع الـ leads، من غير اجتماعات) و**Sales** (بيعمل الاجتماعات الحقيقية مع العميل ويقفل الصفقة). الـ leads بتيجي من أكتر من مصدر — إدخال يدوي، رفع Excel/CSV بالجملة، وشيت Google مرتبط بمنصات الإعلانات بيتزامن تلقائيًا — وكل ده محتاج نظام واحد مشترك يتابع حالة كل lead، مين المسؤول عنه، إمتى اتحدد اجتماع وإيه اللي طلع منه، وهل أهداف الـ renewal/الـ upsell الخاصة بالـ marketing بتتحقق ولا لأ. النظام ده بيستبدل الـ spreadsheets والمحادثات العشوائية بتطبيق واحد مبني على role، فوق قاعدة بيانات PostgreSQL واحدة عن طريق Prisma.

## الـ Roles

متعرّفة في `src/lib/enums.ts` (الـ enum اسمه `Role`) ومتطبّقة في `src/lib/permissions.ts` و`src/lib/lead-scope.ts`:

| الـ Role | الوظيفة |
|---|---|
| `ADMIN` | وصول كامل للنظام والإعدادات |
| `HEAD_OF_SALES` | إشراف على فريق Sales؛ رؤية كل الـ clients والاجتماعات على مستوى الفريق |
| `HEAD_OF_TELE_SALES` | إشراف على فريق Tele-Sales؛ بيراجع الـ leads الجايين من شيت الإعلانات ويوزّعهم |
| `TELE_SALES` | أول تواصل مع الـ lead: مكالمات، تأهيل، وتسليم الـ lead لفريق Sales |
| `SALES` | بيعمل الاجتماعات الحقيقية مع العملاء، بيقفل الصفقات، وبيدير علاقاته الخاصة بالعملاء |

## المميزات الأساسية

- **دورة حياة الـ Lead** — سجلات `Lead` بتتنقل بين مجموعة حالات تفصيلية (`LeadStatus`: من `NEW` لحد `TRANSFERRED_TO_SALES` ثم `CLOSED_WON`/`CLOSED_LOST`)، بالإضافة لتصنيف (tier) بـ `HOT`/`WARM`/`COLD`، وكل تغيير بيتسجل كـ `Activity` منفصل عشان يبقى فيه سجل قابل للمراجعة (audit history).
- **تلات مصادر للـ Lead** (`LeadSource`) — إدخال يدوي، رفع Excel/CSV بالجملة (`src/lib/tele-sales-data-upload.ts`، `src/lib/workbook-utils.ts`، وقارئ XLSX مخصص بنظام streaming للملفات الكبيرة)، ومزامنة تلقائية من **شيت Google مرتبط بمنصات الإعلانات** (`AdsSheetConfig`، `src/lib/google-sheets.ts`، `/api/ads-sheet/sync`) بتحطّ الـ leads الجداد في قائمة انتظار مراجعة عشان `HEAD_OF_TELE_SALES` يوزّعهم ويصنّفهم قبل ما يتحولوا لـ leads عادية.
- **متابعة الـ Follow-ups** — سجلات `FollowUp` بتاريخ استحقاق (due date) وفحص تلقائي (`src/lib/notification-events.ts`، `/api/follow-ups/check-due`) بيطلق التذكيرات.
- **جدولة اجتماعات حقيقية** — زرار "Create Meeting" لفريق Sales بينشئ رابط Google Meet حقيقي عن طريق Google Calendar API (`src/lib/googleCalendar.ts`، باستخدام حساب Gmail مجاني، مش Workspace مدفوع)، أو رابط Microsoft Teams (`src/lib/microsoftTeams.ts`)، ومفتوح بـ "open access" (من غير شاشة "استئذان الدخول" من الـ host) لما الصلاحيات (scope) بتاعة الـ calendar تسمح بده.
- **ذكاء اصطناعي للاجتماعات** — Fireflies.ai (`src/lib/fireflies.ts`) بينضم للاجتماع الحي عشان يسجّل ويفرّغ الصوت؛ الـ webhook بتاعه (`/api/webhooks/meeting`) بيتفحص بتوقيع HMAC خاص بـ Fireflies نفسها (`FIREFLIES_WEBHOOK_SECRET`) قبل ما أي بيانات تتصدّق، وبعدين Gemini (`src/lib/gemini.ts`) بينضف التفريغ ويترجم الملخص للعربي ويولّد توصيات متابعة متربطة بسجل الـ `Meeting`.
- **شات داخلي للفريق** — `ChatMessage`/`ChatGroup`/`ChatGroupMember` بدعم رسائل جماعية، بالإضافة لحالة "أونلاين" (`/api/users/online`، `/api/user/heartbeat`) وتدفق notifications حي (`/api/notifications/stream`).
- **متابعة أداء الـ Marketing** — سجلات `MarketingCycle`/`MarketingPayment` ولوحة متابعة (`src/lib/marketing-performance.ts`، `admin/marketing`) لدورات الـ renewal والدفع، منفصلة عن سجل الـ lead/client الأساسي، وتصدير (`src/lib/xlsx-export.ts`).
- **لوحة تحكم الـ Admin** — إدارة الموظفين مع دعوة/رفع بالجملة (`/api/users/bulk-upload`، `accept-invite/[token]`)، سجل نشاط كامل، متصفح/تصدير بيانات الـ leads، وفحوصات ذاتية للنظام (`src/lib/system-checks.ts`، `SystemCheckState`) ظاهرة لـ `ADMIN`/`HEAD_OF_SALES`/`HEAD_OF_TELE_SALES`.
- **فحوصات مجدولة** — endpoint محمي بسر خاص (`/api/cron/run-checks`، `CRON_SECRET`) مُعَد عشان ميزة Cron Jobs بتاعة Hostinger (hPanel) تناديه على فترات، فبيشغّل فحوصات المتابعة والـ leads/الاجتماعات القديمة من غير ما حد يحتاج يفتح الداشبورد.

## الـ Technology Stack

| الطبقة | الاختيار |
|---|---|
| Framework | Next.js 16 (App Router) + React 19 + TypeScript |
| Styling | Tailwind CSS 3 |
| قاعدة البيانات / ORM | PostgreSQL عن طريق Prisma 5 |
| Auth | NextAuth 4 (قائم على credentials) |
| AI | Google Gemini (تنظيف التفريغ، الترجمة للعربي، توصيات المتابعة) |
| تسجيل/تفريغ الاجتماعات | Fireflies.ai |
| روابط الاجتماعات | Google Calendar API (Google Meet) وMicrosoft Graph API (Teams) |
| البريد الإلكتروني | Resend (إيميلات إعادة تعيين كلمة المرور) |
| مراقبة الأخطاء | Sentry |
| استيراد/تصدير الملفات | ExcelJS، قارئ XLSX مخصص بنظام streaming (للملفات الكبيرة)، PapaParse (CSV) |
| الرسوم البيانية | Recharts |
| الاستضافة | Hostinger (استضافة تطبيقات Node.js) |

## الـ Architecture

التطبيق عبارة عن deployment واحد بـ Next.js: الـ App Router بيقدّم الواجهة (route groups محمية حسب الـ role تحت `src/app/(dashboard)/`) والـ API (`src/app/api/`) من نفس الـ process، بيتكلم مع قاعدة بيانات PostgreSQL واحدة عن طريق Prisma. مفيش backend service منفصل.

```mermaid
flowchart LR
    UI["Next.js App Router UI\n(dashboard)/{admin,sales,tele-sales,leads,account}"]
    API["Next.js API routes\napi/*"]
    DB[("PostgreSQL\nvia Prisma")]
    Cron["Hostinger hPanel\nCron Jobs"]
    Fireflies["Fireflies.ai"]
    GCal["Google Calendar API"]
    Teams["Microsoft Graph API"]
    Gemini["Gemini"]
    Sheets["Google Sheets\n(ads leads)"]
    Resend["Resend"]

    UI --> API
    API --> DB
    Cron -- "CRON_SECRET" --> API
    API -- "دعوة البوت / جلب التفريغ" --> Fireflies
    Fireflies -- "webhook (موقّع بـ HMAC)" --> API
    API --> GCal
    API --> Teams
    API --> Gemini
    API -- مزامنة --> Sheets
    API --> Resend
```

## هيكل الـ Repository

```
.
├── prisma/
│   ├── schema.prisma        # المصدر الوحيد لنموذج البيانات
│   ├── migrations/          # تاريخ الـ migrations
│   ├── seed.ts               # سكريبت الـ seed (npm run db:seed)
│   └── seed-admin.ts          # إنشاء أول admin (npm run db:seed-admin)
├── src/
│   ├── app/
│   │   ├── (dashboard)/      # واجهة محمية حسب الـ role: admin, sales, tele-sales, leads, account
│   │   ├── api/               # كل الـ API routes (auth, leads, meetings, chat, webhooks, cron, ...)
│   │   ├── login/, forgot-password/, reset-password/, accept-invite/[token]/
│   │   └── unauthorized/
│   ├── components/            # React components مشتركة
│   ├── lib/                   # منطق العمل: permissions، lead scope/distribution، تكاملات الاجتماعات
│   │                            (Fireflies/Google Calendar/Teams/Gemini)، استيراد/تصدير xlsx،
│   │                            notifications، أداء الـ marketing، إلخ
│   ├── workers/                # كود الـ background workers (زي xlsx streaming)
│   └── types/                  # TypeScript types مشتركة
├── scripts/                    # سكريبتات إدارية (migrate.js، إلخ)
├── public/                     # الملفات الثابتة
├── .github/workflows/ci.yml    # typecheck + lint + test + build مع كل push/PR على main
├── .env.example                 # أسماء الـ environment variables موثّقة (placeholders بس)
├── jest.config.js
├── next.config.mjs
└── package.json
```

## المتطلبات الأساسية

- **Node.js 20+** (محدد في `engines.node` جوا `package.json`).
- **npm**.
- قاعدة بيانات **PostgreSQL** (Supabase، Neon، RDS، أو أي Postgres مُدار/self-hosted).

## Environment Variables

انسخي `.env.example` لـ `.env` واملأي قيم حقيقية — **من غير ما ترفعي سر حقيقي في أي commit**:

```bash
cp .env.example .env
```

| المتغيّر | الغرض منه |
|---|---|
| `DATABASE_URL` | الاتصال المُجمّع (pooled) اللي التطبيق بيستخدمه فعليًا |
| `DIRECT_URL` | اتصال غير مُجمّع، مطلوب لـ `prisma migrate` (مثلًا على Supabase) |
| `NEXTAUTH_SECRET`, `NEXTAUTH_URL` | توقيع جلسات NextAuth ورابط التطبيق الأساسي |
| `FIREFLIES_API_KEY`, `FIREFLIES_WEBHOOK_SECRET` | تسجيل/تفريغ الاجتماعات + التحقق من توقيع الـ webhook |
| `GOOGLE_OAUTH_CLIENT_ID/SECRET/REFRESH_TOKEN` | Google Calendar API — بينشئ رابط Google Meet الحقيقي |
| `MS_TEAMS_TENANT_ID/CLIENT_ID/CLIENT_SECRET/ORGANIZER_ID` | روابط اجتماعات Microsoft Teams |
| `GEMINI_API_KEY`, `GEMINI_MODEL` (اختياري) | تنظيف/ترجمة/توصيات AI للتفريغ |
| `RESEND_API_KEY`, `EMAIL_FROM` | إيميلات إعادة تعيين كلمة المرور |
| `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN` | مراقبة الأخطاء (الـ DSN عام بالتصميم؛ الـ auth token سر حقيقي) |
| `CRON_SECRET` | السر المشترك عشان ميزة Cron Jobs بتاعة Hostinger تقدر تنادي `/api/cron/run-checks` |

تفاصيل إعداد كل تكامل (بما فيها الـ OAuth scopes المطلوبة والمشاكل الشائعة) موثّقة جوا `.env.example` نفسه وفي أول كل ملف `src/lib/*.ts` المرتبط.

## التشغيل محليًا

```bash
npm install
cp .env.example .env   # املأي القيم بتاعتك
npm run db:push        # أو: npm run db:migrate
npm run db:seed-admin   # بينشئ أول admin
npm run dev
```

سكريبتات تانية:

```bash
npm run build      # production build
npm run start       # تشغيل الـ production build
npm run lint        # ESLint
npm run test         # Jest
npm run db:studio    # Prisma Studio (متصفح لقاعدة البيانات)
```

## إعداد قاعدة البيانات

الـ schema بالكامل في `prisma/schema.prisma`، والتاريخ في `prisma/migrations/`. على قاعدة بيانات جديدة:

```bash
npm run db:migrate     # بيطبّق كل الـ migrations
npm run db:seed-admin   # بينشئ أول مستخدم ADMIN
```

> **ملحوظة مهمة:** عمل merge لأي pull request بيعيد نشر التطبيق على Hostinger بس — **مش** بيطبّق أي Prisma migration معلّقة. شغّلي `npx prisma migrate deploy` على قاعدة بيانات الـ production كخطوة منفصلة وواضحة.

## الاختبارات وCI

فيه test suite بـ Jest (اختبارات وحدة للـ permissions، lead scope، keyset pagination، login rate-limiting، حسابات أداء الـ marketing، parsing رفع بيانات tele-sales، تصدير xlsx، أحداث notifications — حوالي 70 test case عبر ملفات `src/lib/*.test.ts`). الملف `.github/workflows/ci.yml` بيشتغل مع كل push/PR على `main`: فحص TypeScript، ESLint، `npm run test`، وبناء `next build` كامل (خطوة البناء وحدها كشفت مشاكل حقيقية قبل كده، زي dependency بيتسحب بشكل غير مباشر عن طريق `exceljs` وكسر الـ production من غير ما يكسر الـ typecheck/lint/test).

```bash
npm run lint
npm run test
npm run build
```

## الـ Deployment

الـ production منشور على **Hostinger** (استضافة تطبيقات Node.js)، على الدومين `salescrm.kesraa.com`. استضافة Node.js بتاعة Hostinger دلوقتي بتنشر من ملف مضغوط (archive) مرفوع يدويًا، مش من git repo متصل — يعني النشر خطوة يدوية (بناء ثم رفع)، مش أوتوماتيك مع كل push. خطة Hostinger Business Web Hosting **مبتدعمش** عمليات خلفية دائمة (يعني ميزة زي Puppeteer/headless-Chrome هتحتاج VPS منفصل)، لكنها بتدعم **Cron Jobs** (hPanel → Advanced)، وده اللي بتشتغل بيه فحوصات المتابعة/الـ leads القديمة المجدولة (`CRON_SECRET` بيحمي `/api/cron/run-checks`).

## ملاحظات الأمان والخصوصية

- ملف `.env` وأي ملف فيه أسرار حقيقية محدش يعمله commit؛ `.env.example` بيوثّق أسماء المتغيّرات بس، بقيم placeholder.
- الـ webhook بتاع Fireflies (`/api/webhooks/meeting`) بيتحقق من توقيع HMAC الخاص بـ Fireflies نفسها (`FIREFLIES_WEBHOOK_SECRET`) قبل ما يصدّق أي payload — النظام القديم بالسر المشترك (`AI_WEBHOOK_SECRET`) أصبح deprecated وآمن إنه يتشال بعد التأكد إن التكامل الجديد شغال.
- `SENTRY_AUTH_TOKEN` سر حقيقي (رفع source maps وقت البناء)؛ `NEXT_PUBLIC_SENTRY_DSN` مش سر — ده عنوان إرسال أحداث متضمّن في كود المتصفح بالتصميم.
- `CRON_SECRET` هو الحاجة الوحيدة اللي واقفة بين `/api/cron/run-checks` وأي حد غير مسجّل دخول — اتعاملي معاه زي كلمة سر.

## المساهمة في الكود

النظام ده داخلي؛ لو عندك وصول للمساهمة:

1. اعملي branch وافتحي pull request على `main`.
2. `npm run lint` و`npm run test` لازم ينجحوا قبل الـ merge؛ الـ CI بيتأكد من ده أوتوماتيك.
3. لو التعديل بتاعك بيضيف Prisma migration جديدة، وضّحي أمر الـ migration بالظبط في وصف الـ PR — الـ merge بيعيد نشر التطبيق بس، مش بيطبّق أي migration.
4. محدش يعمل commit لسر حقيقي، حتى مؤقتًا، حتى في commit تجريبي (WIP).

## الـ License

ملكية خاصة وسرية — داخلية لكسرة. مفيش ملف license موجود دلوقتي؛ اعتبري الكود ده all-rights-reserved لحد ما يتضاف license صريح.
