import dotenv from "dotenv";
import { defineConfig, env } from "prisma/config";

import { resolvePrismaDatasourceUrl } from "./src/lib/prismaDatasourceUrl";

dotenv.config();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    seed: "npx.cmd tsx prisma/seed.ts",
  },
  datasource: {
    url: resolvePrismaDatasourceUrl(process.env) ?? env("DATABASE_URL"),
  },
});
