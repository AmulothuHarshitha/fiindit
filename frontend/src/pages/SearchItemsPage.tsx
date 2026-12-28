import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Compass,
  Expand,
  Filter,
  MapPin,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { itemService } from "../services/itemService";
import { matchService } from "../services/matchService";
import type {
  ExpandSearchResponse,
  Item,
  MatchItemSummary,
  MatchSearchResponse,
  RouteDefinition,
} from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { AuthImage } from "../components/common/AuthImage";
import { EmptyState } from "../components/common/EmptyState";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { ScoreBar } from "../components/common/ScoreBar";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";
import { areFrontendCategoriesCompatible } from "../utils/category";
import { formatDateTime, formatScorePercent, formatTierLabel } from "../utils/format";

const DEMO_ROUTES: RouteDefinition[] = [
  {
    route_id: "ROUTE_DEMO_BUS_101",
    route_name: "Campus Express Route 101 (DEMO DATA)",
    transport_mode: "bus",
    stops: ["College", "College Bus Stop A", "Bus Stop B", "City Bus Depot", "Railway Station"],
    adjacent_locations: {
      College: ["College Bus Stop A"],
      "College Bus Stop A": ["College", "Bus Stop B"],
      "Bus Stop B": ["College Bus Stop A", "City Bus Depot"],
    },
    is_synthetic_demo: true,
  },
];

export const SearchItemsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialItemId = Number(searchParams.get("itemId")) || 0;

  const [lostItems, setLostItems] = useState<Item[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<number>(initialItemId);
  const [loadingItems, setLoadingItems] = useState(true);

  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<MatchSearchResponse | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Adaptive Search Expansion state
  const [expanding, setExpanding] = useState(false);
  const [expandRadius, setExpandRadius] = useState(1.0);
  const [expandHours, setExpandHours] = useState(2.0);
  const [useDemoRoute, setUseDemoRoute] = useState(false);
  const [expandResult, setExpandResult] = useState<ExpandSearchResponse | null>(null);

  // Client-side filter & sort controls over returned match results
  const [textFilter, setTextFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [tierFilter, setTierFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"score" | "recent">("score");

  useEffect(() => {
    let active = true;
    itemService
      .listMyItems({ report_type: "lost", page: 1, page_size: 50 })
      .then((res) => {
        if (!active) return;
        setLostItems(res.items);
        setSelectedItemId((curr) => (curr || (res.items[0]?.id ?? 0)));
      })
      .catch((err) => {
        if (active) setSearchError(parseApiError(err).message);
      })
      .finally(() => {
        if (active) setLoadingItems(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedItem = useMemo(
    () => lostItems.find((i) => i.id === selectedItemId) || null,
    [lostItems, selectedItemId]
  );

  // Load any matches that were automatically detected & persisted for this lost item
  useEffect(() => {
    if (!selectedItemId) return;
    let active = true;
    matchService
      .getMyMatches(selectedItemId)
      .then((res) => {
        if (!active) return;
        const persisted = res.lost_matches || [];
        if (persisted.length > 0) {
          setSearchResult({
            lost_item_id: selectedItemId,
            matches: persisted,
            warnings: [],
            message: `Loaded ${persisted.length} potential match(es) detected for this lost item.`,
            ownership_note:
              "Match score ranks candidate similarity only and never proves ownership. Visual similarity does not prove identical physical ownership.",
          });
        } else {
          setSearchResult(null);
        }
      })
      .catch(() => {
        // Ignore if not yet available; manual search button remains ready
      });
    return () => {
      active = false;
    };
  }, [selectedItemId]);

  const handleRunSearch = async () => {
    const targetItemId = selectedItemId;
    if (!targetItemId || searching) return;
    setSearching(true);
    setSearchError(null);
    setSearchParams({ itemId: String(targetItemId) });
    try {
      const res = await matchService.searchMatches(targetItemId);
      setSearchResult((prev) => (res.lost_item_id === targetItemId ? res : prev));
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.status === 503) {
        setSearchError(
          `AI Models Unavailable (503): ${parsed.message}`
        );
      } else {
        setSearchError(parsed.message);
      }
      setSearchResult(null);
    } finally {
      setSearching(false);
    }
  };

  const handleExpandSearch = async () => {
    if (!selectedItemId || expanding) return;
    setExpanding(true);
    setSearchError(null);
    try {
      const res = await matchService.expandSearch(selectedItemId, {
        initial_radius_km: expandRadius,
        initial_time_window_hours: expandHours,
        max_levels: 4,
        min_candidates_desired: 1,
        routes: useDemoRoute ? DEMO_ROUTES : [],
      });
      setExpandResult(res);
    } catch (err) {
      setSearchError(parseApiError(err).message);
    } finally {
      setExpanding(false);
    }
  };

  const filteredMatches = useMemo<MatchItemSummary[]>(() => {
    if (!searchResult) return [];
    const query = textFilter.trim().toLowerCase();
    const locQuery = locationFilter.trim().toLowerCase();
    const list = searchResult.matches.filter((m) => {
      if (
        !areFrontendCategoriesCompatible(
          selectedItem?.category || m.lost_item_preview?.category,
          m.found_item_preview?.category,
          selectedItem?.item_name || m.lost_item_preview?.item_name,
          m.found_item_preview?.item_name,
          selectedItem?.description || m.lost_item_preview?.description,
          m.found_item_preview?.description
        )
      ) {
        return false;
      }
      if (tierFilter !== "all" && m.candidate_tier !== tierFilter) return false;
      if (query) {
        const previewText = [
          m.found_item_preview?.item_name || "",
          m.found_item_preview?.description || "",
          m.found_item_preview?.category || "",
          m.found_item_preview?.color || "",
          m.explanation,
          String(m.found_item_id),
        ]
          .join(" ")
          .toLowerCase();
        if (!previewText.includes(query)) {
          return false;
        }
      }
      if (locQuery) {
        const fLoc = (m.location_context?.found_location?.location_name || "").toLowerCase();
        const fCat = (m.location_context?.found_location?.location_category || "").toLowerCase();
        if (!fLoc.includes(locQuery) && !fCat.includes(locQuery)) {
          return false;
        }
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "recent") {
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      return b.overall_score - a.overall_score;
    });
  }, [searchResult, selectedItem?.category, textFilter, locationFilter, tierFilter, sortBy]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#141236]">AI-Powered Item Discovery</h1>
        <p className="text-sm text-slate-600">
          Select one of your lost-item reports to run the Phase 1 multi-agent Orchestrator across
          active found reports.
        </p>
      </div>

      {/* Lost Item Selector & Trigger */}
      <div className="card space-y-4">
        {loadingItems ? (
          <LoadingSkeleton lines={2} />
        ) : lostItems.length === 0 ? (
          <EmptyState
            icon={Compass}
            title="No lost-item reports found"
            description="Create a lost-item report first before running AI discovery."
            action={
              <Link to="/report-lost" className="btn-primary">
                Report Lost Item
              </Link>
            }
          />
        ) : (
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex-1">
              <label
                htmlFor="select-lost-item"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Your Lost Item Report
              </label>
              <select
                id="select-lost-item"
                className="input-field"
                value={selectedItemId}
                onChange={(e) => {
                  setSelectedItemId(Number(e.target.value));
                  setSearchResult(null);
                  setExpandResult(null);
                }}
              >
                {lostItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    #{item.id} — {item.item_name} ({item.location || "Location not provided"})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleRunSearch}
              disabled={!selectedItemId || searching}
              className="btn-primary px-6"
            >
              <Sparkles className="h-4 w-4" />
              {searching ? "Analyzing with AI Agents..." : "Run AI Matching Search"}
            </button>
          </div>
        )}

        {selectedItem && (
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-[#FAF9FE] p-4">
            <AuthImage
              key={`search-${selectedItem.id}-${selectedItem.image_url || ""}`}
              itemId={selectedItem.id}
              hasImage={selectedItem.has_image}
              imageUrl={selectedItem.image_url}
              alt={selectedItem.item_name}
              className="h-20 w-20 shrink-0 rounded-lg object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold text-[#141236]">{selectedItem.item_name}</p>
                <StatusBadge value={selectedItem.status} />
              </div>
              <p className="mt-1 text-xs text-slate-600">{selectedItem.description}</p>
              <p className="mt-1 text-xs text-slate-500">
                Location: {selectedItem.location || "Location not provided"}
                {selectedItem.location_category ? ` (${selectedItem.location_category})` : ""} &bull;
                Category: {selectedItem.category || "Not specified"} &bull; Colour:{" "}
                {selectedItem.color || "Not specified"}
              </p>
            </div>
          </div>
        )}
      </div>

      {searchError && (
        <AlertBanner variant="error" title="Matching Error" message={searchError} />
      )}

      {searching && (
        <div className="space-y-4">
          <LoadingSkeleton lines={4} />
          <LoadingSkeleton lines={4} />
        </div>
      )}

      {/* Search Results */}
      {searchResult && !searching && (
        <section className="space-y-4">
          <AlertBanner
            variant="info"
            title="Potential Match – Verification Required"
            message={searchResult.ownership_note}
          />

          {searchResult.warnings.length > 0 && (
            <AlertBanner
              variant="warning"
              title="Agent Notices"
              message={searchResult.warnings.join("\n")}
            />
          )}

          {searchResult.matches.length === 0 ? (
            <EmptyState
              icon={Compass}
              title="No matching found reports yet"
              description={searchResult.message}
            />
          ) : (
            <>
              {/* Filter & Sort Bar */}
              <div className="card flex flex-wrap items-center justify-between gap-3 py-3.5">
                <div className="flex flex-wrap items-center gap-3">
                  <Filter className="h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    placeholder="Filter explanation or found ID..."
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    value={textFilter}
                    onChange={(e) => setTextFilter(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="Filter by found location..."
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    value={locationFilter}
                    onChange={(e) => setLocationFilter(e.target.value)}
                  />
                  <select
                    aria-label="Filter candidate tier"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    value={tierFilter}
                    onChange={(e) => setTierFilter(e.target.value)}
                  >
                    <option value="all">All tiers</option>
                    <option value="strong_candidate">Strong Candidate</option>
                    <option value="possible_candidate">Possible Candidate</option>
                    <option value="manual_review">Manual Review</option>
                    <option value="weak_candidate">Weak Candidate</option>
                  </select>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-slate-600">Sort by:</span>
                  <select
                    aria-label="Sort matches"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as "score" | "recent")}
                  >
                    <option value="score">Highest Match Score</option>
                    <option value="recent">Most Recent</option>
                  </select>
                </div>
              </div>

              {/* Match Cards */}
              {filteredMatches.length === 0 ? (
                <EmptyState
                  icon={Compass}
                  title="No compatible matching candidates"
                  description="No found-item reports match this item's category and current filters."
                />
              ) : (
                <div className="grid gap-5 lg:grid-cols-2">
                  {filteredMatches.map((match) => (
                  <article key={match.match_id} className="card flex flex-col justify-between gap-4">
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wider text-[#6D28D9]">
                            Potential Match – Verification Required
                          </p>
                          <h3 className="mt-0.5 text-lg font-bold text-[#141236]">
                            {match.found_item_preview?.item_name ||
                              `Found Report #${match.found_item_id}`}{" "}
                            <span className="text-sm font-normal text-slate-500">
                              (Match #{match.match_id})
                            </span>
                          </h3>
                          {match.found_item_preview && (
                            <p className="mt-1 text-xs text-slate-700">
                              {match.found_item_preview.description}
                              {match.found_item_preview.category
                                ? ` • Category: ${match.found_item_preview.category}`
                                : ""}
                              {match.found_item_preview.color
                                ? ` • Color: ${match.found_item_preview.color}`
                                : ""}
                            </p>
                          )}
                          <p className="text-xs text-slate-500">
                            Evaluated {formatDateTime(match.created_at)} &bull; Evidence coverage:{" "}
                            {formatScorePercent(match.evidence_coverage)}
                          </p>
                          {match.location_context?.found_location && (
                            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                              <MapPin className="h-3.5 w-3.5 text-[#10B981]" />
                              <span>
                                Found near:{" "}
                                <strong>
                                  {match.location_context.found_location.location_name ||
                                    "Location not provided"}
                                </strong>
                                {match.location_context.found_location.location_category
                                  ? ` (${match.location_context.found_location.location_category})`
                                  : ""}
                              </span>
                              {match.location_context.distance_km !== null &&
                                match.location_context.distance_km !== undefined && (
                                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                                    ~{match.location_context.distance_km} km away
                                  </span>
                                )}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="text-2xl font-extrabold text-[#141236]">
                            {formatScorePercent(match.overall_score)}
                          </span>
                          <div className="mt-1 flex justify-end gap-1.5">
                            <StatusBadge
                              value={match.candidate_tier}
                              label={formatTierLabel(match.candidate_tier)}
                            />
                            <StatusBadge value={match.status} />
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-2.5 rounded-xl bg-[#FAF9FE] p-4 sm:grid-cols-2">
                        <ScoreBar label="Visual Similarity" score={match.signals.image} />
                        <ScoreBar label="Semantic Description" score={match.signals.semantic} />
                        <ScoreBar label="Attribute Match" score={match.signals.attributes} />
                        <ScoreBar label="Journey Fit" score={match.signals.journey} />
                        <ScoreBar label="Location & Time" score={match.signals.location_time} />
                      </div>

                      {match.conflicting_attributes.length > 0 && (
                        <AlertBanner
                          variant="warning"
                          title="Conflicting Evidence"
                          message={match.conflicting_attributes.join("; ")}
                        />
                      )}

                      <div className="rounded-lg border border-slate-200 p-3 text-xs leading-relaxed text-slate-700">
                        <p className="font-semibold text-[#141236]">AI Explanation</p>
                        <p className="mt-1 whitespace-pre-line">{match.explanation}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      <Link
                        to={`/matches/${match.match_id}`}
                        state={{ match, lostItem: selectedItem }}
                        className="btn-secondary flex-1 text-xs"
                      >
                        Inspect Evidence
                      </Link>
                      <Link
                        to={`/verification/${match.match_id}`}
                        state={{ match, lostItem: selectedItem }}
                        className="btn-primary flex-1 text-xs"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        Verify Ownership
                      </Link>
                    </div>
                  </article>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Expand My Search (AdaptiveSearchAgent) */}
      {selectedItem && (
        <section className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold text-[#141236]">
                <Expand className="h-5 w-5 text-[#10B981]" />
                Expand My Search
              </h2>
              <p className="text-xs text-slate-600">
                Uses Phase 1 AdaptiveSearchAgent to broaden radius, connected routes, and time
                windows across stored reports without duplicating candidates.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExpandSearch}
              disabled={expanding}
              className="btn-navy"
            >
              {expanding ? "Expanding Search..." : "Run Adaptive Search Expansion"}
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Initial Radius (km)
              </label>
              <input
                type="number"
                min={0.5}
                max={100}
                step={0.5}
                className="input-field"
                value={expandRadius}
                onChange={(e) => setExpandRadius(Number(e.target.value) || 1)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Initial Time Window (hours)
              </label>
              <input
                type="number"
                min={1}
                max={720}
                className="input-field"
                value={expandHours}
                onChange={(e) => setExpandHours(Number(e.target.value) || 2)}
              />
            </div>
            <label className="flex items-center gap-2 pt-5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={useDemoRoute}
                onChange={(e) => setUseDemoRoute(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Include synthetic Campus Bus 101 route (DEMO DATA)
            </label>
          </div>

          {expandResult && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-xs">
              <div className="flex flex-wrap gap-4 font-semibold text-[#141236]">
                <span>Level Reached: {expandResult.search_level}</span>
                <span>Final Radius: {expandResult.radius_km} km</span>
                <span>Time Window: {expandResult.time_window_hours}h</span>
                <span>
                  Candidate IDs:{" "}
                  {expandResult.candidate_item_ids.length > 0
                    ? expandResult.candidate_item_ids.join(", ")
                    : "None"}
                </span>
              </div>
              <p className="text-slate-700">{expandResult.expansion_reason}</p>
              <div className="space-y-2">
                {expandResult.expansion_history.map((step) => (
                  <div
                    key={step.level}
                    className="rounded-lg border border-slate-200 bg-white p-3"
                  >
                    <p className="font-semibold text-[#141236]">
                      Level {step.level}: {step.radius_km} km &bull; {step.time_window_hours}h
                    </p>
                    <p className="text-slate-600">{step.expansion_reason}</p>
                    <p className="mt-1 text-slate-500">
                      Locations: {step.locations_searched.join(", ") || "None"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
