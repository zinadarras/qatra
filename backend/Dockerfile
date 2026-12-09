# Build context: repository root (needs backend/ and supabase/migrations).
FROM node:22-alpine AS build
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend/tsconfig*.json ./
COPY backend/src ./src
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/backend/dist ./dist
COPY supabase/migrations /app/supabase/migrations
USER node
EXPOSE 8090
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/server.js"]
