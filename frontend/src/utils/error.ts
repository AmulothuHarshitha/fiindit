import axios from "axios";
import type { ParsedApiError } from "../types";

export function parseApiError(error: unknown): ParsedApiError {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    const data = error.response?.data as
      | { error?: { code?: string; message?: string; details?: Record<string, unknown> }; detail?: string }
      | undefined;

    if (data?.error) {
      return {
        status,
        code: data.error.code || "API_ERROR",
        message: data.error.message || "Request failed.",
        details: data.error.details,
      };
    }
    if (typeof data?.detail === "string") {
      return { status, code: "API_ERROR", message: data.detail };
    }
    if (!error.response) {
      return {
        status: 0,
        code: "NETWORK_ERROR",
        message: "Cannot reach the FindIt AI backend server. Check that FastAPI is running.",
      };
    }
    return {
      status,
      code: "HTTP_ERROR",
      message: error.message || `Request failed with status ${status}.`,
    };
  }
  if (error instanceof Error) {
    return { status: 0, code: "CLIENT_ERROR", message: error.message };
  }
  return { status: 0, code: "UNKNOWN_ERROR", message: "An unexpected error occurred." };
}
