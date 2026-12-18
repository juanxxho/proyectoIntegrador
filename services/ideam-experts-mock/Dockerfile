FROM node:24-slim AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY services/ideam-experts-mock/package.json services/ideam-experts-mock/
RUN npm install --workspace=@ifn/shared --workspace=@ifn/ideam-experts-mock
COPY packages/shared packages/shared
COPY services/ideam-experts-mock services/ideam-experts-mock
RUN npm run build --workspace=@ifn/shared && npm run build --workspace=@ifn/ideam-experts-mock

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/ideam-experts-mock/package.json ./services/ideam-experts-mock/
COPY --from=builder /app/services/ideam-experts-mock/dist ./services/ideam-experts-mock/dist
COPY --from=builder /app/services/ideam-experts-mock/migrations ./services/ideam-experts-mock/migrations
USER node
EXPOSE 4004
CMD ["node", "services/ideam-experts-mock/dist/index.js"]
