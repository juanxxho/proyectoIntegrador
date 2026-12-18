import { logger } from "@ifn/shared";
import { createGatewayApp } from "./app.js";

const port = Number(process.env.PORT || 8080);
const corsOrigins = (process.env.CORS_ORIGINS || "http://localhost:3000")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const app = createGatewayApp({
  corsOrigins,
  identityUrl: process.env.IDENTITY_SERVICE_URL || "http://identity-service:4001",
  operationsUrl: process.env.OPERATIONS_SERVICE_URL || "http://operations-service:4002",
  fieldDataUrl: process.env.FIELD_DATA_SERVICE_URL || "http://field-data-service:4003",
});

const server = app.listen(port, () => {
  logger.info({ port, corsOrigins }, "Hardened API Gateway listening");
});

const shutdown = () => {
  logger.info("Shutting down API Gateway");
  server.close(() => process.exit(0));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
