import { DefaultSession } from "next-auth";
import { JWT } from "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: "USER" | "ADMIN";
      status?: "ACTIVE" | "SUSPENDED";
      tokenVersion?: number;
    } & DefaultSession["user"];
  }

  interface User {
    id?: string;
    role?: "USER" | "ADMIN";
    status?: "ACTIVE" | "SUSPENDED";
    tokenVersion?: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: "USER" | "ADMIN";
    status?: "ACTIVE" | "SUSPENDED";
    tokenVersion?: number;
    lastVerifiedAt?: number;
    revoked?: boolean;
  }
}
