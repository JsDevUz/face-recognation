# Face Guard — VPS production deployment

Bu qo‘llanma Ubuntu 24.04 LTS server, Docker Compose, host Nginx va bepul Let’s Encrypt TLS asosida yozilgan. Production arxitekturasi:

```text
Internet → Nginx HTTPS (:443) → web container (:8080 localhost)
                                  ├─ React static fayllar
                                  └─ /api → NestJS → PostgreSQL
                                                   → Vision (MediaPipe/DeepFace)
```

PostgreSQL, API va vision portlari internetga ochilmaydi. Faqat host Nginx `80/443` portlarda ishlaydi.

## 1. Server talablari

Tavsiya:

- Ubuntu 24.04 LTS, `amd64/x86_64`.
- Kamida 4 vCPU, 8 GB RAM, 50 GB SSD.
- Tavsiya etiladi: 8 vCPU, 16 GB RAM, 80 GB SSD.
- Swap: 4–8 GB. Vision build va model yuklash vaqtida foydali.
- Public IPv4 va domen, masalan `face.example.uz`.

GPU shart emas. Ushbu konfiguratsiya CPU-only PyTorch/TensorFlow ishlatadi. Bir serverda ko‘p parallel tekshiruv bo‘lsa, vision queue yoki alohida vision node kerak bo‘ladi.

## 2. DNS

Domen provayderida quyidagi record yarating:

```text
Type: A
Name: face
Value: VPS_PUBLIC_IP
TTL: 300
```

Tekshirish:

```bash
dig +short face.example.uz
```

Natija VPS IP bilan bir xil bo‘lishi kerak. TLS olishdan oldin DNS tarqalishini kuting.

## 3. Serverni tayyorlash

Root bilan doimiy ishlamang:

```bash
adduser deploy
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
```

Yangi terminalda `deploy` user bilan kiring. Paketlarni yangilang:

```bash
sudo apt update
sudo apt upgrade -y
sudo apt install -y ca-certificates curl git openssl nginx certbot python3-certbot-nginx ufw
```

Docker Engine’ni faqat rasmiy Docker repository orqali o‘rnating. Aktual buyruqlar: <https://docs.docker.com/engine/install/ubuntu/>.

O‘rnatilgach:

```bash
sudo usermod -aG docker deploy
newgrp docker
docker version
docker compose version
sudo systemctl enable --now docker
```

## 4. Firewall va SSH

Avval SSH’ga ruxsat bering, keyin firewall yoqing:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw enable
sudo ufw status
```

`5432`, `3001`, `8000`, `8080` portlarini public ochmang. Compose faqat `127.0.0.1:8080` ni hostga chiqaradi.

SSH’da key authentication ishlating. Key orqali kirish tekshirilgandan keyingina `/etc/ssh/sshd_config` ichida password login’ni o‘chiring:

```text
PasswordAuthentication no
PermitRootLogin no
```

So‘ng `sudo sshd -t && sudo systemctl reload ssh`.

## 5. Loyihani joylashtirish

Git repository bo‘lsa:

```bash
sudo mkdir -p /opt/faceguard
sudo chown deploy:deploy /opt/faceguard
git clone YOUR_REPOSITORY_URL /opt/faceguard
cd /opt/faceguard
```

Git bo‘lmasa, lokal kompyuterdan:

```bash
rsync -az --delete \
  --exclude node_modules --exclude .venv --exclude .env --exclude .env.production \
  ./ deploy@VPS_PUBLIC_IP:/opt/faceguard/
```

## 6. Production secret’lar

```bash
cd /opt/faceguard
cp .env.production.example .env.production
chmod 600 .env.production
```

Har bir secret uchun alohida qiymat yarating:

```bash
openssl rand -hex 32
```

`.env.production` misoli:

```dotenv
DOMAIN=face.example.uz
POSTGRES_PASSWORD=64_HEX_VALUE_1
JWT_SECRET=64_HEX_VALUE_2
ADMIN_API_KEY=64_HEX_VALUE_3
BIOMETRIC_ENCRYPTION_KEY=64_HEX_VALUE_4
FACE_MATCH_THRESHOLD=0.48
CHALLENGE_TTL_SECONDS=90
```

Muhim:

- `BIOMETRIC_ENCRYPTION_KEY` aynan 64 hexadecimal belgi bo‘lishi kerak.
- Secret’larni Git’ga commit qilmang.
- Encryption key yo‘qolsa, eski biometrik template’larni decrypt qilib bo‘lmaydi.
- `.env.production` nusxasini PostgreSQL backup’dan alohida, shifrlangan joyda saqlang.

## 7. Image build

```bash
cd /opt/faceguard
docker compose --env-file .env.production -f compose.prod.yml build
```

Birinchi build 10–30 daqiqa davom etishi va bir necha GB disk ishlatishi mumkin. Vision image CPU-only PyTorch, TensorFlow, anti-spoof va ArcFace model og‘irliklarini image ichiga yuklaydi.

Build tugagach diskni tekshiring:

```bash
docker system df
df -h
```

## 8. Database migration va start

Avval PostgreSQL va vision’ni ishga tushiring:

```bash
docker compose --env-file .env.production -f compose.prod.yml up -d postgres vision
docker compose --env-file .env.production -f compose.prod.yml ps
```

Vision healthy bo‘lishi 1–3 daqiqa olishi mumkin. Keyin migratsiya:

```bash
docker compose --env-file .env.production -f compose.prod.yml run --rm api \
  pnpm --filter @face-guard/api db:migrate
```

Barcha servislarni yoqing:

```bash
docker compose --env-file .env.production -f compose.prod.yml up -d
docker compose --env-file .env.production -f compose.prod.yml ps
```

Lokal host tekshiruvi:

```bash
curl -I http://127.0.0.1:8080
curl http://127.0.0.1:8080/api/health
```

## 9. Nginx reverse proxy

Config nusxalang va domenni almashtiring:

```bash
sudo cp deploy/nginx/faceguard.conf /etc/nginx/sites-available/faceguard
sudo sed -i 's/face\.example\.uz/YOUR_REAL_DOMAIN/g' /etc/nginx/sites-available/faceguard
sudo ln -s /etc/nginx/sites-available/faceguard /etc/nginx/sites-enabled/faceguard
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

HTTP tekshiruv:

```bash
curl -I http://YOUR_REAL_DOMAIN
```

## 10. HTTPS — Let’s Encrypt

Kamera API oddiy HTTP’da ishlamaydi; HTTPS production uchun majburiy.

```bash
sudo certbot --nginx -d YOUR_REAL_DOMAIN
sudo certbot renew --dry-run
systemctl status certbot.timer
```

Certbot Nginx konfiguratsiyasiga sertifikat yo‘llarini va HTTP → HTTPS redirect’ni qo‘shadi. HTTPS’dan keyin:

```bash
curl -I https://YOUR_REAL_DOMAIN
curl https://YOUR_REAL_DOMAIN/api/health
```

Brauzerda `https://YOUR_REAL_DOMAIN` ni oching va kamera permission bering.

## 11. Production smoke test

1. `/api/health` `{ "ok": true }` qaytaradi.
2. Admin key bilan test xodim yarating.
3. Enrollment’dagi barcha random action’larni bajaring.
4. Sahifani yoping, qayta oching va login qiling.
5. Noto‘g‘ri yuz login’dan o‘ta olmasligini tekshiring.
6. Telefon ekrani yoki printed photo bilan spoof test qiling.
7. `audit_logs` jadvalida muvaffaqiyatli va rad etilgan urinishlar borligini tekshiring.

Admin key’ni faqat HR/operator bilishi kerak. Uni chat, screenshot yoki frontend source code ichiga yozmang.

## 12. Loglar va diagnostika

Barcha loglar:

```bash
docker compose --env-file .env.production -f compose.prod.yml logs -f --tail=200
```

Alohida servis:

```bash
docker compose --env-file .env.production -f compose.prod.yml logs -f api
docker compose --env-file .env.production -f compose.prod.yml logs -f vision
docker compose --env-file .env.production -f compose.prod.yml logs -f postgres
```

So‘nggi verification sababi:

```bash
docker compose --env-file .env.production -f compose.prod.yml exec postgres \
  psql -U faceguard -d faceguard -c \
  "select created_at,event,success,reason,metadata from audit_logs order by created_at desc limit 20;"
```

## 13. Backup

Script’ni executable qiling:

```bash
chmod 700 deploy/backup.sh
./deploy/backup.sh
```

Backup `backups/faceguard-YYYYMMDDTHHMMSSZ.dump` ko‘rinishida yaratiladi va 14 kundan eski lokal dump’lar o‘chiriladi.

Har kuni 02:30 cron:

```bash
crontab -e
```

```cron
30 2 * * * /opt/faceguard/deploy/backup.sh >> /var/log/faceguard-backup.log 2>&1
```

Backup’ni boshqa server/object storage’ga shifrlab ko‘chiring. Faqat shu VPS diskida saqlangan backup server disk buzilganda yordam bermaydi.

## 14. Restore

Restore’dan oldin hozirgi bazani backup qiling. API’ni vaqtincha to‘xtating:

```bash
docker compose --env-file .env.production -f compose.prod.yml stop api
cat backups/faceguard-TIMESTAMP.dump | \
  docker compose --env-file .env.production -f compose.prod.yml exec -T postgres \
  pg_restore -U faceguard -d faceguard --clean --if-exists
docker compose --env-file .env.production -f compose.prod.yml start api
```

Restore’dan keyin aynan backup olingan paytdagi `BIOMETRIC_ENCRYPTION_KEY` kerak.

## 15. Avtomatik start

Docker servislarida `restart: unless-stopped` mavjud. Qo‘shimcha systemd boshqaruvi kerak bo‘lsa:

```bash
sudo cp deploy/systemd/faceguard.service /etc/systemd/system/faceguard.service
sudo systemctl daemon-reload
sudo systemctl enable --now faceguard
sudo systemctl status faceguard
```

## 16. Update

```bash
cd /opt/faceguard
./deploy/backup.sh
git pull --ff-only
docker compose --env-file .env.production -f compose.prod.yml build
docker compose --env-file .env.production -f compose.prod.yml run --rm api \
  pnpm --filter @face-guard/api db:migrate
docker compose --env-file .env.production -f compose.prod.yml up -d
docker compose --env-file .env.production -f compose.prod.yml ps
curl https://YOUR_REAL_DOMAIN/api/health
```

Rollback uchun oldingi Git tag/commit va backup bo‘lishi shart. Migration backward-compatible bo‘lmasa, faqat eski image’ga qaytish yetarli emas — database restore ham kerak bo‘lishi mumkin.

## 17. Monitoring

Kamida quyidagilarni kuzating:

- `https://DOMAIN/api/health` uptime.
- CPU/RAM: `docker stats`.
- Disk: `df -h`, `docker system df`.
- Container restart: `docker compose ... ps`.
- Backup script exit status va backup hajmi.
- Audit logdagi ketma-ket ko‘p rad etilgan urinishlar.
- TLS muddati: `certbot renew --dry-run`.

Docker log rotation uchun `/etc/docker/daemon.json`:

```json
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" }
}
```

Keyin `sudo systemctl restart docker`. Bu qisqa uzilish qiladi.

## 18. Xavfsizlik checklist

- Faqat `80/443/22` public.
- HTTPS va valid certificate majburiy.
- SSH key-only, root login o‘chiq.
- `.env.production` permission `600`.
- Admin enrollment faqat HR/VPN/ishonchli tarmoqdan.
- PostgreSQL va vision portlari public emas.
- Daily encrypted off-server backup.
- OS security update’lari muntazam.
- Xodimning biometrik consent’i, retention va deletion jarayoni yozma ravishda mavjud.
- Xodim ketganda `active=false`, biometrik template deletion/revocation workflow’i mavjud.
- Recovery usuli mavjud; biometrika yagona qayta tiklash mexanizmi bo‘lmasin.
- FAR/FRR threshold real xodimlar dataset’ida kalibrlanadi.

Ochiq kodli DeepFace/FasNet foydali PAD qatlamidir, ammo sertifikatlangan “aldab bo‘lmaydigan” yechim emas. Yuqori xavfli kirish uchun biometrikaga qo‘shimcha device-bound passkey yoki ikkinchi faktor qo‘shing.

## 19. Troubleshooting

### Kamera ochilmaydi

- URL `https://` ekanini tekshiring.
- Browser camera permission’ni tekshiring.
- `localhost` tashqarisida HTTP camera access bermaydi.

### CORS

- `.env.production` ichidagi `DOMAIN` aynan browser domeni bilan bir xil bo‘lsin.
- `WEB_ORIGIN` Compose’da `https://${DOMAIN}` bo‘lib yaratiladi.
- `www` va non-`www` ni aralashtirmang.

### 502 / Vision unavailable

```bash
docker compose --env-file .env.production -f compose.prod.yml ps vision
docker compose --env-file .env.production -f compose.prod.yml logs --tail=200 vision
```

### 413 Request Entity Too Large

Host va container Nginx’da `client_max_body_size 12m` bor. Host konfiguratsiyasi o‘zgargan bo‘lsa `sudo nginx -T` bilan tekshiring.

### Face verification failed

Audit query orqali `reason` ni ko‘ring. `face_not_clear`, `requested_action_not_detected`, `spoof_suspected` va `face_mismatch` turli muammolarni bildiradi.

### Migration xatosi

```bash
docker compose --env-file .env.production -f compose.prod.yml logs postgres
docker compose --env-file .env.production -f compose.prod.yml run --rm api \
  pnpm --filter @face-guard/api db:migrate
```

## Rasmiy manbalar

- Docker Engine Ubuntu: <https://docs.docker.com/engine/install/ubuntu/>
- Certbot: <https://certbot.eff.org/instructions>
- PostgreSQL backup/restore: <https://www.postgresql.org/docs/current/backup-dump.html>
- Nginx proxy: <https://nginx.org/en/docs/http/ngx_http_proxy_module.html>
