# StellCodex bağımlılık envanteri

Bu dosya repodaki tanımlardan üretilir. Kurulu veya çalışan bileşenleri doğrulamaz.
İşlevler, arıza sınırları ve çalışma durumu: [Sistem envanteri](SISTEM-ENVANTERI.md).

## Web

- Node.js aralığı: `>=20.18.0 <23`
- Çözülmüş paket kayıtları: 558
- `frontend/package-lock.json` SHA-256: `ed00a987a0659e2f3a54f1a93f2b9efacf1c7f226646394bf0dfebf9d4459188`

### Çalışma zamanı

- `@prisma/client`: `^6.19.2` (kilitli: `6.19.2`)
- `@react-three/drei`: `^10.7.7` (kilitli: `10.7.7`)
- `@react-three/fiber`: `^9.5.0` (kilitli: `9.5.0`)
- `clsx`: `^2.1.1` (kilitli: `2.1.1`)
- `nanoid`: `^5.1.6` (kilitli: `5.1.7`)
- `next`: `16.1.6` (kilitli: `16.1.6`)
- `next-auth`: `^4.24.7` (kilitli: `4.24.13`)
- `react`: `19.2.3` (kilitli: `19.2.3`)
- `react-dom`: `19.2.3` (kilitli: `19.2.3`)
- `tailwind-merge`: `^3.4.0` (kilitli: `3.5.0`)
- `three`: `^0.182.0` (kilitli: `0.182.0`)
- `zod`: `^4.3.6` (kilitli: `4.3.6`)
- `zustand`: `^5.0.10` (kilitli: `5.0.12`)

### Derleme ve test

- `@tailwindcss/postcss`: `^4.1.18` (kilitli: `4.2.2`)
- `@types/node`: `^20` (kilitli: `20.19.37`)
- `@types/react`: `^19` (kilitli: `19.2.14`)
- `@types/react-dom`: `^19` (kilitli: `19.2.3`)
- `@types/three`: `^0.182.0` (kilitli: `0.182.0`)
- `autoprefixer`: `^10.4.24` (kilitli: `10.4.27`)
- `eslint`: `^9` (kilitli: `9.39.4`)
- `eslint-config-next`: `16.1.6` (kilitli: `16.1.6`)
- `postcss`: `^8.5.6` (kilitli: `8.5.8`)
- `prisma`: `^6.19.2` (kilitli: `6.19.2`)
- `tailwindcss`: `^4.1.18` (kilitli: `4.2.2`)
- `ts-node`: `^10.9.2` (kilitli: `10.9.2`)
- `tsconfig-paths`: `^4.2.0` (kilitli: `4.2.0`)
- `typescript`: `^5` (kilitli: `5.9.3`)

## Python: `backend/requirements.txt`

- `fastapi==0.110.0`
- `pydantic==2.6.4`
- `pydantic-settings==2.2.1`
- `uvicorn[standard]==0.27.1`
- `SQLAlchemy==2.0.27`
- `alembic==1.13.1`
- `psycopg2-binary==2.9.9`
- `python-multipart==0.0.9`
- `python-jose[cryptography]==3.3.0`
- `email-validator==2.1.1`
- `boto3==1.34.34`
- `redis==5.0.1`
- `bcrypt==4.1.3`
- `rq==1.15.1`
- `ezdxf==1.3.0`
- `requests==2.31.0`
- `structlog==24.1.0`

## Python: `requirements-worker.txt`

- `requests>=2.31.0,<3`

## Konteyner tanımları

- `frontend/Dockerfile` SHA-256: `3974e4ae0479fdb9315d5d51a9da56cb57a5a716f134e72917dbc58ba72557ce`
  - `FROM node:20-bookworm-slim AS builder`
  - `FROM node:20-bookworm-slim`
- `backend/Dockerfile` SHA-256: `713366c20a5ce61bebf5170668362316337784e3d2de65f797420f511cd6c7a4`
  - `FROM python:3.11.9-slim`
- `backend/Dockerfile.backend` SHA-256: `e8489d82b829dc177b88e7b7b24de64a3ea3f65b3f785a268734a3235ba4a15b`
  - `FROM python:3.11.9-slim`
- `backend/Dockerfile.worker` SHA-256: `eaf6b0fdd698f4ee5187387035fa59a8789f9b162ee9f08c8b15dd9001492e1e`
  - `FROM python:3.11-slim`
  - `ENV BLENDER_VERSION=4.5.6`
  - `ENV FREECAD_VERSION=1.0.2`

## İş akışları

- `.github/workflows/auto-backup.yml` SHA-256: `b18918ec912078c6dbf741a5037f36bd8616ae84cb94974453fac7c106cd1f27`
- `.github/workflows/ghcr-backend.yml` SHA-256: `bfeec1db7f28ed63fae88ee3b07e8fb04fcdddc390dade9adc3afe5a54b5742c`
- `.github/workflows/protected-release-gates.yml` SHA-256: `ffc466da7c6cd930ebb1634239117134648c898a76e30d65289123894cd6c356`
- `.github/workflows/stell-worker.yml` SHA-256: `2c317d2094c6c0b153ec69a30794911d6eadd194e660b110e501ba9528d2cdcd`
