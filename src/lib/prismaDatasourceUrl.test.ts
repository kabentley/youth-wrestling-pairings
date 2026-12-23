import { describe, expect, it } from "vitest";

import { resolvePrismaDatasourceUrl } from "./prismaDatasourceUrl";

describe("resolvePrismaDatasourceUrl", () => {
  it("keeps local sqlite file URLs even when unpooled Postgres env vars are set", () => {
    expect(resolvePrismaDatasourceUrl({
      DATABASE_URL: "file:./dev.db",
      DATABASE_URL_UNPOOLED: "postgres://user:pass@direct.neon.tech/neondb",
    })).toBe("file:./dev.db");
  });

  it("prefers explicit unpooled Postgres URLs in priority order", () => {
    expect(resolvePrismaDatasourceUrl({
      DATABASE_URL: "postgres://u:p@ep-abc-pooler.us-east-1.aws.neon.tech/neondb",
      DATABASE_URL_UNPOOLED: "postgres://u:p@ep-unpooled.neon.tech/neondb",
      POSTGRES_URL_NON_POOLING: "postgres://u:p@ep-nonpooling.neon.tech/neondb",
      DIRECT_URL: "postgres://u:p@ep-direct.neon.tech/neondb",
    })).toBe("postgres://u:p@ep-unpooled.neon.tech/neondb");

    expect(resolvePrismaDatasourceUrl({
      DATABASE_URL: "postgres://u:p@ep-abc-pooler.us-east-1.aws.neon.tech/neondb",
      POSTGRES_URL_NON_POOLING: "postgres://u:p@ep-nonpooling.neon.tech/neondb",
      DIRECT_URL: "postgres://u:p@ep-direct.neon.tech/neondb",
    })).toBe("postgres://u:p@ep-nonpooling.neon.tech/neondb");

    expect(resolvePrismaDatasourceUrl({
      DATABASE_URL: "postgres://u:p@ep-abc-pooler.us-east-1.aws.neon.tech/neondb",
      DIRECT_URL: "postgres://u:p@ep-direct.neon.tech/neondb",
    })).toBe("postgres://u:p@ep-direct.neon.tech/neondb");
  });

  it("strips -pooler. from Neon DATABASE_URL when no unpooled env var is configured", () => {
    expect(resolvePrismaDatasourceUrl({
      DATABASE_URL: "postgres://user:pass@ep-noisy-cake-pooler.c-3.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
    })).toBe("postgres://user:pass@ep-noisy-cake.c-3.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require");
  });

  it("leaves non-Neon or non-pooled Postgres URLs untouched", () => {
    const url = "postgres://user:pass@db.example.com:5432/wrestling?sslmode=require";
    expect(resolvePrismaDatasourceUrl({ DATABASE_URL: url })).toBe(url);

    const directNeon = "postgres://user:pass@ep-noisy-cake.c-3.us-east-1.aws.neon.tech/neondb?sslmode=require";
    expect(resolvePrismaDatasourceUrl({ DATABASE_URL: directNeon })).toBe(directNeon);
  });

  it("returns undefined when no URL variables are set", () => {
    expect(resolvePrismaDatasourceUrl({})).toBeUndefined();
  });
});
