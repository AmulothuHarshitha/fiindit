import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Trash2, UploadCloud, X } from "lucide-react";
import { itemService } from "../services/itemService";
import { journeyService } from "../services/journeyService";
import type { JourneyEvent, LocationCategory, PrivateFeatureInput } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { LocationPickerSection } from "../components/common/LocationPickerSection";
import { validateRecoveryPointCoordinates } from "../components/common/RecoveryPointLocationPickerMap";
import { VoiceDescriptionInput } from "../components/common/VoiceDescriptionInput";
import { parseApiError } from "../utils/error";
import { saveJourneyIdForItem } from "../utils/storage";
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

export const ReportLostPage: React.FC = () => {
  const navigate = useNavigate();
  const [itemName, setItemName] = useState("");
  const [category, setCategory] = useState("bag");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("");
  const [brand, setBrand] = useState("");
  const [accessoriesText, setAccessoriesText] = useState("");
  const [marksText, setMarksText] = useState("");

  // Location fields
  const [location, setLocation] = useState("");
  const [locationCategory, setLocationCategory] = useState<LocationCategory | "">("");
  const [locationDescription, setLocationDescription] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("");

  // Private ownership verification features
  const [privateQuestion, setPrivateQuestion] = useState(
    "What distinctive private detail or accessory is on your item?"
  );
  const [privateAnswer, setPrivateAnswer] = useState("");

  // Optional journey stops
  const [stops, setStops] = useState<JourneyEvent[]>([]);
  const [newStopLoc, setNewStopLoc] = useState("");
  const [newStopTime, setNewStopTime] = useState("");
  const [newStopMode] = useState("bus");
  const [newStopConfirmed, setNewStopConfirmed] = useState<string>("unknown");

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<string | null>(null);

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

  const addStop = () => {
    if (!newStopLoc.trim()) return;
    let isoTime: string | null = null;
    if (newStopTime.trim()) {
      const baseDate = eventDate || new Date().toISOString().slice(0, 10);
      isoTime = new Date(`${baseDate}T${newStopTime}:00`).toISOString();
    }
    setStops((prev) => [
      ...prev,
      {
        location: newStopLoc.trim(),
        timestamp: isoTime,
        transport_mode: newStopMode || null,
        possession_confirmed:
          newStopConfirmed === "yes" ? true : newStopConfirmed === "no" ? false : null,
      },
    ]);
    setNewStopLoc("");
    setNewStopTime("");
    setNewStopConfirmed("unknown");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (itemName.trim().length < 2) {
      setError("Item name must be at least 2 characters.");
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
    if (eventDate || eventTime) {
      const todayLocal = new Date().toISOString().slice(0, 10);
      const datePart = eventDate || todayLocal;
      const timePart = eventTime || "09:00";
      isoEventTime = new Date(`${datePart}T${timePart}:00`).toISOString();
    }

    const accessories = accessoriesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const distinctive_marks = marksText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const privateFeatures: PrivateFeatureInput[] = [];
    if (privateAnswer.trim()) {
      privateFeatures.push({
        feature_id: "pf_primary",
        question: privateQuestion.trim() || "What private detail identifies your item?",
        answer: privateAnswer.trim(),
      });
    }

    setSubmitting(true);
    try {
      const created = await itemService.createLost({
        item_name: itemName.trim(),
        category,
        description: description.trim(),
        color: color.trim() || undefined,
        brand: brand.trim() || undefined,
        identifying_features: {
          category,
          colour: color.trim() || undefined,
          brand: brand.trim() || undefined,
          accessories,
          distinctive_marks,
        },
        private_features: privateFeatures,
        location: location.trim() || undefined,
        location_category: locationCategory || undefined,
        location_description: locationDescription.trim() || undefined,
        latitude: parsedLat,
        longitude: parsedLon,
        event_time: isoEventTime,
        image: imageFile,
        onUploadProgress: setUploadProgress,
      });

      if (stops.length > 0) {
        const journey = await journeyService.createJourney({
          item_id: created.id,
          journey_name: `${created.item_name} Journey`,
          start_location: stops[0].location,
          destination: stops[stops.length - 1].location,
          visited_locations: stops,
        });
        saveJourneyIdForItem(created.id, journey.id);
      }

      setSuccessInfo(`Lost report #${created.id} saved.`);
      navigate(`/search?itemId=${created.id}`, {
        state: { newlyCreatedItem: created },
      });
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#141236]">Report a Lost Item</h1>
        <p className="text-sm text-slate-600">
          Provide visual, descriptive, and approximate location details so AI can evaluate
          matching candidates accurately.
        </p>
      </div>

      {error && <AlertBanner variant="error" message={error} />}
      {successInfo && <AlertBanner variant="success" message={successInfo} />}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="card space-y-4">
          <h2 className="text-base font-bold text-[#141236]">1. Item Details</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lost-item-name" className="mb-1 block text-sm font-medium text-slate-700">
                Item name *
              </label>
              <input
                id="lost-item-name"
                type="text"
                required
                className="input-field"
                placeholder="e.g., Black Laptop Bag"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="lost-category" className="mb-1 block text-sm font-medium text-slate-700">
                Category
              </label>
              <select
                id="lost-category"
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
              placeholder="e.g., Black laptop bag with a red keychain, lost on the college bus."
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lost-color" className="mb-1 block text-sm font-medium text-slate-700">
                Colour
              </label>
              <input
                id="lost-color"
                type="text"
                className="input-field"
                placeholder="e.g., Black"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="lost-brand" className="mb-1 block text-sm font-medium text-slate-700">
                Brand (if known)
              </label>
              <input
                id="lost-brand"
                type="text"
                className="input-field"
                placeholder="e.g., Dell, Wildcraft"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lost-accessories" className="mb-1 block text-sm font-medium text-slate-700">
                Visible accessories (comma-separated)
              </label>
              <input
                id="lost-accessories"
                type="text"
                className="input-field"
                placeholder="e.g., red keychain, luggage tag"
                value={accessoriesText}
                onChange={(e) => setAccessoriesText(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="lost-marks" className="mb-1 block text-sm font-medium text-slate-700">
                Distinctive characteristics (comma-separated)
              </label>
              <input
                id="lost-marks"
                type="text"
                className="input-field"
                placeholder="e.g., side water-bottle pocket, small scratch"
                value={marksText}
                onChange={(e) => setMarksText(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Image Upload */}
        <div className="card space-y-4">
          <h2 className="text-base font-bold text-[#141236]">2. Item Photograph (Optional)</h2>
          {!imagePreview ? (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-[#FAF9FE] p-6 text-center transition hover:border-[#6D28D9]">
              <UploadCloud className="h-8 w-8 text-[#6D28D9]" />
              <span className="mt-2 text-sm font-semibold text-[#141236]">
                Click to upload JPEG, PNG, or WebP (max 5 MB)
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
                alt="Lost item preview"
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
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-600">
                <span>Uploading photograph...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-[#6D28D9] transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Location, Time & Optional Journey */}
        <div className="card space-y-5">
          <h2 className="text-base font-bold text-[#141236]">3. Location, Time &amp; Journey</h2>

          <LocationPickerSection
            mode="lost"
            locationName={location}
            onLocationNameChange={setLocation}
            locationCategory={locationCategory}
            onLocationCategoryChange={setLocationCategory}
            locationDescription={locationDescription}
            onLocationDescriptionChange={setLocationDescription}
            eventDate={eventDate}
            onEventDateChange={setEventDate}
            eventTime={eventTime}
            onEventTimeChange={setEventTime}
            latitude={latitude}
            onLatitudeChange={setLatitude}
            longitude={longitude}
            onLongitudeChange={setLongitude}
          />

          <div className="border-t border-slate-200 pt-4">
            <p className="text-sm font-semibold text-[#141236]">
              Additional Visited Stops (Optional)
            </p>
            <p className="text-xs text-slate-500">
              Add stops from your commute to provide extra checkpoint context for matching.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-5">
              <input
                type="text"
                placeholder="Stop name (e.g., Bus Stop B)"
                className="input-field sm:col-span-2"
                value={newStopLoc}
                onChange={(e) => setNewStopLoc(e.target.value)}
              />
              <input
                type="time"
                className="input-field"
                value={newStopTime}
                onChange={(e) => setNewStopTime(e.target.value)}
              />
              <select
                className="input-field"
                value={newStopConfirmed}
                onChange={(e) => setNewStopConfirmed(e.target.value)}
              >
                <option value="unknown">Possession unsure</option>
                <option value="yes">Had item here</option>
                <option value="no">Discovered missing</option>
              </select>
              <button type="button" onClick={addStop} className="btn-secondary">
                <Plus className="h-4 w-4" />
                Add Stop
              </button>
            </div>
            {stops.length > 0 && (
              <ul className="mt-3 space-y-2">
                {stops.map((st, idx) => (
                  <li
                    key={`${st.location}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>{idx + 1}. {st.location}</strong>{" "}
                      {st.possession_confirmed === true && "(Confirmed had item)"}
                      {st.possession_confirmed === false && "(Discovered missing)"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setStops((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-600 hover:text-rose-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Private Verification Detail */}
        <div className="card space-y-4">
          <h2 className="text-base font-bold text-[#141236]">
            4. Private Ownership Detail (Protected)
          </h2>
          <p className="text-xs text-slate-600">
            Stored strictly as a salted PBKDF2 hash on the server and never exposed to finders or
            other users.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pf-question" className="mb-1 block text-sm font-medium text-slate-700">
                Verification question
              </label>
              <input
                id="pf-question"
                type="text"
                className="input-field"
                value={privateQuestion}
                onChange={(e) => setPrivateQuestion(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="pf-answer" className="mb-1 block text-sm font-medium text-slate-700">
                Private answer (optional now, can set at verification)
              </label>
              <input
                id="pf-answer"
                type="password"
                className="input-field"
                placeholder="e.g., Red keychain"
                value={privateAnswer}
                onChange={(e) => setPrivateAnswer(e.target.value)}
              />
            </div>
          </div>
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
            {submitting ? "Submitting Report..." : "Submit Lost Report & Find Matches"}
          </button>
        </div>
      </form>
    </div>
  );
};
