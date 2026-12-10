FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node src ./src
COPY --chown=node:node app ./app
COPY --chown=node:node next.config.mjs ./
RUN mkdir -p data .next && chown -R node:node data .next
USER node
ENV DB_PATH=/app/data/firstreply.sqlite
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build
EXPOSE 3000
CMD ["node","src/index.js"]
