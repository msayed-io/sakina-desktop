# سَكِينَة — Sakeenah

سَكِينَة تطبيق إسلامي يعمل على الويب وWindows Desktop عبر Tauri 2، مع مصادقة Supabase، تخزين جلسات محلي آمن، ووظائف Sakeenah AI محمية عبر Supabase Edge Functions.

## التشغيل المحلي

يتطلب المشروع Node.js وnpm.

```bash
npm install
npm run dev
```

ضع إعدادات العميل العامة في `.env.local`، مع إبقاء الملف خارج Git:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_public_key
```

لا تضع `GEMINI_API_KEY` في متغير يبدأ بـ `VITE_`، ولا داخل الموقع أو APK. وظيفة Edge Function تقرأه من Supabase Secrets فقط.

## Sakeenah AI على Supabase

توجد وظيفتان محميتان في `supabase/functions`:

- `sakeenah-ai`: محادثة Sakeenah AI، وتدعم الاستجابة العادية وSSE streaming.
- `quran-reflection`: التأمل القرآني، ويعيد `{ reflection: string }`.

كل وظيفة تتطلب JWT صالحًا، وتتحقق من حجم المدخلات، وتطبق حد الاستخدام، وتستخدم CORS مقيدًا، ولا تسجل Tokens أو محتوى المستخدم. الـ prompts العربية، النموذج، الحرارة، fallback، وعقد SSE محفوظة كما كانت في خادم Express السابق.

يجب حفظ المفتاح السري في:

```text
Supabase Dashboard → Edge Functions → Secrets
GEMINI_API_KEY=<server-only Gemini key>
```

عنوان الوظائف الإنتاجي هو:

```text
https://<project-ref>.supabase.co/functions/v1/sakeenah-ai
https://<project-ref>.supabase.co/functions/v1/quran-reflection
```

الواجهة تستدعي الوظائف مباشرة عبر Supabase؛ لذلك لا تحتاج وظيفة AI إلى `VITE_API_BASE_URL` أو خادم Express خارجي. خادم Express القديم محفوظ مؤقتًا كمسار rollback ولا تستخدمه الواجهة الحالية.

## Vercel

هذا المستودع يحتوي على صفحة Vercel مستقلة لخدمة OAuth الخاصة بنسخة Sakina Desktop.
لتجنب كشف نسخة الويب على نطاق OAuth، يجب إنشاء مشروع Vercel منفصل لهذا الغرض
ويكون **Root Directory = `public/desktop-auth`**. عندها تُخدم صفحة
`desktop-oauth-callback.html` والخطوط اللازمة فقط، بينما تبقى Tauri/Rust ومثبتات
Windows في GitHub Actions ولا تُنشر كخدمة Rust داخل Vercel.

في مشروع Vercel الخاص بصفحة callback استخدم الإعدادات التالية:

```text
Root Directory: public/desktop-auth
Framework Preset: Other
Build Command: اتركه فارغًا
Output Directory: اتركه فارغًا
Install Command: اتركه فارغًا
```

لا يحتاج مشروع callback إلى متغيرات بيئة؛ فهو صفحة HTML ثابتة لا تتصل بـSupabase
ولا تستقبل أو تخزن جلسات المستخدم. أما إذا أُريد نشر نسخة الويب لاحقًا في مشروع
منفصل، فتضاف له المتغيرات العامة التالية ثم يُعاد بناء Production Deployment:

```text
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_public_key
VITE_DESKTOP_OAUTH_REDIRECT_URI=https://your-desktop-project.vercel.app/desktop-oauth-callback.html
```

بعد إنشاء نطاق Desktop الفعلي، يكون عنوان OAuth هو
`https://<desktop-callback-domain>/desktop-oauth-callback.html`. يُضاف العنوان نفسه فقط إلى Supabase Auth Redirect URLs،
ثم يُحفظ كمتغير Repository/Environment باسم `DESKTOP_OAUTH_REDIRECT_URI` في GitHub
حتى تستخدمه نسخة Windows أثناء البناء. لا تضع نطاق Android أو Sakina Pro هنا.

لا تضف `GEMINI_API_KEY` أو `GOOGLE_CLIENT_SECRET` أو `SUPABASE_SERVICE_ROLE_KEY` إلى Vercel.

## سطح المكتب Windows

يُبنى التطبيق عبر Tauri 2 على Windows وينتج مثبت NSIS وMSI. تُحفظ مفاتيح توقيع التحديثات داخل أسرار GitHub Actions ولا تُضمّن في المستودع.

## قاعدة البيانات والأمان

ترحيلات `supabase/migrations` تنشئ ملفات profiles وRLS وتخزين rate limit خاص بوظائف AI. لا يتم منح المستخدمين وصولًا إلى جداول rate limit الداخلية أو وظائفها الخاصة.

يجب تفعيل **Leaked Password Protection** من إعدادات Supabase Auth → Password Security حتى يمنع Supabase استخدام كلمات المرور التي ظهرت في تسريبات معروفة.

## اختبارات أساسية

```bash
npm run build
git diff --check
```

قبل التسليم يجب التحقق من أن الطلبات غير الموثقة إلى الوظيفتين تعيد `401`، وأن Origin غير المسموح به يعيد `403`، وأن متغيرات الأسرار لا تظهر في Vercel bundle أو APK.
