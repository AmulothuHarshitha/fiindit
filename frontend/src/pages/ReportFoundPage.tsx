import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { UploadCloud, X } from "lucide-react";
import { itemService } from "../services/itemService";
import type { LocationCategory } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { LocationPickerSection } from "../components/common/LocationPickerSection";
import { validateRecoveryPointCoordinates } from "../components/common/RecoveryPointLocationPickerMap";
import { VoiceDescriptionInput } from "../components/common/VoiceDescriptionInput";
import { parseApiError } from "../utils/error";
import { validateImageFile } from "../utils/validation";

const CATEGORIES = [
  "bag",
  "electronics",
  "wallet",
  "keys",
  "documents",
  "accessories",
  "bottle",
  "other",
];

export const ReportFoundPage: React.FC = () => {
  const navigate = useNavigate();
  const [itemName, setItemName] = useState("");
  const [category, setCategory] = useState("bag");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("");
  const [brand, setBrand] = useState("");
  const [visibleFeaturesText, setVisibleFeaturesText] = useState("");

  // Location fields
  const [location, setLocation] = useState("");
  const [locationCategory, setLocationCategory] = useState<LocationCategory | "">("");
  const [locationDescription, setLocationDescription] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [foundDate, setFoundDate] = useState("");
  const [foundTime, setFoundTime] = useState("");
  const [notes, setNotes] = useState("");

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setError(validationErr);
      e.target.value = "";
      return;
    }
    setError(null);
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const removeImage = () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(null);
    setImagePreview(null);
    setUploadProgress(0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setConfirmation(null);

    if (itemName.trim().length < 2) {
      setError("Item name or summary must be at least 2 characters.");
      return;
    }
    if (description.trim().length < 3) {
      setError("Please provide a description (at least 3 characters).");
      return;
    }

    const hasLat = latitude.trim() !== "";
    const hasLon = longitude.trim() !== "";
    if (hasLat !== hasLon) {
      setError("Please provide both latitude and longitude, or leave both blank.");
      return;
    }
    let parsedLat: number | undefined;
    let parsedLon: number | undefined;
    if (hasLat && hasLon) {
      const checked = validateRecoveryPointCoordinates(latitude, longitude);
      if (!checked.valid || checked.latitude === undefined || checked.longitude === undefined) {
        setError(checked.error || "Coordinates must be valid (-90..90 latitude, -180..180 longitude).");
        return;
      }
      parsedLat = checked.latitude;
      parsedLon = checked.longitude;
    }

    let isoEventTime: string | undefined;
    if (foundDate || foundTime) {
      const todayLocal = new Date().toISOString().slice(0, 10);
      const datePart = foundDate || todayLocal;
      const timePart = foundTime || "09:30";
      isoEventTime = new Date(`${datePart}T${timePart}:00`).toISOString();
    }

    const combinedDescription = notes.trim()
      ? `${description.trim()} Additional notes: ${notes.trim()}`
      : description.trim();

    const visibleMarks = visibleFeaturesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    setSubmitting(true);
    try {
      const created = await itemService.createFound({
        item_name: itemName.trim(),
        category,
        description: combinedDescription,
        color: color.trim() || undefined,
        brand: brand.trim() || undefined,
        identifying_features: {
          category,
          colour: color.trim() || undefined,
          brand: brand.trim() || undefined,
          distinctive_marks: visibleMarks,
        },
        location: location.trim() || undefined,
        location_category: locationCategory || undefined,
        location_description: locationDescription.trim() || undefined,
        latitude: parsedLat,
        longitude: parsedLon,
        event_time: isoEventTime,
        image: imageFile,
        onUploadProgress: setUploadProgress,
      });

      setConfirmation(
        `Found report #${created.id} ('${created.item_name}') has been recorded and automatically checked against active lost reports from other users.`
      );
      setTimeout(() => {
        navigate("/my-reports");
      }, 800);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#141236]">Report a Found Item</h1>
        <p className="text-sm text-slate-600">
          Describe only visible exterior characteristics and approximate public location. Never
          enter personal home addresses or request private owner secrets.
        </p>
      </div>

      {error && <AlertBanner variant="error" message={error} />}
      {confirmation && <AlertBanner variant="success" message={confirmation} />}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="card space-y-4">
          <h2 className="text-base font-bold text-[#141236]">1. Item Details</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="found-item-name" className="mb-1 block text-sm font-medium text-slate-700">
                Item name / short label *
              </label>
              <input
                id="found-item-name"
                type="text"
                required
                className="input-field"
                placeholder="e.g., Dark Backpack"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="found-category" className="mb-1 block text-sm font-medium text-slate-700">
                Category
              </label>
              <select
                id="found-category"
                className="input-field"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Description *
            </label>
            <VoiceDescriptionInput
              value={description}
              onChange={setDescription}
              placeholder="e.g., Found a dark-coloured backpack near the bus stop."
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="found-color" className="mb-1 block text-sm font-medium text-slate-700">
                Colour
              </label>
              <input
                id="found-color"
                type="text"
                className="input-field"
                placeholder="e.g., Dark / Black"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="found-brand" className="mb-1 block text-sm font-medium text-slate-700">
                Brand (if visible)
              </label>
              <input
                id="found-brand"
                type="text"
                className="input-field"
                placeholder="Optional"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="found-visible" className="mb-1 block text-sm font-medium text-slate-700">
                Visible features
              </label>
              <input
                id="found-visible"
                type="text"
                className="input-field"
                placeholder="e.g., side pocket"
                value={visibleFeaturesText}
                onChange={(e) => setVisibleFeaturesText(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label htmlFor="found-notes" className="mb-1 block text-sm font-medium text-slate-700">
              Additional notes (optional)
            </label>
            <input
              id="found-notes"
              type="text"
              className="input-field"
              placeholder="e.g., Handed over to campus security desk"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="card space-y-4">
          <h2 className="text-base font-bold text-[#141236]">2. Found Location &amp; Time</h2>
          <LocationPickerSection
            mode="found"
            locationName={location}
            onLocationNameChange={setLocation}
            locationCategory={locationCategory}
            onLocationCategoryChange={setLocationCategory}
            locationDescription={locationDescription}
            onLocationDescriptionChange={setLocationDescription}
            eventDate={foundDate}
            onEventDateChange={setFoundDate}
            eventTime={foundTime}
            onEventTimeChange={setFoundTime}
            latitude={latitude}
            onLatitudeChange={setLatitude}
            longitude={longitude}
            onLongitudeChange={setLongitude}
          />
        </div>

        <div className="card space-y-4">
          <h2 className="text-base font-bold text-[#141236]">3. Upload Photograph (Optional)</h2>
          {!imagePreview ? (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-[#FAF9FE] p-6 text-center transition hover:border-[#10B981]">
              <UploadCloud className="h-8 w-8 text-[#10B981]" />
              <span className="mt-2 text-sm font-semibold text-[#141236]">
                Upload JPEG, PNG, or WebP (max 5 MB)
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleImageChange}
                className="hidden"
              />
            </label>
          ) : (
            <div className="relative inline-block">
              <img
                src={imagePreview}
                alt="Found item preview"
                className="h-44 rounded-lg border border-slate-200 object-cover"
              />
              <button
                type="button"
                aria-label="Remove selected image"
                onClick={removeImage}
                className="absolute -right-2 -top-2 rounded-full bg-rose-600 p-1 text-white shadow"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {submitting && imageFile && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-[#10B981] transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="btn-secondary"
          >
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary px-6">
            {submitting ? "Submitting Report..." : "Submit Found Report"}
          </button>
        </div>
      </form>
    </div>
  );
};
