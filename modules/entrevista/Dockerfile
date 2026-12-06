# Antesala · asistente financiero de voz (modules/entrevista), para Dokploy.
# Contexto del build: la raíz del repo. Trae lo que usa: los adaptadores (modules/senales), el analista
# (modules/analista) y el modelo de riesgo de Marco (modules/riesgo, Python solo con la biblioteca estándar).
# Siempre la panadería ficticia con respaldo grabado: la prueba privada no se despliega (DESPLIEGUE la apaga).
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production USE_MOCKS=1 MODO_CLAUDE=grabado DESPLIEGUE=dokploy PUERTO=8790

COPY modules/riesgo ./modules/riesgo
COPY modules/senales ./modules/senales
COPY modules/analista/package.json modules/analista/package-lock.json ./modules/analista/
RUN cd modules/analista && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY modules/analista ./modules/analista
COPY modules/entrevista/package.json modules/entrevista/package-lock.json ./modules/entrevista/
RUN cd modules/entrevista && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY modules/entrevista ./modules/entrevista

WORKDIR /app/modules/entrevista
USER node
EXPOSE 8790
# Dokploy reinicia el contenedor si /salud deja de responder.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PUERTO||8790)+'/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--experimental-strip-types", "--no-warnings", "src/servidor.ts"]
