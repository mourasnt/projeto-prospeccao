FROM node:24-alpine

ENV NODE_ENV=production \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning \
    PORT=8080 \
    DATA_DIR=/data

WORKDIR /app

COPY package.json build.mjs profile-patch.mjs ./
COPY worker ./worker
COPY assets ./assets
COPY drizzle ./drizzle
COPY .openai ./.openai
COPY host ./host
COPY server.mjs create-admin.mjs ./

RUN node build.mjs \
 && mkdir -p /data \
 && chown -R node:node /data

USER node
EXPOSE 8080
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.mjs"]
