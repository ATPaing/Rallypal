import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../../generated/prisma/client.js";
import { databaseUrlFromEnv } from "../config.js";

export function createPrismaClient() {
  const adapter = new PrismaMariaDb(databaseUrlFromEnv());
  return new PrismaClient({ adapter });
}
