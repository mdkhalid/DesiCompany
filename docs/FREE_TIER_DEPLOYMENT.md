# Free-Tier Production Deployment (Docker)

Single-host, Docker Compose deployment for testing on a free tier, with a clear path to paid/scalable later.

## 0. What runs where

- **Backend + Postgres + Redis**: one Docker Compose stack on a free VM (Oracle Cloud Always Free recommended) or any Docker-capable VPS.
- **Admin web**: static build on Vercel/Netlify (free) or served by Nginx on the same VM.
- **Mobile app**: built locally with the production API URL.

## 1. Local verification (run before deploying)

> **Note:** if `npm run build` says `nest: not found` (or `tsc: not found`), your npm
> config has `omit=dev` set — install dev tools with `npm ci --include=dev`.

```bash
# Backend
cd backendapi
npm ci
npm run lint
npm run build
npm test

# Admin web
cd ../adminweb
npm ci
npm run lint
npm run test
npm run build

# Mobile
cd ../frontendapp
flutter pub get
flutter analyze
flutter test
```

## 2. Prepare production environment

1. Copy `backendapi/.env.example` to `backendapi/.env`.
2. Generate secrets:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # JWT_SECRET
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # JWT_REFRESH_SECRET
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # PAYMENT_GATEWAY_ENCRYPTION_KEY
   node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"   # DB_PASSWORD
   ```
3. Set production values in `backendapi/.env`:
   - `NODE_ENV=production`
   - `OTP_MOCK=false` and real Twilio credentials
   - `DB_PASSWORD=<strong-password>` (must match compose)
   - `REDIS_REQUIRED=true`
   - `DB_SYNCHRONIZE=false`
   - `STORAGE_PROVIDER=s3` (or `local` for testing) with S3/R2 credentials
   - `CORS_ALLOWED_ORIGINS=https://your-admin-domain,https://your-api-domain`
   - `LOG_LEVEL=info`
   - `METRICS_TOKEN=<random-token>`
4. Create root `.env` (used by compose) with at least:
   ```env
   DB_USERNAME=desicompany
   DB_PASSWORD=<same-as-above>
   DB_NAME=desicompany
   DB_PORT=5432
   REDIS_PORT=6379
   PORT=3000
   ```
5. Validate compose config:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env config
   ```

## 3. Free-tier host setup (Oracle Cloud Always Free)

1. Create an Always Free VM (Ubuntu 22.04, Ampere A1 or AMD).
2. SSH in and install Docker:
   ```bash
   sudo apt update
   sudo apt install -y docker.io docker-compose-plugin
   sudo usermod -aG docker $USER
   newgrp docker
   ```
3. Open firewall ports 80, 443, 3000 (or put behind a reverse proxy on 80/443).
4. Clone the repo:
   ```bash
   git clone <your-repo-url> DesiCompany
   cd DesiCompany
   ```

## 4. Deploy the stack

```bash
# Build and start everything
docker compose -f docker-compose.prod.yml --env-file .env up -d --build

# Check status
docker compose -f docker-compose.prod.yml ps

# Health check
curl http://localhost:3000/api/v1/health/live
```

Expected: `{"status":"alive"}`.

## 5. Database migrations and seed

```bash
# Run migrations against the running Postgres
# (prod scripts run the compiled JS — the container has no ts-node)
docker compose -f docker-compose.prod.yml exec backend npm run migration:run:prod

# Seed sample data — dev/testing only. The script refuses to run when
# NODE_ENV=production unless ALLOW_DANGEROUS_SEED=true.
docker compose -f docker-compose.prod.yml exec \
  -e ALLOW_DANGEROUS_SEED=true backend npm run seed:prod
```

## 6. Admin web deploy (free static host)

```bash
cd adminweb
npm ci
npm run build
```

- Upload `adminweb/dist/` to Vercel/Netlify, or copy to the VM and serve with Nginx.
- Set `VITE_API_BASE=/api/v1` and point the API base to your backend URL.

## 7. Mobile build

```bash
cd frontendapp
flutter clean
flutter pub get
flutter build apk --release --dart-define=API_BASE_URL=https://your-api-domain/api/v1
# or appbundle for Play Store
flutter build appbundle --release --dart-define=API_BASE_URL=https://your-api-domain/api/v1
```

## 8. Final verification checklist

- [ ] `https://your-api-domain/api/v1/health/live` returns `{"status":"alive"}`
- [ ] `https://your-api-domain/api/v1/health/ready` returns `{"status":"ready"}`
- [ ] Backend container restarts automatically (`restart: always`)
- [ ] Postgres and Redis volumes persist across restarts
- [ ] Admin dashboard loads and login works (OTP via Twilio)
- [ ] Mobile app installs and reaches the backend

## 9. Scaling path (free -> paid)

- **Now (free)**: single VM, single backend container, managed-ish Postgres/Redis in Docker.
- **Next (paid)**: move Postgres to a managed DB (RDS/Supabase), Redis to managed cache, run 2+ backend replicas behind a load balancer, add a CDN for admin web and uploads.
- **Later**: add autoscaling, monitoring/alerts, and CI/CD (GitHub Actions) for automated deploys.

## Useful commands

```bash
# Logs
docker compose -f docker-compose.prod.yml logs -f backend

# Restart backend only
docker compose -f docker-compose.prod.yml restart backend

# Stop everything
docker compose -f docker-compose.prod.yml down

# Rebuild after code changes
docker compose -f docker-compose.prod.yml up -d --build backend
```