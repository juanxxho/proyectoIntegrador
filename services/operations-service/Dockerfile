FROM node:24-slim AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY services/operations-service/package.json services/operations-service/
RUN npm install --workspace=@ifn/shared --workspace=@ifn/operations-service
COPY packages/shared packages/shared
COPY services/operations-service services/operations-service
RUN npm run build --workspace=@ifn/shared && npm run build --workspace=@ifn/operations-service

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/operations-service/package.json ./services/operations-service/
COPY --from=builder /app/services/operations-service/dist ./services/operations-service/dist
COPY --from=builder /app/services/operations-service/migrations ./services/operations-service/migrations
USER node
EXPOSE 4002
CMD ["node", "services/operations-service/dist/index.js"]
