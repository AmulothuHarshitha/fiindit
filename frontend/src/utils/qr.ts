/**
 * Helpers for building safe, environment-aware Recovery Point QR destination URLs.
 *
 * - Local development supports VITE_PUBLIC_APP_URL, window.location.origin, localhost, or LAN IPs.
 * - Production strictly requires an HTTPS public domain (never localhost, 127.0.0.1, or private LAN IPs).
 */

export function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "localhost.localdomain" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "127.0.0.1" ||
    host.endsWith(".local")
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) {
    return true;
  }
  const match172 = /^172\.(\d{1,3})\./.exec(host);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) {
      return true;
    }
  }
  return false;
}

export function validateQrBaseUrl(rawUrl: string, isProd: boolean): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Enter a valid http:// or https:// URL.");
  }

  const scheme = parsed.protocol.toLowerCase();
  if (scheme !== "http:" && scheme !== "https:") {
    throw new Error("QR destination URL must use http:// or https://.");
  }
  if (isProd) {
    if (scheme !== "https:") {
      throw new Error("Production QR codes must use an https:// public frontend domain.");
    }
    if (isLocalOrPrivateHost(parsed.hostname)) {
      throw new Error(
        "Production QR codes cannot use localhost or private LAN IP addresses."
      );
    }
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.protocol}//${parsed.host}${cleanPath}`;
}

export function resolvePublicAppOrigin(options?: {
  envPublicUrl?: string;
  windowOrigin?: string;
  isProd?: boolean;
}): { origin: string | null; error: string | null } {
  const isProd = options?.isProd ?? import.meta.env.PROD;
  const envUrl = (options?.envPublicUrl ?? import.meta.env.VITE_PUBLIC_APP_URL ?? "").trim();
  const winUrl = (
    options?.windowOrigin ??
    (typeof window !== "undefined" ? window.location.origin : "")
  ).trim();

  if (isProd) {
    if (envUrl) {
      try {
        return { origin: validateQrBaseUrl(envUrl, true), error: null };
      } catch (err) {
        return {
          origin: null,
          error:
            err instanceof Error
              ? err.message
              : "VITE_PUBLIC_APP_URL is invalid for production QR codes.",
        };
      }
    }
    if (winUrl) {
      try {
        return { origin: validateQrBaseUrl(winUrl, true), error: null };
      } catch {
        return {
          origin: null,
          error:
            "Configure VITE_PUBLIC_APP_URL with your deployed https:// domain to generate production QR codes.",
        };
      }
    }
    return {
      origin: null,
      error:
        "Configure VITE_PUBLIC_APP_URL with your deployed https:// domain to generate production QR codes.",
    };
  }

  const candidate = envUrl || winUrl || "http://localhost:5173";
  try {
    return { origin: validateQrBaseUrl(candidate, false), error: null };
  } catch {
    return { origin: "http://localhost:5173", error: null };
  }
}

export function buildRecoveryPointDestinationUrl(
  pointId: number,
  baseUrl: string,
  options?: { isProd?: boolean; fallbackBackendUrl?: string | null }
): { url: string | null; error: string | null } {
  const isProd = options?.isProd ?? import.meta.env.PROD;
  const candidate = baseUrl.trim() || (options?.fallbackBackendUrl || "").replace(
    new RegExp(`/recovery-points/${pointId}/?$`),
    ""
  );
  if (!candidate) {
    return {
      url: null,
      error: isProd
        ? "Configure VITE_PUBLIC_APP_URL with your deployed https:// domain to render production QR codes."
        : "No valid QR base URL configured.",
    };
  }
  try {
    const normalized = validateQrBaseUrl(candidate, isProd);
    return { url: `${normalized}/recovery-points/${pointId}`, error: null };
  } catch (err) {
    return {
      url: null,
      error: err instanceof Error ? err.message : "Invalid QR destination URL.",
    };
  }
}

export interface ScannedQrValidationResult {
  valid: boolean;
  pointId?: number;
  routePath?: string;
  normalizedUrl?: string;
  error?: string;
}

/**
 * Strictly validate a scanned QR payload against the configured FindIt AI origin
 * and supported `/recovery-points/:id` public desk route.
 */
export function parseAndValidateScannedRecoveryPointQr(
  rawValue: string,
  options?: {
    envPublicUrl?: string;
    windowOrigin?: string;
    isProd?: boolean;
  }
): ScannedQrValidationResult {
  const trimmed = (rawValue || "").trim();
  if (!trimmed) {
    return { valid: false, error: "QR code content is empty." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: "Invalid QR code: content is not a valid recovery point URL.",
    };
  }

  const scheme = parsed.protocol.toLowerCase();
  if (scheme !== "http:" && scheme !== "https:") {
    return {
      valid: false,
      error: "Unsupported QR URL scheme. Only http:// or https:// recovery URLs are allowed.",
    };
  }

  const isProd = options?.isProd ?? import.meta.env.PROD;
  const originRes = resolvePublicAppOrigin({
    envPublicUrl: options?.envPublicUrl,
    windowOrigin: options?.windowOrigin,
    isProd,
  });
  if (!originRes.origin) {
    return {
      valid: false,
      error:
        originRes.error ||
        "Configured FindIt AI application origin could not be resolved.",
    };
  }

  const allowedOrigins = new Set<string>([new URL(originRes.origin).origin]);
  if (!isProd && options?.windowOrigin) {
    try {
      allowedOrigins.add(new URL(options.windowOrigin).origin);
    } catch {
      // ignore invalid test windowOrigin
    }
  } else if (!isProd && typeof window !== "undefined" && window.location?.origin) {
    allowedOrigins.add(window.location.origin);
  }

  if (isProd && scheme !== "https:") {
    return {
      valid: false,
      error: "Production FindIt AI QR codes must use https://.",
    };
  }

  if (!allowedOrigins.has(parsed.origin)) {
    return {
      valid: false,
      error: `QR URL origin (${parsed.origin}) does not match this FindIt AI application.`,
    };
  }

  const match = /^\/recovery-points\/(\d+)\/?$/.exec(parsed.pathname);
  if (!match) {
    return {
      valid: false,
      error: "Unsupported QR route. Only Recovery Point desk QR codes are accepted.",
    };
  }

  const pointId = Number(match[1]);
  if (!Number.isSafeInteger(pointId) || pointId <= 0) {
    return {
      valid: false,
      error: "Invalid Recovery Point ID in scanned QR code.",
    };
  }

  const routePath = `/recovery-points/${pointId}`;
  return {
    valid: true,
    pointId,
    routePath,
    normalizedUrl: `${parsed.origin}${routePath}`,
  };
}
