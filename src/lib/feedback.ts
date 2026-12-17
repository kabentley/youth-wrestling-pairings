import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "./db";
import { requireAnyRole } from "./rbac";
import { getUserDisplayName } from "./userName";

export const feedbackBodySchema = z.string().trim().min(1, "Please enter a message.").max(10000);

export async function feedbackViewer() {
  const { user } = await requireAnyRole(["COACH", "ADMIN"]);
  return user;
}

export async function feedbackIdentity(userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { firstName: true, lastName: true, username: true, team: { select: { name: true, symbol: true } } },
  });
  return { authorName: getUserDisplayName(user), teamLabel: user.team?.symbol ?? user.team?.name ?? null };
}

export function feedbackError(error: unknown) {
  if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid feedback." }, { status: 400 });
  if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const code = error instanceof Error ? error.message : "";
  if (["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"].includes(code)) {
    return NextResponse.json({ error: code === "NOT_FOUND" ? "Feedback not found." : "You do not have access to this feedback." }, { status: code === "UNAUTHORIZED" ? 401 : code === "FORBIDDEN" ? 403 : 404 });
  }
  console.error("Feedback request failed", error);
  return NextResponse.json({ error: "Unable to save or load feedback. Please try again." }, { status: 500 });
}
