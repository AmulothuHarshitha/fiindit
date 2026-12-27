import React, { useState } from "react";
import { ImageOff } from "lucide-react";
import { useAuthImage } from "../../hooks/useAuthImage";

interface AuthImageProps {
  itemId: number;
  hasImage: boolean;
  imageUrl?: string | null;
  alt: string;
  className?: string;
}

export const AuthImage: React.FC<AuthImageProps> = ({
  itemId,
  hasImage,
  imageUrl: imageVersionUrl,
  alt,
  className = "h-40 w-full rounded-lg object-cover",
}) => {
  const { imageUrl, loading } = useAuthImage(itemId, hasImage, imageVersionUrl);

  if (!hasImage) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-400 ${className}`}
      >
        <ImageOff className="h-6 w-6" />
        <span className="mt-1 text-xs">No image uploaded</span>
      </div>
    );
  }

  if (loading) {
    return <div className={`animate-pulse rounded-lg bg-slate-200 ${className}`} />;
  }

  if (!imageUrl) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400 ${className}`}
      >
        <ImageOff className="h-6 w-6" />
        <span className="mt-1 text-xs">Image unavailable</span>
      </div>
    );
  }

  return <img src={imageUrl} alt={alt} className={className} />;
};
