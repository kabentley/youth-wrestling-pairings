import { PrismaAdapter } from "@next-auth/prisma-adapter";
import bcrypt from "bcryptjs";
import type { NextAuthOptions } from "next-auth";
import type { JWT } from "next-auth/jwt";
import CredentialsProvider from "next-auth/providers/credentials";
import { z } from "zod";

import { db } from "@/lib/db";
import { getUserFullName } from "@/lib/userName";

function normalizeUsername(username: string) {
  return username.trim().toLowerCase();
}

type CallbacksType = NonNullable<NextAuthOptions["callbacks"]>;
type SignInCallback = NonNullable<CallbacksType["signIn"]>;
type JwtCallback = NonNullable<CallbacksType["jwt"]>;
type SignInCallbackArgs = Parameters<SignInCallback>[0];
type JwtCallbackArgs = Parameters<JwtCallback>[0];

const ActingAsUpdate = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start-acting-as"), userId: z.string().min(1).max(100) }),
  z.object({ action: z.literal("stop-acting-as") }),
]);
const actingAsRoles = ["COACH", "PARENT", "TABLE_WORKER"] as const;

const actingAsSelect = {
  id: true, username: true, firstName: true, lastName: true, role: true,
  teamId: true, sessionVersion: true, mustResetPassword: true,
} as const;

function getActingAsAdmin(token: JWT) {
  if (typeof token.id !== "string" || typeof token.sessionVersion !== "number") return null;
  return db.user.findFirst({
    where: { id: token.id, role: "ADMIN", sessionVersion: token.sessionVersion, mustResetPassword: false },
    select: { id: true },
  });
}

/**
 * NextAuth configuration for the app.
 *
 * Highlights:
 * - Uses PrismaAdapter with credential-based sign-in.
 * - Sessions use JWTs and include `sessionVersion` to allow server-side
 *   invalidation.
 */
export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(db),
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  pages: {
    signIn: "/auth/signin",
  },
  providers: [
    CredentialsProvider({
      name: "Username + Password",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const username = normalizeUsername(credentials?.username ?? "");
        const password = credentials?.password ?? "";

        if (!username || !password) return null;

        const user = await db.user.findUnique({
          where: { username },
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
            role: true,
            teamId: true,
            sessionVersion: true,
            passwordHash: true,
            mustResetPassword: true,
          },
        });
        if (!user?.passwordHash) return null;

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) return null;

        return {
          id: user.id,
          username: user.username,
          firstName: user.firstName ?? undefined,
          lastName: user.lastName ?? undefined,
          name: getUserFullName(user) ?? undefined,
          role: user.role,
          teamId: user.teamId,
          sessionVersion: user.sessionVersion,
          mustResetPassword: user.mustResetPassword,
        };
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account }: SignInCallbackArgs) {
      const needsReset = (user as { mustResetPassword?: boolean }).mustResetPassword ?? false;
      const isCredentials = account?.provider === "credentials";
      if (isCredentials && needsReset) {
        const baseUrl = process.env.NEXTAUTH_URL ?? "http://localhost:3000";
        const username = (user as { username?: string }).username ?? "";
        const suffix = username ? `?username=${encodeURIComponent(username)}` : "";
        return `${baseUrl}/auth/force-reset${suffix}`;
      }
      const userId = user.id;
      await db.user.updateMany({
        where: { id: userId },
        data: { lastLoginAt: new Date() },
      });
      return true;
    },
    async jwt({ token, user, trigger, session }: JwtCallbackArgs) {
      const hasUser = Boolean(user);
      if (hasUser) {
        const tokenUser = user as {
          id?: string;
          username?: string;
          firstName?: string;
          lastName?: string;
          name?: string;
          role?: "ADMIN" | "COACH" | "PARENT" | "TABLE_WORKER";
          teamId?: string | null;
          sessionVersion?: number;
          mustResetPassword?: boolean;
        };
        token.id = tokenUser.id;
        token.username = tokenUser.username;
        token.firstName = tokenUser.firstName;
        token.lastName = tokenUser.lastName;
        token.name = tokenUser.name;
        token.role = tokenUser.role ?? "COACH";
        token.teamId = tokenUser.teamId ?? null;
        token.sessionVersion = tokenUser.sessionVersion ?? 1;
        token.mustResetPassword = tokenUser.mustResetPassword ?? false;
        return token;
      }
      if (token.sessionVersion === undefined && token.id) {
        const dbUser = await db.user.findUnique({
          where: { id: token.id as string },
          select: { sessionVersion: true, mustResetPassword: true },
        });
        token.sessionVersion = dbUser?.sessionVersion ?? 1;
        token.mustResetPassword = dbUser?.mustResetPassword ?? false;
      }
      if (trigger === "update") {
        const requested = ActingAsUpdate.safeParse(session);
        if (!requested.success) return token;
        if (requested.data.action === "stop-acting-as" && !token.actingAs) return token;
        if (requested.data.action === "start-acting-as" && token.actingAs) return token;

        const admin = await getActingAsAdmin(token);
        if (!admin) return token;
        token.role = "ADMIN";
        if (requested.data.action === "stop-acting-as") {
          console.info("Admin stopped acting as user", { adminId: admin.id, userId: token.actingAs?.userId });
          delete token.actingAs;
        } else {
          const target = await db.user.findFirst({
            where: { id: requested.data.userId, role: { in: [...actingAsRoles] }, mustResetPassword: false },
            select: { id: true, sessionVersion: true },
          });
          if (target) {
            token.actingAs = { userId: target.id, version: target.sessionVersion, expiresAt: Date.now() + 30 * 60 * 1000 };
            console.info("Admin started acting as user", { adminId: admin.id, userId: target.id });
          }
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (token.actingAs) {
        const admin = await getActingAsAdmin(token);
        const target = admin && token.actingAs.expiresAt > Date.now()
          ? await db.user.findFirst({
              where: { id: token.actingAs.userId, role: { in: [...actingAsRoles] }, sessionVersion: token.actingAs.version, mustResetPassword: false },
              select: actingAsSelect,
            })
          : null;
        const role = actingAsRoles.find(allowed => allowed === target?.role);
        session.user = target && role ? { ...target, role, name: getUserFullName(target) } : undefined;
        session.actingAs = { expired: !session.user, canReturn: Boolean(admin) };
        return session;
      }
      if (session.user) {
        (session.user).id = token.id as string | undefined;
        (session.user).username = token.username as string | undefined;
        (session.user).firstName = token.firstName as string | undefined;
        (session.user).lastName = token.lastName as string | undefined;
        (session.user).name = token.name as string | undefined;
        (session.user).role = (token.role as "ADMIN" | "COACH" | "PARENT" | "TABLE_WORKER" | undefined) ?? "COACH";
        (session.user).teamId = token.teamId as string | null | undefined;
        (session.user).sessionVersion = token.sessionVersion as number | undefined;
        (session.user).mustResetPassword = token.mustResetPassword as boolean | undefined;
      }
      return session;
    },
  },
};
