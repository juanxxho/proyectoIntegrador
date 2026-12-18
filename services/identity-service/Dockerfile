FROM node:24-slim AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY services/identity-service/package.json services/identity-service/
RUN npm install --workspace=@ifn/shared --workspace=@ifn/identity-service
COPY packages/shared packages/shared
COPY services/identity-service services/identity-service
RUN npm run build --workspace=@ifn/shared && npm run build --workspace=@ifn/identity-service

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/identity-service/package.json ./services/identity-service/
COPY --from=builder /app/services/identity-service/dist ./services/identity-service/dist
COPY --from=builder /app/services/identity-service/migrations ./services/identity-service/migrations
USER node
EXPOSE 4001
CMD ["node", "services/identity-service/dist/index.js"]
