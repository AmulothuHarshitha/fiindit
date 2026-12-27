import React, { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Calendar, Compass, MapPin, Pencil, Save, X } from "lucide-react";
import { itemService } from "../services/itemService";
import type { Item, LocationCategory } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { AuthImage } from "../components/common/AuthImage";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { LocationMap } from "../components/common/LocationMap";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";
import { formatDateTime } from "../utils/format";

const LOCATION_CATEGORIES: LocationCategory[] = [
  "College",
  "Bus",
  "Railway Station",
  "Public Place",
  "Other",
];

export const ItemDetailsPage: React.FC = () => {
  const { itemId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const numericId = Number(itemId);

  const [item, setItem] = useState<Item | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(searchParams.get("edit") === "1");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const [itemName, setItemName] = useState("");
  const [category, setCategory] = useState("");
  const [color, setColor] = useState("");
  const [brand, setBrand] = useState("");
  const [description, setDescription] = useState("");
  const [locationName, setLocationName] = useState("");
  const [locationCategory, setLocationCategory] = useState<string>("");
  const [locationDescription, setLocationDescription] = useState("");

  useEffect(() => {
    if (!numericId) {
      setError("Invalid item ID.");
      setLoading(false);
      return;
    }
    let active = true;
    itemService
      .getItem(numericId)
      .then((res) => {
        if (!active) return;
        setItem(res);
        setItemName(res.item_name);
        setCategory(res.category || "");
        setColor(res.color || "");
        setBrand(res.brand || "");
        setDescription(res.description);
        setLocationName(res.location || "");
        setLocationCategory(res.location_category || "");
        setLocationDescription(res.location_description || "");
      })
      .catch((err) => {
        if (active) setError(parseApiError(err).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [numericId]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || saving) return;
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const updated = await itemService.updateItem(item.id, {
        item_name: itemName.trim(),
        category: category.trim() || undefined,
        color: color.trim() || undefined,
        brand: brand.trim() || undefined,
        description: description.trim(),
        location: locationName.trim() || undefined,
        location_category: locationCategory || undefined,
        location_description: locationDescription.trim() || undefined,
      });
      setItem(updated);
      setEditing(false);
      if (searchParams.has("edit")) {
        searchParams.delete("edit");
        setSearchParams(searchParams, { replace: true });
      }
      setSaveMessage("Report updated successfully.");
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <LoadingSkeleton lines={5} />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Link to="/my-reports" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]">
          <ArrowLeft className="h-4 w-4" />
          Back to My Reports
        </Link>
        <AlertBanner variant="error" message={error || "Item not found."} />
      </div>
    );
  }

  const mapPoints =
    item.latitude !== null &&
    item.latitude !== undefined &&
    item.longitude !== null &&
    item.longitude !== undefined
      ? [
          {
            label: item.report_type === "lost" ? "Lost Item Location" : "Found Item Location",
            locationName: item.location,
            latitude: item.latitude,
            longitude: item.longitude,
            role: item.report_type,
            isApproximate: false,
          },
        ]
      : [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/my-reports" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]">
          <ArrowLeft className="h-4 w-4" />
          Back to My Reports
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {item.status !== "closed" && item.status !== "returned" && (
            <button
              type="button"
              onClick={() => {
                setSaveMessage(null);
                setError(null);
                setEditing((v) => !v);
              }}
              className="btn-secondary text-xs"
            >
              {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
              {editing ? "Cancel Edit" : "Edit Report"}
            </button>
          )}
          {item.report_type === "lost" && (
            <Link to={`/search?itemId=${item.id}`} className="btn-primary text-xs">
              <Compass className="h-4 w-4" />
              Run AI Match Search
            </Link>
          )}
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} />}
      {saveMessage && <AlertBanner variant="success" message={saveMessage} />}

      {editing && (
        <form onSubmit={handleSaveEdit} className="card space-y-4">
          <h2 className="text-base font-bold text-[#141236]">Edit Report Details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="edit-item-name" className="mb-1 block text-xs font-semibold text-slate-700">
                Item Name
              </label>
              <input
                id="edit-item-name"
                type="text"
                required
                minLength={2}
                maxLength={150}
                className="input-field"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="edit-item-category" className="mb-1 block text-xs font-semibold text-slate-700">
                Category
              </label>
              <input
                id="edit-item-category"
                type="text"
                className="input-field"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="edit-item-color" className="mb-1 block text-xs font-semibold text-slate-700">
                Colour
              </label>
              <input
                id="edit-item-color"
                type="text"
                className="input-field"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="edit-item-brand" className="mb-1 block text-xs font-semibold text-slate-700">
                Brand
              </label>
              <input
                id="edit-item-brand"
                type="text"
                className="input-field"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="edit-item-location" className="mb-1 block text-xs font-semibold text-slate-700">
                Location Name
              </label>
              <input
                id="edit-item-location"
                type="text"
                className="input-field"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="edit-item-location-cat" className="mb-1 block text-xs font-semibold text-slate-700">
                Location Category
              </label>
              <select
                id="edit-item-location-cat"
                className="input-field"
                value={locationCategory}
                onChange={(e) => setLocationCategory(e.target.value)}
              >
                <option value="">Unspecified</option>
                {LOCATION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="edit-item-location-desc" className="mb-1 block text-xs font-semibold text-slate-700">
              Location Notes
            </label>
            <input
              id="edit-item-location-desc"
              type="text"
              className="input-field"
              value={locationDescription}
              onChange={(e) => setLocationDescription(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="edit-item-description" className="mb-1 block text-xs font-semibold text-slate-700">
              Description
            </label>
            <textarea
              id="edit-item-description"
              required
              minLength={3}
              rows={3}
              className="input-field"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary text-xs">
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Report Changes"}
            </button>
          </div>
        </form>
      )}

      <div className="card grid gap-6 md:grid-cols-2">
        <AuthImage
          key={`detail-${item.id}-${item.image_url || ""}`}
          itemId={item.id}
          hasImage={item.has_image}
          imageUrl={item.image_url}
          alt={item.item_name}
          className="h-64 w-full rounded-xl object-cover"
        />

        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h1 className="text-2xl font-bold text-[#141236]">{item.item_name}</h1>
              <p className="text-xs text-slate-500">
                Report #{item.id} &bull; {item.category || "Uncategorized"} &bull;{" "}
                {item.color || "Colour unspecified"}
              </p>
            </div>
            <div className="flex gap-1.5">
              <StatusBadge value={item.report_type} />
              <StatusBadge value={item.status} />
            </div>
          </div>

          <p className="text-sm text-slate-700">{item.description}</p>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-[#141236]">
              <MapPin className="h-4 w-4 text-[#6D28D9]" />
              Location: {item.location || "Location not provided"}
              {item.location_category && (
                <span className="ml-1 rounded bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
                  {item.location_category}
                </span>
              )}
            </p>
            {item.location_description && (
              <p className="text-slate-600">Details: {item.location_description}</p>
            )}
            <p className="flex items-center gap-1.5 text-slate-600">
              <Calendar className="h-4 w-4 text-[#10B981]" />
              Event time: {formatDateTime(item.event_time || item.reported_at)}
            </p>
          </div>
        </div>
      </div>

      <div className="card space-y-3">
        <h2 className="text-base font-bold text-[#141236]">Reported Location Map</h2>
        <LocationMap points={mapPoints} />
      </div>
    </div>
  );
};
