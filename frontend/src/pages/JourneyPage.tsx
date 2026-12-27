import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Clock, MapPin, Navigation, Plus, Sparkles, Trash2 } from "lucide-react";
import { itemService } from "../services/itemService";
import { journeyService } from "../services/journeyService";
import type {
  Item,
  Journey,
  JourneyAnalysisResponse,
  JourneyEvent,
  RouteDefinition,
} from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { ScoreBar } from "../components/common/ScoreBar";
import { parseApiError } from "../utils/error";
import { formatDateTime } from "../utils/format";
import { getSavedJourneyIdsForItem, saveJourneyIdForItem } from "../utils/storage";

const SYNTHETIC_DEMO_ROUTES: RouteDefinition[] = [
  {
    route_id: "ROUTE_DEMO_BUS_101",
    route_name: "Campus Express Route 101 (DEMO DATA)",
    transport_mode: "bus",
    stops: ["College", "College Bus Stop A", "Bus Stop B", "City Bus Depot", "Railway Station"],
    is_synthetic_demo: true,
  },
];

export const JourneyPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialItemId = Number(searchParams.get("itemId")) || 0;

  const [lostItems, setLostItems] = useState<Item[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<number>(initialItemId);
  const [savedJourneys, setSavedJourneys] = useState<Journey[]>([]);
  const [activeJourney, setActiveJourney] = useState<Journey | null>(null);
  const [analysis, setAnalysis] = useState<JourneyAnalysisResponse | null>(null);

  const [journeyName, setJourneyName] = useState("Morning College Commute");
  const [stops, setStops] = useState<JourneyEvent[]>([
    {
      location: "College",
      timestamp: "2026-10-15T08:30:00Z",
      transport_mode: "bus",
      possession_confirmed: true,
    },
    {
      location: "College Bus Stop A",
      timestamp: "2026-10-15T09:00:00Z",
      transport_mode: "bus",
      possession_confirmed: null,
    },
    {
      location: "Bus Stop B",
      timestamp: "2026-10-15T09:30:00Z",
      transport_mode: "bus",
      possession_confirmed: null,
    },
  ]);

  const [newLoc, setNewLoc] = useState("");
  const [newTime, setNewTime] = useState("");
  const [newMode, setNewMode] = useState("bus");
  const [newPossession, setNewPossession] = useState("unknown");
  const [includeDemoRoutes, setIncludeDemoRoutes] = useState(true);

  const activeItemDatePrefix = () => {
    const item = lostItems.find((i) => i.id === selectedItemId);
    const raw = item?.event_time || item?.reported_at;
    if (raw) return raw.slice(0, 10);
    return new Date().toISOString().slice(0, 10);
  };

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    itemService
      .listMyItems({ report_type: "lost", page: 1, page_size: 50 })
      .then((res) => {
        if (!active) return;
        setLostItems(res.items);
        if (!selectedItemId && res.items.length > 0) {
          setSelectedItemId(res.items[0].id);
        }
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
  }, [selectedItemId]);

  useEffect(() => {
    if (!selectedItemId) return;
    const ids = getSavedJourneyIdsForItem(selectedItemId);
    if (ids.length === 0) {
      setSavedJourneys([]);
      setActiveJourney(null);
      setAnalysis(null);
      return;
    }
    Promise.all(ids.map((id) => journeyService.getJourney(id).catch(() => null)))
      .then((list) => {
        const valid = list.filter((j): j is Journey => j !== null);
        setSavedJourneys(valid);
        if (valid.length > 0) {
          const latest = valid[valid.length - 1];
          setActiveJourney(latest);
          setJourneyName(latest.journey_name);
          setStops(latest.visited_locations);
        }
      })
      .catch(() => {});
  }, [selectedItemId]);

  const addStop = () => {
    if (!newLoc.trim()) return;
    const baseDate = activeItemDatePrefix();
    const isoTs = newTime.trim()
      ? new Date(`${baseDate}T${newTime}:00`).toISOString()
      : null;
    setStops((prev) => [
      ...prev,
      {
        location: newLoc.trim(),
        timestamp: isoTs,
        transport_mode: newMode,
        possession_confirmed:
          newPossession === "yes" ? true : newPossession === "no" ? false : null,
      },
    ]);
    setNewLoc("");
    setNewTime("");
  };

  const handleSaveJourney = async () => {
    if (!selectedItemId || stops.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      let saved: Journey;
      if (activeJourney && activeJourney.item_id === selectedItemId) {
        saved = await journeyService.updateJourney(activeJourney.id, {
          journey_name: journeyName.trim() || "My Journey",
          start_location: stops[0].location,
          destination: stops[stops.length - 1].location,
          visited_locations: stops,
        });
        setSuccessMsg(`Journey #${saved.id} updated.`);
      } else {
        saved = await journeyService.createJourney({
          item_id: selectedItemId,
          journey_name: journeyName.trim() || "My Journey",
          start_location: stops[0].location,
          destination: stops[stops.length - 1].location,
          visited_locations: stops,
        });
        saveJourneyIdForItem(selectedItemId, saved.id);
        setSavedJourneys((prev) => [...prev, saved]);
        setSuccessMsg(`Journey #${saved.id} created.`);
      }
      setActiveJourney(saved);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleAnalyze = async () => {
    if (!activeJourney || analyzing) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = await journeyService.analyzeJourney(
        activeJourney.id,
        includeDemoRoutes ? SYNTHETIC_DEMO_ROUTES : []
      );
      setAnalysis(res);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#141236]">Reconstruct Your Lost Journey</h1>
        <p className="text-sm text-slate-600">
          Build a timeline of visited locations and analyze possible loss segments using the Phase 1
          JourneyReconstructionAgent.
        </p>
      </div>

      <AlertBanner
        variant="info"
        message="Timeline analysis uses only your submitted stops and stored found reports—never live GPS or real-time bus tracking. Optional route matching uses clearly labelled synthetic DEMO DATA."
      />

      {error && <AlertBanner variant="error" message={error} />}
      {successMsg && <AlertBanner variant="success" message={successMsg} />}

      {loading ? (
        <LoadingSkeleton lines={4} />
      ) : lostItems.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title="No lost items available"
          description="Submit a lost-item report first to attach and reconstruct a journey."
          action={
            <Link to="/report-lost" className="btn-primary">
              Report Lost Item
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Builder */}
          <div className="card space-y-4">
            <h2 className="text-base font-bold text-[#141236]">Journey Timeline Builder</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Lost Item</label>
                <select
                  className="input-field"
                  value={selectedItemId}
                  onChange={(e) => setSelectedItemId(Number(e.target.value))}
                >
                  {lostItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      #{it.id} — {it.item_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Journey Name
                </label>
                <input
                  type="text"
                  className="input-field"
                  value={journeyName}
                  onChange={(e) => setJourneyName(e.target.value)}
                />
              </div>
            </div>

            {savedJourneys.length > 0 && (
              <p className="text-xs text-slate-500">
                Active saved journey: #{activeJourney?.id} ({activeJourney?.start_location} &rarr;{" "}
                {activeJourney?.destination})
              </p>
            )}

            <div className="space-y-2">
              {stops.map((st, idx) => (
                <div
                  key={`${st.location}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#FAF9FE] p-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#171645] font-bold text-white">
                      {idx + 1}
                    </span>
                    <div>
                      <p className="font-semibold text-[#141236]">{st.location}</p>
                      <p className="text-slate-500">
                        {st.timestamp ? formatDateTime(st.timestamp) : "Time unknown"} &bull;{" "}
                        {st.transport_mode || "transit"}{" "}
                        {st.possession_confirmed === true && "• Had item"}
                        {st.possession_confirmed === false && "• Discovered missing"}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStops((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-rose-600 hover:text-rose-800"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-4">
              <input
                type="text"
                placeholder="Stop location"
                className="input-field sm:col-span-2"
                value={newLoc}
                onChange={(e) => setNewLoc(e.target.value)}
              />
              <input
                type="time"
                className="input-field"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
              />
              <select
                className="input-field"
                value={newPossession}
                onChange={(e) => setNewPossession(e.target.value)}
              >
                <option value="unknown">Unsure</option>
                <option value="yes">Had item</option>
                <option value="no">Missing here</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={addStop} className="btn-secondary text-xs">
                <Plus className="h-4 w-4" />
                Add Stop
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSaveJourney}
                  disabled={saving || stops.length === 0}
                  className="btn-primary text-xs"
                >
                  {saving ? "Saving..." : activeJourney ? "Update Journey" : "Save Journey"}
                </button>
                <button
                  type="button"
                  onClick={handleAnalyze}
                  disabled={!activeJourney || analyzing}
                  className="btn-navy text-xs"
                >
                  <Sparkles className="h-4 w-4" />
                  {analyzing ? "Analyzing..." : "Analyze Segments"}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={includeDemoRoutes}
                onChange={(e) => setIncludeDemoRoutes(e.target.checked)}
              />
              Check compatibility against Campus Express Route 101 (DEMO DATA)
            </label>
          </div>

          {/* Analysis Results */}
          <div className="card space-y-4">
            <h2 className="text-base font-bold text-[#141236]">Candidate Loss Segments</h2>
            {!analysis ? (
              <EmptyState
                icon={Navigation}
                title="No journey analysis run yet"
                description="Save your stops and click 'Analyze Segments' to evaluate chronological validity and candidate loss segments."
              />
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl bg-[#FAF9FE] p-4 text-xs">
                  <p className="font-semibold text-[#141236]">
                    Last Confirmed Possession:{" "}
                    {analysis.last_confirmed_possession_location || "Not specified"}
                  </p>
                  <p className="mt-1 text-slate-700">{analysis.explanation}</p>
                </div>

                {analysis.validation_warnings.length > 0 && (
                  <AlertBanner
                    variant="warning"
                    title="Timeline Validation Warnings"
                    message={analysis.validation_warnings.join("\n")}
                  />
                )}

                <div className="space-y-3">
                  {analysis.candidate_loss_segments.map((seg, idx) => (
                    <div
                      key={`${seg.from_location}-${seg.to_location}-${idx}`}
                      className="rounded-xl border border-slate-200 p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[#141236]">
                          {seg.from_location} &rarr; {seg.to_location}
                        </p>
                        <span className="flex items-center gap-1 text-xs text-slate-500">
                          <Clock className="h-3.5 w-3.5" />
                          {seg.transport_mode || "transit"}
                        </span>
                      </div>
                      <div className="mt-2">
                        <ScoreBar label="Segment Likelihood" score={seg.likelihood_score} />
                      </div>
                      <p className="mt-2 text-xs text-slate-600">{seg.explanation}</p>
                      {seg.route_matches.length > 0 && (
                        <p className="mt-1 text-[11px] font-medium text-[#10B981]">
                          Route matches: {seg.route_matches.join(", ")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
