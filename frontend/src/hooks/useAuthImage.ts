import { useEffect, useState } from "react";
import { itemService } from "../services/itemService";

function extractImageVersion(imageUrl?: string | null): string | undefined {
  if (!imageUrl) return undefined;
  const queryIdx = imageUrl.indexOf("?");
  if (queryIdx === -1) return undefined;
  const params = new URLSearchParams(imageUrl.slice(queryIdx + 1));
  return params.get("v") || undefined;
}

export function useAuthImage(
  itemId: number | null | undefined,
  hasImage: boolean,
  imageVersionUrl?: string | null
) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const versionToken = extractImageVersion(imageVersionUrl);

  useEffect(() => {
    // Synchronously clear any previous item's blob URL so stale images never linger
    setImageUrl(null);
    if (!itemId || !hasImage) {
      setLoading(false);
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);

    const isCustomMatchImage =
      typeof imageVersionUrl === "string" &&
      imageVersionUrl.includes("/matching/inbox/") &&
      typeof itemService.fetchAuthorizedImageBlobUrl === "function";

    const fetcher = isCustomMatchImage
      ? itemService.fetchAuthorizedImageBlobUrl(imageVersionUrl!)
      : itemService.fetchItemImageBlobUrl(itemId, versionToken);

    Promise.resolve(fetcher)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setImageUrl(url);
      })
      .catch(() => {
        if (active) setImageUrl(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [itemId, hasImage, versionToken]);

  return { imageUrl, loading };
}
