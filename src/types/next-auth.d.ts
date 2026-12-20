
declare module "next-auth" {
  interface Session {
    actingAs?: { expired: boolean; canReturn: boolean };
    user?: {
      id?: string;
      username?: string | null;
      email?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      name?: string | null;
      role?: "ADMIN" | "COACH" | "PARENT" | "TABLE_WORKER";
      teamId?: string | null;
      sessionVersion?: number;
      mustResetPassword?: boolean;
    };
  }
}

declare module "next-auth/next" {
  interface Session {
    actingAs?: { expired: boolean; canReturn: boolean };
    user?: {
      id?: string;
      username?: string | null;
      email?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      name?: string | null;
      role?: "ADMIN" | "COACH" | "PARENT" | "TABLE_WORKER";
      teamId?: string | null;
      sessionVersion?: number;
      mustResetPassword?: boolean;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    actingAs?: { userId: string; version: number; expiresAt: number };
  }
}

export {};
