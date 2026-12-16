export interface ApiEnvelope<T, M = Record<string, unknown>> {
  ok: boolean;
  data?: T;
  meta?: M;
  error?: string;
  code?: string;
  details?: {
    formErrors?: string[];
    fieldErrors?: Record<string, string[] | undefined>;
  };
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export class AdminApiClientError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string[] | undefined>;

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    fieldErrors?: Record<string, string[] | undefined>
  ) {
    super(message);
    this.name = "AdminApiClientError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export async function adminFetch<T, M = Record<string, unknown>>(
  path: string,
  options?: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
    signal?: AbortSignal;
  }
): Promise<{ data: T; meta?: M }> {
  const method = options?.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  let serializedBody: string | undefined;
  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(options.body);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: serializedBody,
      credentials: "same-origin",
      cache: "no-store",
      signal: options?.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new AdminApiClientError(
      "Network connection interrupted. Unable to reach the administrative backend.",
      0,
      "NETWORK_ERROR"
    );
  }

  let payload: ApiEnvelope<T, M> | null = null;
  try {
    payload = (await res.json()) as ApiEnvelope<T, M>;
  } catch {
    payload = null;
  }

  if (res.status === 401) {
    if (typeof window !== "undefined") {
      const currentPath = window.location.pathname + window.location.search;
      const loginUrl = `/login?error=session_expired&callbackUrl=${encodeURIComponent(
        currentPath
      )}`;
      window.location.assign(loginUrl);
    }
    throw new AdminApiClientError(
      payload?.error || "Your session has expired. Redirecting to sign in...",
      401,
      payload?.code || "UNAUTHENTICATED"
    );
  }

  if (!res.ok || !payload?.ok) {
    const fieldMessages = payload?.details?.fieldErrors
      ? Object.entries(payload.details.fieldErrors)
          .flatMap(([field, msgs]) =>
            (msgs || []).map((m) => `${field}: ${m}`)
          )
          .join("; ")
      : "";
    const formMessages = payload?.details?.formErrors?.join("; ") || "";
    const detailedMessage = [payload?.error, formMessages, fieldMessages]
      .filter(Boolean)
      .join(" — ");

    throw new AdminApiClientError(
      detailedMessage || `Request failed with HTTP ${res.status}.`,
      res.status,
      payload?.code || "REQUEST_FAILED",
      payload?.details?.fieldErrors
    );
  }

  return {
    data: payload.data as T,
    meta: payload.meta,
  };
}

export async function downloadAdminExport(
  resource: "users" | "payments" | "subscriptions" | "referrals" | "audit-logs",
  format: "csv" | "json",
  limit = 1000
): Promise<{ rowCount: number; filename: string }> {
  const url = `/api/admin/export?resource=${encodeURIComponent(
    resource
  )}&format=${encodeURIComponent(format)}&limit=${limit}`;

  const res = await fetch(url, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });

  if (res.status === 401) {
    if (typeof window !== "undefined") {
      window.location.assign(
        `/login?error=session_expired&callbackUrl=${encodeURIComponent(
          window.location.pathname
        )}`
      );
    }
    throw new AdminApiClientError("Session expired.", 401, "UNAUTHENTICATED");
  }

  if (!res.ok) {
    let msg = `Export failed (HTTP ${res.status}).`;
    try {
      const errJson = await res.json();
      if (errJson?.error) msg = errJson.error;
    } catch {}
    throw new AdminApiClientError(msg, res.status, "EXPORT_FAILED");
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] || `xauusd-${resource}.${format}`;
  const rowCount = Number.parseInt(
    res.headers.get("X-Export-Row-Count") || "0",
    10
  );

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

  return { rowCount: Number.isFinite(rowCount) ? rowCount : 0, filename };
}

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
