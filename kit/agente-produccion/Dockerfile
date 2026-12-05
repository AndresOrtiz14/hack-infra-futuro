# Imagen única para local, Dokploy, Railway o Render. Corre como usuario sin privilegios.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY prompts ./prompts
COPY fixtures ./fixtures
RUN mkdir -p registros && chown node:node registros
USER node
EXPOSE 8787
# La plataforma reinicia el contenedor si /salud deja de responder.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||8787)+'/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx", "tsx", "src/servidor.ts"]
