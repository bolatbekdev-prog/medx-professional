# MedX Professional v2.0

**Vercel deployment (2026-11-14):** Production API endi Vercel **private Blob** ichida AES-256-GCM bilan shifrlangan SQLite snapshotini doimiy saqlaydi. Har bir so‘rovda umumiy versiya o‘qiladi, har bir yozishda ETag compare-and-swap ishlatiladi. Batafsil: [DURABLE_STORAGE.md](./DURABLE_STORAGE.md). Oldingi `/tmp` ma’lumotlari avtomatik ko‘chirilmaydi. Bu kichik yuklama uchun vaqtinchalik adapter; ko‘p klinikali production uchun PostgreSQL va qo‘shimcha xavfsizlik auditi tavsiya etiladi.


MedX — shifokor, bemor, laboratoriya, dorixona va administrator uchun **bitta serverga ulangan** tibbiy ma'lumot va retsept ish jarayoni. 2026-11-14 videodagi dizayn bo‘yicha noldan qayta qurilgan: asl Vercel URL va source kodga tegilmagan.

**Tibbiy mas'uliyat:** ushbu dasturda amaliy biznes ish oqimlari ishlaydi, lekin haqiqiy bemor ma'lumotlari va klinik muhitda foydalanish uchun mustaqil xavfsizlik, mahalliy qonunchilik, laboratoriya/klinika ruxsatlari, mutaxassislar verifikatsiyasi hamda klinik validatsiya shart. Bu yerda tibbiy sertifikat yoki muvofiqlik da'vo qilinmaydi.

## 1. Ishga tushirish — MacBook / Windows

**Node.js 22.13 yoki yangi** talab qilinadi. `npm install` talab qilinmaydi.

```bash
cd MedX_Professional_Product
cp .env.example .env
# .env faylini istagan matn muharririda to‘ldiring
node --env-file=.env server.mjs
```

Brauzerda `http://localhost:3000` oching. macOS’da `start.command` faylini ikki marta bosib ishga tushirish mumkin. Koddan QR-kod SVG yaratish uchun Python 3 va `qrcode` kerak (`python3 -m pip install qrcode`). Docker ishlatilsa, kutubxona avtomatik o‘rnatiladi.

**Sinov ma'lumotlari ixtiyoriy.** `.env.example` ichida `MEDX_SEED_DEMO=1` — faqat lokal sinov uchun besh xil sun'iy akkaunt kiritadi. Uni ishlab chiqarish muhiti uchun `0` qiling. Dastur haqiqiy foydalanuvchilar yaratadigan ma'lumotlarni SQLite bazasida saqlaydi.

Lokal sinov uchun kirish: `doctor@example.com`, `patient@example.com`, `lab@example.com`, `pharmacy@example.com`, `admin@example.com` — hammasining paroli `MedXdemo2026!`. Bular real saytga **hech qachon** chiqarilmasin.

## 2. AI: haqiqiy modelga ulash

`MedX AI` sidebar menyusida joylashgan. Ikki qatlam mavjud:

1. **Xavfsizlik signalizatsiyasi:** internetga chiqmasdan klinik kartadagi faol retsept, allergiya matni va antibiotikning laboratoriyada qayd etilgan S/I/R darajasini taqqoslaydi. Bu **qoidaga asoslangan tekshiruv, AI modeli emas**. Masalan, R belgisi bo‘lsa, shifokorga xabar beradi; dori/davolash buyurmaydi.
2. **Gemini API orqali generativ AI:** shifokor savoli va faqat anonimlashtirilgan natijalar haqida izoh beradi. Serverdagi `.env` ga `GEMINI_API_KEY=...` qo‘shib serverni qayta ishga tushiring. Kalit front-endga yuborilmaydi. `GEMINI_MODEL` ixtiyoriy; sukutda `gemini-3.8-flash`. Modelning sizning API kalitingizdagi mavjudligini Google AI Studio orqali tekshiring. Alternativ `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL` ham qo‘llab-quvvatlanadi.

**Shaxsiy ma'lumotlarni himoyalash:** generativ AI so‘roviga bemor ismi, ID, telefon, email, klinika nomi, shifokor ismi yoki matnli kasallik tarixi yuborilmaydi. Bemor savolini yozishda qo‘shimcha shaxsiy ma'lumot kiritmang. Model faqat foydalanuvchi har bir so‘rovda rozilik belgilaganida chaqiriladi. Model javoblari retseptni avtomatik o‘zgartirmaydi. Real klinik loyihada tashqi AI provayderiga ma'lumot yuborishdan oldin tashkilotning ma'lumotlarni qayta ishlash siyosati va tegishli qonunchilikni tekshiring.

Kalit bo‘lmasa `AI modeli sozlanmagan` deb ko‘rsatiladi; tizim hech qachon sun'iy AI javobini haqiqiy deb ko‘rsatmaydi. AI API xatolarsa, tushunarli xato matni qaytadi.

## 3. Video asosida modullar

- **Shifokor:** bemor qidirish/qo‘shish/tahrirlash, testlar, yangi retsept, QR-kod, retseptni bekor qilish, CSV eksport, statistik ko‘rsatkichlar.
- **Bemor:** o‘z laboratoriya natijalari va retseptlarini ko‘radi, dori eslatmasini *qabul qildim / o‘tkazdim* deb belgilaydi.
- **Laboratoriya:** bemor, test, namuna, bakteriya, bir nechta antibiotik, MIC va S/I/R natijalarini serverda tranzaksion saqlash, hisobotlar va statistika.
- **Dorixona:** retsept kod/QR tekshiruvi, kamera skaneri (mos brauzerda), ogohlantirish, dori berishni bazaga yozish, inventarning avtomatik kamayishi, inventar yaratish/tahrirlash/o‘chirish, statistika.
- **Administrator:** mutaxassis hisobini yaratish, foydalanuvchilar, kuzatuv, audit.
- **MedX AI:** lokal signalizatsiya va konfiguratsiya qilinsa real generativ AI sharhi.

**Xavfsizlik:** scrypt parol xeshi, HttpOnly cookie sessiyasi, server-side RBAC, audit, CSRF header/origin nazorati, login urinishlariga cheklov, parametrli SQL, retseptni ikki marta berishni bloklash, qoldiqni tranzaksiya bilan kamaytirish. Ochiq professional (shifokor/lab/dorixona) self-register o‘chirilgan — ular faqat admin tomonidan yaratiladi.

## 4. Sinov

```bash
npm test
```

Avtomatlashtirilgan integratsion tekshiruvlar login, rollar, ma'lumotlar maxfiyligi, bemor-retsept-dorixona-inventar oqimi, laboratoriya ma'lumotlarini saqlash, audit, AI ruxsatlari va klinik qoidalarga asoslangan xavfsizlik signallarini tekshiradi.

## 5. Docker / server

**Docker Compose** doimiy `/data/medx.sqlite` bazasi uchun volume yaratadi, demo ma'lumotlarni o‘chiradi. Haqiqiy ma'lumotlarni internetga chiqarishdan oldin HTTPS reverse proxy, offsite backup, monitoring va tashkilot ruxsatlari zarur. `.env` ga `MEDX_ADMIN_EMAIL` va uzun `MEDX_ADMIN_PASSWORD` kiriting, so‘ng:

```bash
docker compose up --build -d
```

Loyiha `127.0.0.1:3000` da ishlaydi. HTTPS/Nginx/Caddy orqali ochish tavsiya etiladi. Node + SQLite bir instansiyali hostda ishlaydi. Vercel uchun maxsus shifrlangan private Blob adapter hozir ishlatilmoqda; ishlab chiqarish miqyosida PostgreSQL'ga o'tish tavsiya etiladi. `MEDX_ADMIN_PASSWORD` faqat birinchi bo‘sh bazani yaratishda ishlatiladi.

## 6. Klinik production oldidan qilinishi shart

1. **Huquq va identifikatsiya:** professional litsenziyalarni tekshirish, tashkilotlararo ma'lumot chegarasi, bemor shaxsini/roziligini tasdiqlash, bemor kartasini o‘z hisobiga bog‘lash, audit log retention.
2. **Axborot xavfsizligi:** professional pentest, TLS, device/session management, MFA, password recovery, email verification, backup/restore drill, avtomatik patching, credential rotation, incident response.
3. **Ma'lumotlar bazasi:** ko‘p tashkilotli deployment uchun Postgres, row-level tenant isolation, migratsiya va secure offsite backup; SQLite hozir single-node ishlatish uchun.
4. **Klinik validatsiya:** CLSI/EUCAST breakpoint ma'lumotlari litsenziyasi/yangilanishi, terapiya qoidalarini mutaxassis baholashi, regulator talablarini bajarish, AI model tibbiy QA va monitoring.
5. **Operatsion bog‘lanishlar:** haqiqiy SMS/email bildirishnomalari, laboratoriya axborot tizimi integratsiyalari, dorixona inventar sinxronizatsiyasi, klinik rol verifikatsiyasi.

**Hozirgi natija:** real serverda ishlaydigan, kodini o‘zgartirish va sinash mumkin bo‘lgan mahsulot bazasi. **Tibbiy amaliyotga sertifikatlangan production mahsulot** ekanini da'vo qilmaydi. 2026-yilgi video asosidagi batafsil audit `VIDEO_AUDIT.md` faylida.