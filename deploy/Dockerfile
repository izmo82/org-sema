# Organizasyon şeması: tek imaj. API (Fastify) derlenmiş web'i (web/dist) aynı kökenden, aynı başlıklarla
# (CSP, no-store) sunar. Komut: API (varsayılan), migration işi `node server/src/migrate.ts`, ilk yönetici
# `node server/src/cli/addAdmin.ts <e-posta> [ad soyad]` (docs/runbooks/kurulum.md).
# Node 22 tip ayıklama (type stripping) ile TypeScript derleme adımı gerekmez; sunucu .ts dosyaları doğrudan çalışır.
#
# Derleme (depo kökünden):   docker build -f deploy/Dockerfile -t org-sema:<sürüm> .
# Azure Container Apps (amd64): docker build --platform linux/amd64 -f deploy/Dockerfile -t <acr>.azurecr.io/org-sema:<sürüm> .
#
# Taban imaj sürümü ve özeti sabit (çok mimarili dizin özeti). Güncellerken ikisi birlikte değişir.
ARG NODE_IMAGE=node:22.23.4-alpine@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202

# ---------- 1. Web derlemesi (tüm bağımlılıklar; yalnız dist bir sonraki aşamaya geçer) ----------
FROM ${NODE_IMAGE} AS web-build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/cost/package.json packages/cost/
COPY packages/domain/package.json packages/domain/
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY web web
# Geliştirme sayfası (Harness) üretim paketinde olmamalı: varsa derleme durur.
RUN pnpm --filter ./web build && ! grep -rqi 'harness' web/dist

# ---------- 2. Sunucu üretim bağımlılıkları (yalnız @os/server ve çalışma alanı bağımlılıkları) ----------
FROM ${NODE_IMAGE} AS server-deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/cost/package.json packages/cost/
COPY packages/domain/package.json packages/domain/
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --prod --filter "@os/server..."

# ---------- 3. Çalışma imajı: root olmayan kullanıcı, salt okunur uygulama dosyaları ----------
FROM ${NODE_IMAGE} AS app
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4380 \
    WEB_DIST_DIR=/app/web/dist
COPY --from=server-deps /app/node_modules ./node_modules
COPY --from=server-deps /app/packages/cost/node_modules ./packages/cost/node_modules
COPY --from=server-deps /app/packages/domain/node_modules ./packages/domain/node_modules
COPY --from=server-deps /app/server/node_modules ./server/node_modules
COPY package.json pnpm-workspace.yaml ./
COPY packages/cost/package.json packages/cost/
COPY packages/cost/src packages/cost/src
COPY packages/domain/package.json packages/domain/
COPY packages/domain/src packages/domain/src
COPY server/package.json server/
COPY server/src server/src
COPY server/migrations server/migrations
COPY --from=web-build /app/web/dist web/dist
# Dosyalar root'a ait ve yalnız okunur; süreç `node` (uid 1000) kullanıcısıyla çalışır. Veri PostgreSQL'de. Fotoğraflar:
# Azure'da Blob (PHOTO_STORE=azure); tek sunucu kurulumunda kalıcı birim /data (PHOTO_STORE=local, DATA_DIR=/data,
# `-v org-sema-veri:/data`; docs/runbooks/sunucu-kurulumu.md). Klasör node kullanıcısına ait açılır (adlı birim sahipliği alır).
RUN mkdir -p /data && chown node:node /data && chmod 700 /data
USER node
EXPOSE 4380
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:4380/api/health || exit 1
CMD ["node", "server/src/main.ts"]
