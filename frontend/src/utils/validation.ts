export const MAX_IMAGE_SIZE_MB = 5;
export const MAX_IMAGE_SIZE_BYTES = MAX_IMAGE_SIZE_MB * 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type.toLowerCase())) {
    return "Only JPEG, PNG, and WebP images are supported.";
  }
  if (file.size <= 0) {
    return "Selected image file is empty.";
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return `Image size must be ${MAX_IMAGE_SIZE_MB} MB or smaller.`;
  }
  return null;
}
