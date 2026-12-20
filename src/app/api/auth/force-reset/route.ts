import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { requireSession } from "@/lib/rbac";

const BodySchema = z.object({
  username: z.string().trim().optional(),
  currentPassword: z.string().min(1).optional(),
  password: z.string().min(8).max(100).regex(/[^A-Za-z0-9]/, "Password must include a symbol."),
});

export async function POST(req: Request) {
  const parsed = BodySchema.safeParse(await req.json());
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const message =
      issue.path[0] === "password"
        ? issue.message
        : issue.path[0] === "username"
          ? "Invalid username."
          : "Invalid password.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
  let userId: string | undefined;
  const username = parsed.data.username?.trim().toLowerCase() ?? "";
  const currentPassword = parsed.data.currentPassword ?? "";

  if (username && currentPassword) {
    const user = await db.user.findUnique({
      where: { username },
      select: { id: true, passwordHash: true },
    });
    if (!user?.passwordHash) {
      return NextResponse.json({ error: "Invalid username or password." }, { status: 400 });
    }
    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) {
      return NextResponse.json({ error: "Invalid username or password." }, { status: 400 });
    }
    userId = user.id;
  }

  if (!userId) {
    let actingAs = false;
    try {
      const auth = await requireSession();
      if (auth.session?.actingAs) {
        actingAs = true;
      } else {
        userId = auth.userId;
      }
    } catch {
      userId = undefined;
    }
    if (actingAs) {
      return NextResponse.json(
        { error: "Passwords cannot be changed while using the app as another user." },
        { status: 403 },
      );
    }
  }

  if (!userId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  await db.user.update({
    where: { id: userId },
    data: {
      passwordHash,
      mustResetPassword: false,
      sessionVersion: { increment: 1 },
    },
  });

  return NextResponse.json({ ok: true });
}
