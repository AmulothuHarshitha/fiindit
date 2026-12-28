import { useEffect, useMemo, useState } from "react";
import {
  isValidCoordinatePoint,
  resolveRecoveryPointLocation,
  type RecoveryPointGeocodeResolution,
  type RecoveryPointGeocodeTarget,
} from "../utils/routing";

export interface RecoveryPointResolutionState {
  loading: boolean;
  resolution: RecoveryPointGeocodeResolution | null;
}

/**
 * Resolve valid saved coordinates immediately, or geocode on-demand via OpenStreetMap
 * only when a recovery point's saved coordinates are invalid/missing (e.g., 0, 12).
 */
export function useResolvedRecoveryPoint(
  target: RecoveryPointGeocodeTarget | null
): RecoveryPointResolutionState {
  const hasSaved = Boolean(
    target && isValidCoordinatePoint(target.latitude, target.longitude)
  );
  const targetKey = target
    ? `${target.id ?? "x"}|${target.name ?? ""}|${target.location ?? ""}|${
        target.latitude ?? "null"
      }|${target.longitude ?? "null"}`
    : "none";

  const immediate: RecoveryPointGeocodeResolution | null = useMemo(() => {
    if (!target || !hasSaved) return null;
    return {
      status: "saved",
      latitude: target.latitude!,
      longitude: target.longitude!,
    };
  }, [targetKey, hasSaved]);

  const [asyncState, setAsyncState] = useState<{
    key: string;
    loading: boolean;
    resolution: RecoveryPointGeocodeResolution | null;
  }>({ key: "none", loading: false, resolution: null });

  useEffect(() => {
    if (!target || hasSaved) {
      return;
    }

    const controller = new AbortController();
    setAsyncState({ key: targetKey, loading: true, resolution: null });

    resolveRecoveryPointLocation(target, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setAsyncState({ key: targetKey, loading: false, resolution: res });
        }
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setAsyncState({
          key: targetKey,
          loading: false,
          resolution: {
            status: "error",
            latitude: null,
            longitude: null,
            message: "Unable to query OpenStreetMap geocoding.",
          },
        });
      });

    return () => {
      controller.abort();
    };
  }, [targetKey, hasSaved]);

  if (hasSaved && immediate) {
    return { loading: false, resolution: immediate };
  }
  if (!target) {
    return { loading: false, resolution: null };
  }
  if (asyncState.key !== targetKey) {
    return { loading: true, resolution: null };
  }
  return { loading: asyncState.loading, resolution: asyncState.resolution };
}

/**
 * Resolve coordinates for multiple recovery points cleanly, geocoding only entries
 * whose saved coordinates are invalid or missing.
 */
export function useResolvedRecoveryPointsMap(
  targets: RecoveryPointGeocodeTarget[]
): Record<string, RecoveryPointGeocodeResolution> {
  const signature = targets
    .map(
      (t) =>
        `${t.id ?? "x"}|${t.name ?? ""}|${t.location ?? ""}|${
          t.latitude ?? "null"
        }|${t.longitude ?? "null"}`
    )
    .join(";");

  const [resolvedMap, setResolvedMap] = useState<
    Record<string, RecoveryPointGeocodeResolution>
  >({});

  useEffect(() => {
    const controller = new AbortController();
    const invalidTargets = targets.filter(
      (t) =>
        t.id !== undefined &&
        t.id !== null &&
        !isValidCoordinatePoint(t.latitude, t.longitude)
    );

    if (invalidTargets.length === 0) {
      setResolvedMap({});
      return;
    }

    let cancelled = false;
    void (async () => {
      const next: Record<string, RecoveryPointGeocodeResolution> = {};
      for (const item of invalidTargets) {
        if (cancelled || controller.signal.aborted) return;
        try {
          const res = await resolveRecoveryPointLocation(
            item,
            controller.signal
          );
          if (item.id !== undefined && item.id !== null) {
            next[String(item.id)] = res;
          }
        } catch {
          // ignore aborted calls
        }
      }
      if (!cancelled && !controller.signal.aborted) {
        setResolvedMap(next);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [signature]);

  return resolvedMap;
}
