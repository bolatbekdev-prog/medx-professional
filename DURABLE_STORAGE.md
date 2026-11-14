# MedX — doimiy ma’lumot saqlash

## 2026-11-14 tuzatish

Avvalgi Vercel deployment \`/tmp/medx.sqlite\` fayliga yozardi. Har bir Vercel Function instansiyasining /tmp xotirasi mustaqil va vaqtinchalik; telefon orqali ro‘yxatdan o‘tgan bemor admin panelda ko‘rinmasligi mumkin edi.

Endi production’da \`api/index.mjs\` har bir API so‘rovida Vercel **private Blob** ichidagi markaziy SQLite snapshotini o‘qiydi; yozuvchi so‘rovni esa **snapshot doimiy saqlangandan keyingina** muvaffaqiyatli yakunlaydi. Dizayn va frontend fayllari o‘zgartirilmagan.

### Maxfiylik va yozuvlar to‘qnashuvi

- Private Blob saqlash: \`medx-private-persistence\` (fra1).
- SQLite snapshoti server tomonda AES-256-GCM bilan shifrlanadi (\`MEDX_STORAGE_KEY\`).
- \`get(..., useCache:false)\` yangilangan ma’lumotni keshdan chetlab o‘qiydi.
- \`ifMatch\` va HEAD ETag bir vaqtning o‘zida ikki qurilma yozayotganida oldingi versiyani bilmasdan bosib yuborishni bloklaydi. So‘rov so‘nggi versiyaga qayta qo‘llanadi (5 urinishgacha).
- Shu Vercel Function instansiyasi ichidagi parallel so‘rovlar navbatga qo‘yiladi.
- Server 5xx yoki Blob xatosida amaliyot saqlandi deb da’vo qilmaydi.

### Vercel Production muhit o‘zgaruvchilari

\`BLOB_READ_WRITE_TOKEN\` — Blob integratsiyasi avtomatik yaratadi.

\`MEDX_STORAGE_KEY\` — 32+ belgili mustaqil uzun maxfiy kalit. Uni **hech qachon yo‘qotmang yoki shunchaki almashtirmang**: avvalgi shifrlangan faylni ochib bo‘lmasligi mumkin. GitHub va front-endga chiqarmang.

\`MEDX_ADMIN_EMAIL\`, \`MEDX_ADMIN_PASSWORD\` — faqat dastlabki bo‘sh bazada admin yaratish uchun; qiymatlari faqat Vercel secret muhitida turadi.

\`GEMINI_API_KEY\` — generativ AI uchun alohida ixtiyoriy sozlama; hozircha o‘rnatilmagan bo‘lsa, AI disabled.

### Oldingi /tmp ma’lumotlari

Oldingi vaqtinchalik instansiyalardagi bemorlar, testlar va retseptlar yangi markaziy faylga avtomatik ko‘chmaydi. Ularga kirish ham kafolatlanmagan. Iloji bo‘lsa, eski ma’lumotlarni avval saqlangan fayl/eksportdan qayta import qiling; eski yozuvlarni tikladik deb da’vo qilmang. Yangi ma’lumotlar esa shu sanadan keyin umumiy Blob snapshotga yoziladi. Avvalgi sessiyalar yangi baza bilan mos kelmasligi mumkin — qayta login qiling.

### Cheklovlar

Bu mavjud Node.js + SQLite mantiqini o‘zgartirmasdan ishlatish uchun **kichik hajmli pilotga mos vaqtinchalik durable adapter**. Ma’lumotlar har yozishda *butun fayl* sifatida shifrlanib yoziladi va yuklama bilan xarajat oshadi. Serverless disk yoki Blob bitta haqiqiy ko‘p-foydalanuvchili SQL bazasining o‘rnini to‘liq bosa olmaydi. Ko‘p klinika, katta hajm va haqiqiy bemor ma’lumotlari uchun Neon/PostgreSQL, zaxira nusxalar, monitoring, mustaqil xavfsizlik auditi, bemor huquqiy roziligi va normativ talablar zarur.

### Sinov

- \`GET /api/health\` — 200
- \`POST /api/logout\` (sessiyasiz, bo‘sh JSON) — 200, ETag bilan snapshot yozildi; ikki marta ketma-ket 200
- \`GET /api/health\` — yangilangan snapshot o‘qildi, 200
- Lokal test: admin login → bemor ro‘yxatdan o‘tishi → admin foydalanuvchilar ro‘yxatida bemorning paydo bo‘lishi → bemor login; CAS to‘qnashuvi va shifrlash tekshirildi

Har qanday real bemor kartalarini kiritishdan oldin alohida xavfsizlik va klinik muvofiqlik tekshiruvi o‘tkazing.
