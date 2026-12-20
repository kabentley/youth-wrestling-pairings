import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/rbac";

const BodySchema = z.object({
  pairingWeightFactor: z.number().finite().min(0).max(1000).optional(),
  pairingAgeFactor: z.number().finite().min(0).max(1000).optional(),
  pairingExperienceFactor: z.number().finite().min(0).max(1000).optional(),
  pairingSkillFactor: z.number().finite().min(0).max(1000).optional(),
  name: z.string().trim().max(100).optional(),
  website: z.string().trim().url().optional().or(z.literal("")),
  allowParentSelfSignup: z.boolean().optional(),
  ageAllowancePctPerYear: z.number().min(0).max(2).optional(),
  experienceAllowancePctPerYear: z.number().min(0).max(2).optional(),
  skillAllowancePctPerPoint: z.number().min(0).max(2).optional(),
  maxAgeGapYears: z.number().min(0.5).max(2.5).optional(),
  maxSkillGap: z.number().finite().nonnegative().nullable().optional(),
  maxExperienceGapYears: z.number().finite().nonnegative().nullable().optional(),
  maxWeightDiffPct: z.number().min(7.5).max(15).optional(),
});

export async function GET() {
  const league = await db.league.findFirst({
    select: {
      id: true,
      name: true,
      logoData: true,
      website: true,
      allowParentSelfSignup: true,
      ageAllowancePctPerYear: true,
      experienceAllowancePctPerYear: true,
      skillAllowancePctPerPoint: true,
      pairingWeightFactor: true,
      pairingAgeFactor: true,
      pairingExperienceFactor: true,
      pairingSkillFactor: true,
      maxAgeGapYears: true,
      maxWeightDiffPct: true,
      maxSkillGap: true,
      maxExperienceGapYears: true,
    },
  });
  const defaults = {
    ageAllowancePctPerYear: 0.5,
    experienceAllowancePctPerYear: 0.25,
    skillAllowancePctPerPoint: 0.4,
    maxAgeGapYears: 1,
    maxWeightDiffPct: 10,
  };
  return NextResponse.json({
    pairingWeightFactor: league?.pairingWeightFactor ?? 1,
    pairingAgeFactor: league?.pairingAgeFactor ?? 1,
    pairingExperienceFactor: league?.pairingExperienceFactor ?? 4,
    pairingSkillFactor: league?.pairingSkillFactor ?? 15,
    maxSkillGap: league?.maxSkillGap ?? null,
    maxExperienceGapYears: league?.maxExperienceGapYears ?? null,
    name: league?.name ?? null,
    hasLogo: Boolean(league?.logoData),
    website: league?.website ?? null,
    allowParentSelfSignup: league?.allowParentSelfSignup ?? false,
    ageAllowancePctPerYear: league?.ageAllowancePctPerYear ?? defaults.ageAllowancePctPerYear,
    experienceAllowancePctPerYear: league?.experienceAllowancePctPerYear ?? defaults.experienceAllowancePctPerYear,
    skillAllowancePctPerPoint: league?.skillAllowancePctPerPoint ?? defaults.skillAllowancePctPerPoint,
    maxAgeGapYears: league?.maxAgeGapYears ?? defaults.maxAgeGapYears,
    maxWeightDiffPct: league?.maxWeightDiffPct ?? defaults.maxWeightDiffPct,
  });
}

function normalizeWebsite(value?: string | null) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed;
}

export async function PUT(req: Request) {
  await requireAdmin();
  const rawBody = await req.json();
  const parsed = BodySchema.safeParse(rawBody);
  if (!parsed.success) return NextResponse.json({ error: "Invalid league settings" }, { status: 400 });
  const body = parsed.data;
  const existing = await db.league.findFirst({ select: { id: true } });
  const hasField = (key: keyof typeof body) =>
    typeof rawBody === "object" &&
    rawBody !== null &&
    Object.prototype.hasOwnProperty.call(rawBody, key);

  const data = {
    ...(hasField("pairingWeightFactor") ? { pairingWeightFactor: body.pairingWeightFactor } : {}),
    ...(hasField("pairingAgeFactor") ? { pairingAgeFactor: body.pairingAgeFactor } : {}),
    ...(hasField("pairingExperienceFactor") ? { pairingExperienceFactor: body.pairingExperienceFactor } : {}),
    ...(hasField("pairingSkillFactor") ? { pairingSkillFactor: body.pairingSkillFactor } : {}),
    ...(hasField("maxSkillGap") ? { maxSkillGap: body.maxSkillGap } : {}),
    ...(hasField("maxExperienceGapYears") ? { maxExperienceGapYears: body.maxExperienceGapYears } : {}),
    ...(hasField("name") ? { name: body.name ?? null } : {}),
    ...(hasField("website") ? { website: normalizeWebsite(body.website) } : {}),
    ...(hasField("allowParentSelfSignup") ? { allowParentSelfSignup: body.allowParentSelfSignup } : {}),
    ...(hasField("ageAllowancePctPerYear") ? { ageAllowancePctPerYear: body.ageAllowancePctPerYear } : {}),
    ...(hasField("experienceAllowancePctPerYear") ? { experienceAllowancePctPerYear: body.experienceAllowancePctPerYear } : {}),
    ...(hasField("skillAllowancePctPerPoint") ? { skillAllowancePctPerPoint: body.skillAllowancePctPerPoint } : {}),
    ...(hasField("maxAgeGapYears") ? { maxAgeGapYears: body.maxAgeGapYears } : {}),
    ...(hasField("maxWeightDiffPct") ? { maxWeightDiffPct: body.maxWeightDiffPct } : {}),
  };
  if (!existing) {
    await db.league.create({ data });
  } else {
    await db.league.update({
      where: { id: existing.id },
      data,
    });
  }

  return NextResponse.json({ ok: true });
}
