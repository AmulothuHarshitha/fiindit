import { apiClient } from "./api";
import type {
  Item,
  ItemAttributes,
  ItemReportType,
  ItemStatus,
  PaginatedResponse,
  PrivateFeatureInput,
} from "../types";

export interface ItemSubmitPayload {
  item_name: string;
  description: string;
  category?: string;
  color?: string;
  brand?: string;
  identifying_features?: ItemAttributes;
  private_features?: PrivateFeatureInput[];
  location?: string;
  location_category?: string;
  location_description?: string;
  latitude?: number;
  longitude?: number;
  event_time?: string;
  image?: File | null;
  onUploadProgress?: (percent: number) => void;
}

function buildItemFormData(payload: ItemSubmitPayload, includePrivate: boolean): FormData {
  const form = new FormData();
  form.append("item_name", payload.item_name);
  form.append("description", payload.description);
  if (payload.category) form.append("category", payload.category);
  if (payload.color) form.append("color", payload.color);
  if (payload.brand) form.append("brand", payload.brand);
  if (payload.identifying_features) {
    form.append("identifying_features", JSON.stringify(payload.identifying_features));
  }
  if (includePrivate && payload.private_features && payload.private_features.length > 0) {
    form.append("private_features", JSON.stringify(payload.private_features));
  }
  if (payload.location) form.append("location", payload.location);
  if (payload.location_category) form.append("location_category", payload.location_category);
  if (payload.location_description) form.append("location_description", payload.location_description);
  if (payload.latitude !== undefined && !Number.isNaN(payload.latitude)) {
    form.append("latitude", String(payload.latitude));
  }
  if (payload.longitude !== undefined && !Number.isNaN(payload.longitude)) {
    form.append("longitude", String(payload.longitude));
  }
  if (payload.event_time) form.append("event_time", payload.event_time);
  if (payload.image) form.append("image", payload.image);
  return form;
}

export const itemService = {
  async createLost(payload: ItemSubmitPayload): Promise<Item> {
    const form = buildItemFormData(payload, true);
    const res = await apiClient.post<Item>("/items/lost", form, {
      onUploadProgress: (evt) => {
        if (payload.onUploadProgress && evt.total) {
          payload.onUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      },
    });
    return res.data;
  },

  async createFound(payload: ItemSubmitPayload): Promise<Item> {
    const form = buildItemFormData(payload, false);
    const res = await apiClient.post<Item>("/items/found", form, {
      onUploadProgress: (evt) => {
        if (payload.onUploadProgress && evt.total) {
          payload.onUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      },
    });
    return res.data;
  },

  async listMyItems(params?: {
    report_type?: ItemReportType;
    category?: string;
    status?: ItemStatus;
    page?: number;
    page_size?: number;
  }): Promise<PaginatedResponse<Item>> {
    const res = await apiClient.get<PaginatedResponse<Item>>("/items", { params });
    return res.data;
  },

  async getItem(itemId: number): Promise<Item> {
    const res = await apiClient.get<Item>(`/items/${itemId}`);
    return res.data;
  },

  async updateItem(
    itemId: number,
    payload: {
      item_name?: string;
      category?: string;
      description?: string;
      color?: string;
      brand?: string;
      location?: string;
      location_category?: string;
      location_description?: string;
      latitude?: number;
      longitude?: number;
      event_time?: string;
    }
  ): Promise<Item> {
    const res = await apiClient.put<Item>(`/items/${itemId}`, payload);
    return res.data;
  },

  async fetchItemImageBlobUrl(itemId: number, versionToken?: string | null): Promise<string> {
    const res = await apiClient.get<Blob>(`/items/${itemId}/image`, {
      params: versionToken ? { v: versionToken } : undefined,
      headers: {
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
      responseType: "blob",
    });
    return URL.createObjectURL(res.data);
  },

  async fetchAuthorizedImageBlobUrl(endpointUrl: string): Promise<string> {
    const path = endpointUrl.startsWith("/api/v1/")
      ? endpointUrl.slice("/api/v1".length)
      : endpointUrl;
    const res = await apiClient.get<Blob>(path, {
      headers: {
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
      responseType: "blob",
    });
    return URL.createObjectURL(res.data);
  },

  async closeItem(itemId: number): Promise<Item> {
    const res = await apiClient.post<Item>(`/items/${itemId}/close`);
    return res.data;
  },

  async deleteItem(itemId: number): Promise<{ message: string }> {
    const res = await apiClient.delete<{ message: string }>(`/items/${itemId}`);
    return res.data;
  },
};
