# Face Guard

React + NestJS + PostgreSQL/Drizzle asosidagi xodim biometrik autentifikatsiya starteri.

## Ishga tushirish

```bash
pnpm run setup
docker compose up -d
pnpm install
pnpm db:migrate
pnpm dev
```

Web: `http://localhost:5173`, API: `http://localhost:3001/api`.

## Muhim xavfsizlik chegarasi

Vision qatlami ham to‘liq lokal: MediaPipe harakatlarni, DeepFace/ArcFace embedding'ni va ochiq kodli anti-spoof model jonlilikni tekshiradi. Birinchi tekshiruvda model fayllari bir marta internetdan yuklanadi, keyin `vision-models` volume'da qoladi. Hech qanday pullik yoki tashqi inference API ishlatilmaydi.

Tizim bir martalik challenge, 90 soniyalik TTL, nonce hash, ketma-ket tasodifiy harakatlar, rate limit, audit izi va AES-256-GCM shifrlangan biometrik template'dan foydalanadi. Raw foto/video bazada saqlanmaydi.

## Production checklist

- HTTPS, HSTS va qat'iy CSP; kamera faqat secure context'da ishlaydi.
- Server-side passive liveness/PAD va virtual-camera/replay aniqlash.
- Enrollment paytida operator tasdig‘i yoki HR identifikatsiyasi.
- KMS/HSM orqali kalit boshqaruvi va template rotation/revocation.
- Redis'da distributed rate-limit va challenge state.
- Consent, retention/deletion siyosati va mahalliy biometrik qonunchilik tekshiruvi.
- FAR/FRR threshold'ni o‘z real dataset'ingizda kalibrlash; demographic bias testi.
- Biometrik login uchun recovery yo‘li va yuqori riskli amallar uchun ikkinchi faktor.

## Docker bo‘lmasa

PostgreSQL 16'ni lokal o‘rnating va `faceguard` bazasini yarating. Vision servis uchun Python 3.11 virtual environment ichida:

```bash
pip install -r services/vision/requirements.txt
uvicorn services.vision.app:app --host 0.0.0.0 --port 8000
```

So‘ng `.env` qiymatlarini to‘ldirib, `pnpm db:migrate && pnpm dev` buyrug‘ini bajaring. `JWT_SECRET`, `ADMIN_API_KEY` va `BIOMETRIC_ENCRYPTION_KEY` qiymatlari production'da secrets manager'da turishi kerak.

## VPS production deployment

Ubuntu VPS, Docker Compose, Nginx, HTTPS, backup/restore va update tartibi uchun [DEPLOYMENT.md](./DEPLOYMENT.md) faylini ko‘ring.
