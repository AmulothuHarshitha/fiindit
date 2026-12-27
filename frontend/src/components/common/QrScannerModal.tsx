import React, { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, Link2, QrCode, Upload, X } from "lucide-react";
import { parseAndValidateScannedRecoveryPointQr } from "../../utils/qr";
import { AlertBanner } from "./AlertBanner";

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScanSuccess: (routePath: string, pointId: number) => void;
}

type CameraState = "idle" | "starting" | "scanning" | "denied" | "unavailable" | "unsupported";

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  onClose,
  onScanSuccess,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualUrl, setManualUrl] = useState("");
  const [decodingImage, setDecodingImage] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors during teardown
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedPayload = useCallback(
    (rawPayload: string) => {
      const checked = parseAndValidateScannedRecoveryPointQr(rawPayload);
      if (!checked.valid || !checked.routePath || !checked.pointId) {
        setErrorMsg(checked.error || "Invalid Recovery Point QR code.");
        return false;
      }
      stopCamera();
      setErrorMsg(null);
      onClose();
      onScanSuccess(checked.routePath, checked.pointId);
      return true;
    },
    [onClose, onScanSuccess, stopCamera]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraState("idle");
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    setErrorMsg(null);

    const startScanner = async () => {
      const mediaDevices =
        typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
      if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
        if (!cancelled && mountedRef.current) {
          setCameraState("unsupported");
          setErrorMsg(
            "Live camera scanning is not supported in this browser or non-secure origin. Use the manual URL or QR image upload fallback below."
          );
        }
        return;
      }

      setCameraState("starting");
      let stream: MediaStream | null = null;
      try {
        try {
          stream = await mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
          });
        } catch (err) {
          const errName = err instanceof Error ? err.name : "";
          if (errName === "OverconstrainedError") {
            stream = await mediaDevices.getUserMedia({ video: true });
          } else {
            throw err;
          }
        }

        if (cancelled || !mountedRef.current) {
          stream?.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraState("scanning");

        const scanFrame = () => {
          if (cancelled || !mountedRef.current) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (
            video &&
            canvas &&
            video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA &&
            video.videoWidth > 0 &&
            video.videoHeight > 0
          ) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: "dontInvert",
              });
              if (code && code.data) {
                const navigated = handleDecodedPayload(code.data);
                if (navigated) return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (cancelled || !mountedRef.current) return;
        stopCamera();
        const errName = err instanceof Error ? err.name : "";
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          setCameraState("denied");
          setErrorMsg(
            "Camera permission was denied. Grant browser camera access to scan live, or use the manual URL / QR image fallback below."
          );
        } else if (
          errName === "NotFoundError" ||
          errName === "DevicesNotFoundError" ||
          errName === "NotReadableError"
        ) {
          setCameraState("unavailable");
          setErrorMsg(
            "No usable camera was found on this device. Use the manual URL or QR image upload fallback below."
          );
        } else {
          setCameraState("unavailable");
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Unable to start camera scanner. Use the fallback options below."
          );
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, handleDecodedPayload, stopCamera]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleDecodedPayload(manualUrl);
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setDecodingImage(true);
    setErrorMsg(null);
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Could not read uploaded QR image."));
        image.src = objectUrl;
      });
      const canvas = canvasRef.current || document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx || canvas.width === 0 || canvas.height === 0) {
        setErrorMsg("Could not decode pixels from uploaded image.");
        return;
      }
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: "attemptBoth",
      });
      if (!code || !code.data) {
        setErrorMsg("No valid QR code was detected in the uploaded image.");
        return;
      }
      handleDecodedPayload(code.data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to inspect uploaded QR image."
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
      setDecodingImage(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#0D0C2B]/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#E7E3F8] bg-white p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-[#6D28D9]" />
            <h2 id="qr-scanner-modal-title" className="text-base font-bold text-[#141236]">
              Scan Recovery Point QR
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close QR scanner"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#141236]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMsg && <AlertBanner variant="error" message={errorMsg} />}

        {/* Live Camera Preview */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-white">
          <div className="relative flex aspect-video items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover ${
                cameraState === "scanning" ? "block" : "hidden"
              }`}
            />
            {cameraState !== "scanning" && (
              <div className="px-4 text-center text-xs text-slate-300 space-y-1.5">
                <Camera className="mx-auto h-7 w-7 text-slate-400" />
                <p>
                  {cameraState === "starting"
                    ? "Requesting camera permission..."
                    : "Camera preview inactive. Use the fallback options below."}
                </p>
              </div>
            )}
            {cameraState === "scanning" && (
              <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
                <span className="rounded-full bg-slate-900/80 px-3 py-1 text-[11px] font-semibold text-emerald-300">
                  Scanning for FindIt AI Recovery Point QR...
                </span>
              </div>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Fallback 1: Manual Recovery Point URL */}
        <form onSubmit={handleManualSubmit} className="space-y-2 border-t border-slate-100 pt-3">
          <label
            htmlFor="manual-qr-url-input"
            className="flex items-center gap-1.5 text-xs font-semibold text-[#141236]"
          >
            <Link2 className="h-3.5 w-3.5 text-[#6D28D9]" />
            Or Paste Recovery Point URL
          </label>
          <div className="flex gap-2">
            <input
              id="manual-qr-url-input"
              type="text"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="http://localhost:5173/recovery-points/1"
              className="input-field flex-1 text-xs"
            />
            <button type="submit" className="btn-primary px-3 py-1.5 text-xs">
              Open Point
            </button>
          </div>
        </form>

        {/* Fallback 2: QR Image Upload */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
          <label className="btn-secondary cursor-pointer px-3 py-1.5 text-xs">
            <Upload className="h-3.5 w-3.5" />
            <span>{decodingImage ? "Decoding QR..." : "Upload QR Image"}</span>
            <input
              type="file"
              accept="image/*"
              aria-label="Upload QR code image"
              onChange={handleImageFile}
              className="hidden"
            />
          </label>
          <span className="text-[11px] text-slate-500">
            Scanning opens public desk info only and never completes handover automatically.
          </span>
        </div>
      </div>
    </div>
  );
};
