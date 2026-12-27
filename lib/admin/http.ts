import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AdminAuthError } from "@/lib/admin/auth";
import { isTransientDbError } from "@/lib/db-retry";

export const ADMIN_SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

export class AdminServiceError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(
    message: string,
    status = 400,
    code = "BAD_REQUEST",
    details?: unknown
  ) {
    super(message);
    this.name = "AdminServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function adminSuccess<T>(
  data: T,
  options?: {
    status?: number;
    meta?: Record<string, unknown>;
    headers?: Record<string, string>;
  }
) {
  return NextResponse.json(
    {
      ok: true,
      data,
      ...(options?.meta ? { meta: options.meta } : {}),
    },
    {
      status: options?.status ?? 200,
      headers: {
        ...ADMIN_SECURITY_HEADERS,
        ...(options?.headers ?? {}),
      },
    }
  );
}

function isNamedError(error: unknown, name: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    String((error as { name?: unknown }).name) === name
  );
}

export function adminError(
  error: unknown,
  fallbackMessage = "Internal administrative server error."
) {
  if (error instanceof AdminAuthError || isNamedError(error, "AdminAuthError")) {
    const authErr = error as AdminAuthError;
    return NextResponse.json(
      {
        ok: false,
        error: authErr.message,
        code: authErr.code ?? "AUTH_ERROR",
      },
      {
        status: authErr.status ?? 401,
        headers: {
          ...ADMIN_SECURITY_HEADERS,
          ...(authErr.headers ?? {}),
        },
      }
    );
  }

  if (
    error instanceof AdminServiceError ||
    isNamedError(error, "AdminServiceError")
  ) {
    const svcErr = error as AdminServiceError;
    return NextResponse.json(
      {
        ok: false,
        error: svcErr.message,
        code: svcErr.code ?? "BAD_REQUEST",
        ...(svcErr.details !== undefined ? { details: svcErr.details } : {}),
      },
      {
        status: svcErr.status ?? 400,
        headers: ADMIN_SECURITY_HEADERS,
      }
    );
  }

  if (error instanceof ZodError || isNamedError(error, "ZodError")) {
    const zodErr = error as ZodError;
    const flattened =
      typeof zodErr.flatten === "function"
        ? zodErr.flatten()
        : { formErrors: [zodErr.message], fieldErrors: {} };
    return NextResponse.json(
      {
        ok: false,
        error: "Validation failed. Please review the submitted fields.",
        code: "VALIDATION_ERROR",
        details: {
          formErrors: flattened.formErrors,
          fieldErrors: flattened.fieldErrors,
        },
      },
      {
        status: 400,
        headers: ADMIN_SECURITY_HEADERS,
      }
    );
  }

  // Known Prisma client errors without leaking raw SQL/schema internals
  const prismaCode =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : null;

  if (prismaCode === "P2002") {
    return NextResponse.json(
      {
        ok: false,
        error: "A record with that unique value already exists.",
        code: "CONFLICT",
      },
      { status: 409, headers: ADMIN_SECURITY_HEADERS }
    );
  }

  if (prismaCode === "P2025") {
    return NextResponse.json(
      {
        ok: false,
        error: "The requested record was not found.",
        code: "NOT_FOUND",
      },
      { status: 404, headers: ADMIN_SECURITY_HEADERS }
    );
  }

  if (prismaCode === "P2003") {
    return NextResponse.json(
      {
        ok: false,
        error: "Operation violates a database reference constraint.",
        code: "FOREIGN_KEY_VIOLATION",
      },
      { status: 400, headers: ADMIN_SECURITY_HEADERS }
    );
  }

  if (isTransientDbError(error)) {
    console.error("[admin-api] Transient database error:", error);
    return NextResponse.json(
      {
        ok: false,
        error: `${fallbackMessage} (Temporary database connection issue — please retry.)`,
        code: prismaCode || "DB_TRANSIENT_ERROR",
      },
      { status: 503, headers: ADMIN_SECURITY_HEADERS }
    );
  }

  console.error("[admin-api] Unhandled error:", error);
  const rawName =
    error instanceof Error
      ? error.name
      : typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name)
      : "INTERNAL_ERROR";
  const safeCode = prismaCode || (rawName && rawName !== "Error" ? rawName : "INTERNAL_ERROR");
  const diagnosticSuffix =
    prismaCode && /^P\d{4}$/.test(prismaCode)
      ? ` (DB code: ${prismaCode})`
      : safeCode !== "INTERNAL_ERROR"
      ? ` (code: ${safeCode})`
      : "";
  return NextResponse.json(
    {
      ok: false,
      error: `${fallbackMessage}${diagnosticSuffix}`,
      code: safeCode,
    },
    { status: 500, headers: ADMIN_SECURITY_HEADERS }
  );
}

export async function parseJsonBody<T = unknown>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new AdminServiceError(
      "Malformed JSON request body.",
      400,
      "INVALID_JSON"
    );
  }
}
