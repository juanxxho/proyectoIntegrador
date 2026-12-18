FROM node:24-slim AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY services/field-data-service/package.json services/field-data-service/
RUN npm install --workspace=@ifn/shared --workspace=@ifn/field-data-service
COPY packages/shared packages/shared
COPY services/field-data-service services/field-data-service
RUN npm run build --workspace=@ifn/shared && npm run build --workspace=@ifn/field-data-service

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/field-data-service/package.json ./services/field-data-service/
COPY --from=builder /app/services/field-data-service/dist ./services/field-data-service/dist
COPY --from=builder /app/services/field-data-service/migrations ./services/field-data-service/migrations
USER node
EXPOSE 4003
CMD ["node", "services/field-data-service/dist/index.js"]
