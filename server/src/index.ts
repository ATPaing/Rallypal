import { config as loadEnv } from "dotenv";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { createAuthService } from "./auth/service.js";
import { createChatService } from "./chat/service.js";
import { attachChatSocket, type ChatSocketHub } from "./chat/socket.js";
import type { ChatRealtime } from "./chat/realtime.js";
import { databaseNameFromEnv } from "./config.js";
import { createPrismaClient } from "./db/client.js";
import { PrismaAuthStore } from "./db/prisma-store.js";
import { BrevoMailer, isPlaceholder, type Mailer } from "./email/mailer.js";
import { logUnexpectedError } from "./log.js";

loadEnv({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

const port = Number(process.env.PORT ?? 8080);
const frontendOrigin = process.env.FRONTEND_ORIGIN ?? "";
const missing = [
  ["FRONTEND_ORIGIN", frontendOrigin],
  ["DATABASE_URL", process.env.DATABASE_URL ?? ""],
  ["OTP_HMAC_SECRET", process.env.OTP_HMAC_SECRET ?? ""],
].filter(([, value]) => !value || value.includes("<") || value.includes(">"));

if (missing.length > 0) {
  console.error(`Missing settings: ${missing.map(([name]) => name).join(", ")}`);
  process.exit(1);
}

try {
  databaseNameFromEnv();
} catch (error) {
  console.error(error instanceof Error ? error.message : "DATABASE_URL is invalid");
  process.exit(1);
}

const brevoConfigured = !isPlaceholder(process.env.BREVO_API_KEY) && !isPlaceholder(process.env.BREVO_SENDER_EMAIL);
if (!brevoConfigured) {
  console.warn("Missing settings: BREVO_API_KEY, BREVO_SENDER_EMAIL");
}

const mailer: Mailer = brevoConfigured
  ? new BrevoMailer(
      process.env.BREVO_API_KEY ?? "",
      process.env.BREVO_SENDER_EMAIL ?? "",
      process.env.BREVO_SENDER_NAME || "Rally Pal",
    )
  : {
      async sendOtp() {
        throw new Error("Brevo is not configured");
      },
      async sendPasswordReset() {
        throw new Error("Brevo is not configured");
      },
      async sendPasswordChanged() {
        throw new Error("Brevo is not configured");
      },
    };

const frontend = new URL(frontendOrigin);
const localFrontend = frontend.hostname === "localhost" || frontend.hostname === "127.0.0.1";
const prisma = createPrismaClient();
const auth = createAuthService({
  store: new PrismaAuthStore(prisma),
  mailer,
  otpSecret: process.env.OTP_HMAC_SECRET ?? "",
  appBaseUrl: frontendOrigin,
});

let hub: ChatSocketHub | undefined;

const realtimeProxy: ChatRealtime = {
  messageNew(participantIds, message) {
    hub?.realtime.messageNew(participantIds, message);
  },
  messageEdited(participantIds, message) {
    hub?.realtime.messageEdited(participantIds, message);
  },
  messageDeleted(participantIds, message) {
    hub?.realtime.messageDeleted(participantIds, message);
  },
  conversationCleared(userId, payload) {
    hub?.realtime.conversationCleared(userId, payload);
  },
  receiptUpdated(participantIds, receipt) {
    hub?.realtime.receiptUpdated(participantIds, receipt);
  },
};

const chat = createChatService(prisma, realtimeProxy);

const app = createApp({
  auth,
  prisma,
  frontendOrigin,
  secureCookie: !localFrontend,
  chatRealtime: realtimeProxy,
});

const httpServer = createServer(app);
hub = attachChatSocket({
  httpServer,
  frontendOrigin,
  auth,
  prisma,
  chat,
});

const server = httpServer.listen(port, () => {
  console.info(`Rally Pal API listening on http://localhost:${port}`);
});

async function shutdown() {
  hub?.io.close();
  server.close();
  await prisma.$disconnect();
}

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
process.on("unhandledRejection", (error) => {
  logUnexpectedError({ operation: "unhandledRejection", error });
});
process.on("uncaughtException", (error) => {
  try {
    logUnexpectedError({ operation: "uncaughtException", error });
  } finally {
    process.exit(1);
  }
});
