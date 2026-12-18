FROM node:24-slim AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY services/gateway/package.json services/gateway/
RUN npm install --workspace=@ifn/shared --workspace=@ifn/gateway
COPY packages/shared packages/shared
COPY services/gateway services/gateway
RUN npm run build --workspace=@ifn/shared && npm run build --workspace=@ifn/gateway

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/gateway/package.json ./services/gateway/
COPY --from=builder /app/services/gateway/dist ./services/gateway/dist
USER node
EXPOSE 8080
CMD ["node", "services/gateway/dist/index.js"]
