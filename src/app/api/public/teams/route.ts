import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { getUserFullName } from "@/lib/userName";

export async function GET() {
  const teams = await db.team.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      symbol: true,
      logoType: true,
      headCoach: { select: { username: true, firstName: true, lastName: true } },
    },
  });
  return NextResponse.json(
    teams.map((team) => ({
      id: team.id,
      name: team.name,
      symbol: team.symbol,
      hasLogo: Boolean(team.logoType),
      headCoach: team.headCoach
        ? {
            username: team.headCoach.username,
            name: getUserFullName(team.headCoach),
          }
        : null,
    })),
  );
}
