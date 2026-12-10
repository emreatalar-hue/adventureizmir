# Adventure İzmir – Easypanel için tek konteyner (bağımlılık yok)
FROM node:22-alpine
# Bellek: konteyner Easypanel'de 1024 MB ile sınırlıdır. Node yığını 640 MB'ta tutulur (kalan pay tamponlar,
# sıkıştırma ve güncelleyici için); üyelik verisi 100 MB'ı geçerse yeni yazımlar reddedilir (sunucu çökmesin).
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/var TZ=Europe/Istanbul NODE_OPTIONS=--max-old-space-size=640 UYELIK_MAX_MB=100
RUN apk add --no-cache tzdata
WORKDIR /app
COPY package.json server.js ./
COPY updater ./updater
COPY api ./api
COPY public ./public
RUN mkdir -p /app/var && chown -R node:node /app/var
USER node
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/healthz" || exit 1
CMD ["node", "server.js"]
