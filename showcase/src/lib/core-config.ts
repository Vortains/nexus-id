import {
  probedServices,
  type CoreMode,
  type ProbedService,
  type ServiceId,
} from "@/data/services";

/**
 * Server-side resolution of how this showcase instance reaches the core
 * NEXUS-ID topology. Runs only in the showcase server process.
 *
 * Modes:
 * - "local" (default): the core is expected on this machine — the
 *   competition topology. Services are probed at their base URLs and
 *   launch links point there.
 * - "not-connected": the showcase is running as a public deployment
 *   (Vercel sets VERCEL=1) and no core base URLs are configured. The core
 *   is not publicly exposed, so nothing is probed at a meaningless
 *   address, no service is ever claimed to be running, and launch links
 *   are disabled in the UI rather than pointed at a visitor's localhost.
 *
 * Optional per-service overrides (plain URLs, not secrets):
 *   NEXUS_CORE_APP_URL, NEXUS_CORE_IDP_URL, NEXUS_CORE_DICBN_URL,
 *   NEXUS_CORE_DRAMAHITS_URL, NEXUS_CORE_PASARGAMES_URL
 * Setting any override selects "local" mode with the resolved bases, so a
 * publicly reachable core can be linked deliberately — never by accident.
 */

const OVERRIDE_ENV: Record<ServiceId, string> = {
  app: "NEXUS_CORE_APP_URL",
  idp: "NEXUS_CORE_IDP_URL",
  dicbn: "NEXUS_CORE_DICBN_URL",
  dramahits: "NEXUS_CORE_DRAMAHITS_URL",
  pasargames: "NEXUS_CORE_PASARGAMES_URL",
};

const HEALTH_PATH: Record<ServiceId, string> = {
  app: "/api/health",
  idp: "/health",
  dicbn: "/health",
  dramahits: "/health",
  pasargames: "/health",
};

export interface CoreConfig {
  mode: CoreMode;
  bases: Record<ServiceId, string>;
  services: ProbedService[];
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

export function resolveCoreConfig(
  env: Record<string, string | undefined> = process.env,
): CoreConfig {
  const bases = {} as Record<ServiceId, string>;
  let anyOverride = false;
  for (const s of probedServices) {
    const raw = env[OVERRIDE_ENV[s.id]];
    if (raw && raw.trim()) {
      bases[s.id] = stripTrailingSlash(raw.trim());
      anyOverride = true;
    } else {
      bases[s.id] = s.baseUrl;
    }
  }

  const mode: CoreMode =
    !anyOverride && env.VERCEL === "1" ? "not-connected" : "local";

  const services: ProbedService[] = probedServices.map((s) => ({
    ...s,
    baseUrl: bases[s.id],
    healthUrl: `${bases[s.id]}${HEALTH_PATH[s.id]}`,
  }));

  return { mode, bases, services };
}
