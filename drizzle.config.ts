import path from "node:path";
import { defineConfig } from "drizzle-kit";

const dataDir = path.resolve(process.env.DATA_DIR || "./data");

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: path.join(dataDir, "rencanaku.db"),
  },
});
