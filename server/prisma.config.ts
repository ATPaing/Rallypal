import "dotenv/config";
import { defineConfig } from "prisma/config";

function databaseUrl() {
  const raw = process.env.DATABASE_URL ?? "";
  return raw.startsWith("DATABASE_URL=") ? raw.slice("DATABASE_URL=".length) : raw;
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: databaseUrl(),
  },
});
