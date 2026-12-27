import axios from "axios";
import { tokenStorage } from "../utils/storage";

function resolveApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    const isBrowserLocal = host === "localhost" || host === "127.0.0.1";
    const isConfiguredLocal =
      !configured ||
      configured.includes("127.0.0.1") ||
      configured.includes("localhost");

    // If opened via local network IP (e.g., 192.168.x.x:5173), point backend to same LAN IP:8000
    if (host && !isBrowserLocal && isConfiguredLocal) {
      return `${window.location.protocol}//${host}:8000`;
    }
    if (!configured && host) {
      return `${window.location.protocol}//${host}:8000`;
    }
  }
  return configured || "http://127.0.0.1:8000";
}

export const API_BASE_URL = resolveApiBaseUrl();
export const API_V1_PREFIX =
  import.meta.env.VITE_API_V1_PREFIX || "/api/v1";

export const AUTH_EXPIRED_EVENT = "findit:auth-expired";

export const rootApi = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
});

export const apiClient = axios.create({
  baseURL: `${API_BASE_URL}${API_V1_PREFIX}`,
  timeout: 60000,
});

apiClient.interceptors.request.use((config) => {
  const token = tokenStorage.getToken();
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url: string = error?.config?.url || "";
    const isAuthEndpoint =
      url.includes("/auth/login") || url.includes("/auth/register");

    if (status === 401 && !isAuthEndpoint && tokenStorage.getToken()) {
      tokenStorage.clear();
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
    }
    return Promise.reject(error);
  }
);
