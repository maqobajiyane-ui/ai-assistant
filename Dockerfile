FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public
RUN mkdir -p data && chown node:node data
USER node
ENV DB_PATH=/app/data/firstreply.sqlite
EXPOSE 3000
CMD ["node","src/index.js"]
