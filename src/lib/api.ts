/**
 * Small fetch wrapper (V2). Authentication travels in the HttpOnly
 * `nexus-session` cookie, which the browser sends automatically on
 * same-origin requests. There is deliberately NO client-supplied role
 * header anymore (F-01): the server resolves the actor from the session.
 * The legacy `admin` option is accepted for call-site compatibility and
 * ignored — authorization is enforced server-side from the session.
 */
export async function api<T>(path: string, init: RequestInit & { admin?: boolean } = {}): Promise<T> {
  const { admin: _ignored, ...rest } = init;
  void _ignored;
  const headers = new Headers(rest.headers);
  headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...rest, headers, cache: "no-store", credentials: "same-origin" });
  const data = (await res.json().catch(() => null)) as T & { detail?: string; title?: string };
  if (!res.ok) {
    throw new Error((data as { detail?: string })?.detail ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export function fmtDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Human "in 3h 12m" / "expired" rendering for session expiry indicators. */
export function fmtCountdown(expiresAt: string | Date | number | null | undefined, nowMs: number): string {
  if (!expiresAt) return "—";
  const diff = (typeof expiresAt === "number" ? expiresAt : new Date(expiresAt).getTime()) - nowMs;
  if (diff <= 0) return "expired";
  const totalSec = Math.floor(diff / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `in ${h}h ${m}m`;
  if (m > 0) return `in ${m}m ${s}s`;
  return `in ${s}s`;
}
