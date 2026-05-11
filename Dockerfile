FROM node:20-bookworm-slim

WORKDIR /app

COPY backend/package.json /app/backend/package.json

RUN cd /app/backend && npm install

COPY backend /app/backend
COPY extension /app/extension
COPY shared /app/shared
COPY assets /app/assets

WORKDIR /app/backend

ENV NODE_ENV=production

CMD ["npm", "start"]
