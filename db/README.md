# MedX SQLite ma’lumotlar bazasi

MedX serveri (`server-legacy.mjs`) **SQLite 3** dan foydalanadi:
- **Lokal ishlatish:** `data/medx.sqlite` faylida saqlanadi (`data/*` `.gitignore` ga kiritilgan, shuning uchun maxfiy ma’lumotlar GitHub’ga ketmaydi).
- **Vercel production:** har bir so‘rovda AES-256-GCM bilan shifrlangan SQLite snapshot **Vercel private Blob** (`medx/v1/database.sqlite.aesgcm`) ichida doimiy saqlanadi.

## Jadvallar (`db/schema.sql`)
- `users` — barcha foydalanuvchilar (`doctor`, `patient`, `lab`, `pharmacy`, boshqaruv)
- `patients` — bemor kartalari, allergiyalar, kasallik tarixi
- `lab_tests` — laboratoriya tahlillari
- `sensitivities` — antibiotiklarga sezgirlik (`S`/`I`/`R`) va MIC qiymatlari
- `prescriptions` — elektron retseptlar va QR kodlari
- `inventory` — dorixona ombori / zaxirasi
- `dispenses` — dorixonadan berilgan retseptlar tarixi
- `reminders` — bemor uchun dori eslatmalari (`taken_at`, `skipped_at`)
- `sessions` — xavfsiz sessiya token xeshlari
- `audit` — tizimdagi barcha muhim harakatlar jurnali

## Lokal SQLite bazasini yaratish / qayta tiklash
```bash
mkdir -p data
sqlite3 data/medx.sqlite < db/schema.sql
sqlite3 data/medx.sqlite ".tables"
```
