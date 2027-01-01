export type UserRole = "user" | "admin";

export interface User {
  id: number;
  full_name: string;
  email: string;
  phone_number?: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_at: string;
  expires_in_seconds: number;
  user: User;
}

export interface HealthResponse {
  status: string;
  database: string;
  ai_agents_initialized: boolean;
  models_available: {
    clip: boolean;
    semantic: boolean;
    [key: string]: boolean;
  };
  model_loading_mode: string;
}

export type ItemReportType = "lost" | "found";
export type ItemStatus = "active" | "matched" | "returned" | "closed";
export type LocationCategory =
  | "College"
  | "Bus"
  | "Railway Station"
  | "Public Place"
  | "Other";

export interface ItemAttributes {
  category?: string | null;
  item_type?: string | null;
  colour?: string | null;
  brand?: string | null;
  pattern?: string | null;
  visible_logos?: string[];
  straps?: string | null;
  accessories?: string[];
  distinctive_marks?: string[];
  extra?: Record<string, unknown>;
}

export interface PrivateFeatureInput {
  feature_id: string;
  question?: string;
  answer: string;
  hint?: string;
}

export interface Item {
  id: number;
  owner_id: number;
  report_type: ItemReportType;
  item_name: string;
  category?: string | null;
  description: string;
  color?: string | null;
  brand?: string | null;
  identifying_features: ItemAttributes & Record<string, unknown>;
  has_image: boolean;
  image_url?: string | null;
  has_private_verification: boolean;
  location?: string | null;
  location_category?: LocationCategory | string | null;
  location_description?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  reported_at: string;
  event_time?: string | null;
  status: ItemStatus;
  created_at: string;
  updated_at: string;
}

export interface PaginationMeta {
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  meta: PaginationMeta;
}

export type MatchStatus =
  | "suggested"
  | "under_review"
  | "verified"
  | "rejected"
  | "manual_approved"
  | "manual_rejected";

export type AdminReviewDecision = "manual_approved" | "manual_rejected";

export interface VerificationAdminReviewPublic {
  id: number;
  verification_id: number;
  match_id: number;
  decision: AdminReviewDecision;
  reason: string;
  new_match_status: string;
  reviewed_at: string;
  is_cryptographically_verified: boolean;
  disclaimer: string;
}

export interface MatchSignals {
  image: number | null;
  semantic: number | null;
  attributes: number | null;
  journey: number | null;
  location_time: number | null;
}

export interface ApproximateLocationInfo {
  location_name?: string | null;
  location_category?: string | null;
  location_description?: string | null;
  approximate_latitude?: number | null;
  approximate_longitude?: number | null;
  event_time?: string | null;
  is_approximate: boolean;
}

export interface MatchLocationContext {
  lost_location?: ApproximateLocationInfo | null;
  found_location?: ApproximateLocationInfo | null;
  distance_km?: number | null;
  time_delta_hours?: number | null;
  location_relation: string;
  time_relation: string;
  evaluation_note: string;
}

export interface LostItemPreview {
  id: number;
  item_name: string;
  category?: string | null;
  color?: string | null;
  description: string;
  has_image: boolean;
  image_url?: string | null;
}

export interface FoundItemPreview {
  id: number;
  item_name: string;
  category?: string | null;
  color?: string | null;
  description: string;
  location?: string | null;
  location_category?: string | null;
  event_time?: string | null;
  has_image: boolean;
  image_url?: string | null;
}

export interface HandoverParticipantInfo {
  role: string;
  role_label: string;
  display_name: string;
  responsibility: string;
  point_agreed: boolean;
  handover_confirmed: boolean;
  handover_confirmed_at?: string | null;
}

export interface ParticipantHandoverProposalSummary {
  place_name: string;
  address: string;
  landmark?: string | null;
  latitude: number;
  longitude: number;
  google_maps_url?: string | null;
  status: "pending" | "accepted" | "rejected" | string;
  proposed_by_role?: string | null;
  rejected_by_role?: string | null;
  rejection_reason?: string | null;
  is_participant_proposed: boolean;
}

export interface MatchHandoverSummary {
  selected_recovery_point_id?: number | null;
  recovery_point_name?: string | null;
  recovery_point_location?: string | null;
  recovery_point_landmark?: string | null;
  recovery_point_latitude?: number | null;
  recovery_point_longitude?: number | null;
  google_maps_url?: string | null;
  is_synthetic_demo: boolean;
  handover_location_source?: "admin_recovery_point" | "participant_proposed" | string | null;
  custom_handover_proposal?: ParticipantHandoverProposalSummary | null;
  proposed_by_role?: string | null;
  owner_agreed: boolean;
  finder_agreed: boolean;
  mutually_agreed: boolean;
  scheduled_handover_at?: string | null;
  schedule_proposed_by_role?: string | null;
  owner_schedule_agreed?: boolean;
  finder_schedule_agreed?: boolean;
  schedule_confirmed?: boolean;
  handover_status?: string;
  owner_participant?: HandoverParticipantInfo | null;
  finder_participant?: HandoverParticipantInfo | null;
  owner_handover_confirmed?: boolean;
  finder_handover_confirmed?: boolean;
  owner_handover_confirmed_at?: string | null;
  finder_handover_confirmed_at?: string | null;
  handover_completed?: boolean;
  qr_scan_notice?: string;
}

export interface MatchItemSummary {
  match_id: number;
  lost_item_id: number;
  found_item_id: number;
  viewer_role?: "owner" | "finder" | "admin";
  overall_score: number;
  evidence_coverage: number;
  signals: MatchSignals;
  missing_signals: string[];
  conflicting_attributes: string[];
  candidate_tier: string;
  explanation: string;
  location_context?: MatchLocationContext | null;
  handover?: MatchHandoverSummary | null;
  lost_item_preview?: LostItemPreview | null;
  found_item_preview?: FoundItemPreview | null;
  status: MatchStatus;
  created_at: string;
}

export interface FoundItemMatchNotice {
  match_id: number;
  found_item_id: number;
  found_item_name: string;
  lost_item_id?: number | null;
  lost_item_name?: string | null;
  owner_display_name?: string | null;
  lost_item_category?: string | null;
  overall_score: number;
  status: MatchStatus;
  handover_status?: string;
  owner_handover_confirmed?: boolean;
  finder_handover_confirmed?: boolean;
  handover_completed?: boolean;
  created_at: string;
  message: string;
}

export interface MyMatchesResponse {
  lost_matches: MatchItemSummary[];
  found_matches: FoundItemMatchNotice[];
}

export interface MatchSearchResponse {
  lost_item_id: number;
  matches: MatchItemSummary[];
  warnings: string[];
  message: string;
  ownership_note: string;
}

export interface RouteDefinition {
  route_id: string;
  route_name: string;
  transport_mode: string;
  stops: string[];
  adjacent_locations?: Record<string, string[]>;
  is_synthetic_demo?: boolean;
}

export interface SearchExpansionStep {
  level: number;
  radius_km: number;
  time_window_hours: number;
  locations_searched: string[];
  new_candidate_ids: number[] | string[];
  expansion_reason: string;
}

export interface ExpandSearchRequest {
  initial_radius_km: number;
  initial_time_window_hours: number;
  max_levels: number;
  min_candidates_desired: number;
  routes: RouteDefinition[];
}

export interface ExpandSearchResponse {
  lost_item_id: number;
  search_level: number;
  radius_km: number;
  time_window_hours: number;
  locations_searched: string[];
  candidate_item_ids: number[];
  expansion_history: SearchExpansionStep[];
  expansion_reason: string;
}

export interface JourneyEvent {
  location: string;
  timestamp?: string | null;
  transport_mode?: string | null;
  possession_confirmed?: boolean | null;
  notes?: string | null;
}

export interface Journey {
  id: number;
  user_id: number;
  item_id: number;
  journey_name: string;
  start_location: string;
  destination: string;
  visited_locations: JourneyEvent[];
  approximate_times: Record<string, string>;
  route_details: Record<string, unknown>;
  created_at: string;
}

export interface LossSegmentCandidate {
  from_location: string;
  to_location: string;
  start_time?: string | null;
  end_time?: string | null;
  transport_mode?: string | null;
  likelihood_score: number;
  matching_found_report_ids: string[];
  route_matches: string[];
  explanation: string;
}

export interface JourneyAnalysisResponse {
  journey_id: number;
  item_id: number;
  is_sequence_valid: boolean;
  validation_warnings: string[];
  last_confirmed_possession_location?: string | null;
  last_confirmed_possession_time?: string | null;
  sorted_timeline: JourneyEvent[];
  candidate_loss_segments: LossSegmentCandidate[];
  report_journey_scores: Record<string, number>;
  explanation: string;
}

export interface OwnershipQuestionPublic {
  question_id: string;
  question_text: string;
}

export interface VerificationResponse {
  id: number;
  match_id: number;
  owner_id: number;
  session_id: string;
  status: string;
  questions: OwnershipQuestionPublic[];
  attempts: number;
  max_attempts?: number | null;
  attempts_remaining?: number | null;
  can_retry?: boolean;
  cooldown_seconds?: number;
  expires_at: string;
  verified_at?: string | null;
  disclaimer: string;
  message: string;
}

export interface VerificationRecoveryRequest {
  question?: string;
  answer?: string;
  confirm_answer?: string;
}

export interface VerificationContextResponse {
  match_id: number;
  lost_item_id: number;
  found_item_id: number;
  is_owner: boolean;
  is_finder: boolean;
  has_challenge_configured: boolean;
  configured_question?: string | null;
  verification_status: string;
  is_legacy_locked?: boolean;
  can_recover_locked_session?: boolean;
  finder_status_message?: string | null;
  session?: VerificationResponse | null;
  admin_review?: VerificationAdminReviewPublic | null;
  disclaimer: string;
}

export interface HandoverNotificationDetails {
  match_id: number;
  item_id: number;
  item_name: string;
  has_item_image: boolean;
  item_image_url?: string | null;
  recovery_point_id: number;
  recovery_point_name: string;
  address: string;
  landmark: string;
  latitude?: number | null;
  longitude?: number | null;
  google_maps_url?: string | null;
  owner_name: string;
  owner_role: string;
  finder_name: string;
  finder_role: string;
  recipient_role: string;
  handover_scheduled_at?: string | null;
  schedule_confirmed: boolean;
  is_synthetic_demo: boolean;
}

export interface SmartMatchAlertDetails {
  alert_kind: "smart_match";
  match_id: number;
  lost_item_id: number;
  lost_item_name: string;
  found_item_id: number;
  similarity_score: number;
  similarity_percent: number;
  match_priority: "high" | "medium" | string;
  priority_label: "High" | "Medium" | string;
  found_description: string;
  found_location?: string | null;
  created_at: string;
  inbox_path: string;
  match_path: string;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  title: string;
  message: string;
  notification_type: string;
  related_item_id?: number | null;
  related_match_id?: number | null;
  extra_data?: HandoverNotificationDetails | SmartMatchAlertDetails | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  unread_count: number;
}

export interface RecoveryPoint {
  id: number;
  name: string;
  description?: string | null;
  location: string;
  landmark?: string | null;
  latitude: number;
  longitude: number;
  qr_code_path?: string | null;
  qr_destination_url?: string | null;
  is_active: boolean;
  is_synthetic_demo: boolean;
  has_valid_coordinates?: boolean;
  selection_status?: string;
  unavailable_reason?: string | null;
  created_at: string;
}

export interface QRCodeGenerateResponse {
  recovery_point_id: number;
  qr_payload: string;
  qr_destination_url: string;
  qr_code_path: string;
  message: string;
}

export interface MatchHandoverContext {
  match_id: number;
  lost_item_id: number;
  lost_item_name: string;
  found_item_id: number;
  found_item_name: string;
  match_status: string;
  overall_score: number;
  user_role: string;
  lost_location: ApproximateLocationInfo;
  found_location: ApproximateLocationInfo;
  selected_recovery_point?: RecoveryPoint | null;
  google_maps_url?: string | null;
  handover_location_source?: "admin_recovery_point" | "participant_proposed" | string | null;
  custom_handover_proposal?: ParticipantHandoverProposalSummary | null;
  proposed_by_role?: string | null;
  owner_agreed: boolean;
  finder_agreed: boolean;
  mutually_agreed: boolean;
  scheduled_handover_at?: string | null;
  schedule_proposed_by_role?: string | null;
  owner_schedule_agreed?: boolean;
  finder_schedule_agreed?: boolean;
  schedule_confirmed?: boolean;
  handover_status?: string;
  owner_participant?: HandoverParticipantInfo | null;
  finder_participant?: HandoverParticipantInfo | null;
  owner_handover_confirmed?: boolean;
  finder_handover_confirmed?: boolean;
  owner_handover_confirmed_at?: string | null;
  finder_handover_confirmed_at?: string | null;
  handover_completed?: boolean;
  qr_scan_notice?: string;
}

export interface AdminDashboard {
  total_users: number;
  lost_reports: number;
  found_reports: number;
  potential_matches: number;
  verified_recoveries: number;
  active_reports: number;
  locked_verifications?: number;
  manual_review_decisions?: number;
}

export interface AdminLockedVerificationItem {
  verification_id: number;
  session_id: string;
  match_id: number;
  match_status: string;
  overall_score: number;
  verification_status: string;
  attempts: number;
  max_attempts: number;
  created_at: string;
  expires_at: string;
  lost_item_id: number;
  lost_item_name: string;
  lost_item_category?: string | null;
  lost_item_color?: string | null;
  lost_item_location?: string | null;
  owner_id: number;
  owner_name: string;
  found_item_id: number;
  found_item_name: string;
  found_item_category?: string | null;
  found_item_color?: string | null;
  found_item_location?: string | null;
  finder_id: number;
  finder_name: string;
  is_cryptographically_verified: boolean;
  admin_review?: VerificationAdminReviewPublic | null;
}

export interface AdminLockedVerificationReviewRequest {
  decision: AdminReviewDecision;
  reason: string;
}

export interface AdminLockedVerificationReviewResponse {
  review_id: number;
  verification_id: number;
  match_id: number;
  session_id: string;
  decision: AdminReviewDecision;
  reason: string;
  previous_match_status: string;
  new_match_status: string;
  verification_status: string;
  is_cryptographically_verified: boolean;
  admin_id: number;
  admin_name: string;
  reviewed_at: string;
  audit_logged: boolean;
  message: string;
}

export type ChatMessageType = "text" | "location" | "recovery_point";
export type ChatLocationSource = "gps_explicit" | "manual_map" | "recovery_point";

export interface ChatRecoveryPointRef {
  id: number;
  name: string;
  location: string;
  landmark?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_maps_url?: string | null;
  mutually_agreed: boolean;
  is_participant_proposed?: boolean;
}

export interface ChatMessage {
  id: number;
  conversation_id: number;
  match_id: number;
  sender_id: number;
  sender_name: string;
  sender_role: "owner" | "finder" | string;
  is_own_message: boolean;
  message_type: ChatMessageType;
  content: string;
  shared_latitude?: number | null;
  shared_longitude?: number | null;
  shared_location_label?: string | null;
  location_source?: ChatLocationSource | null;
  google_maps_url?: string | null;
  recovery_point_id?: number | null;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

export interface MatchConversation {
  conversation_id: number;
  match_id: number;
  lost_item_id: number;
  lost_item_name: string;
  found_item_id: number;
  found_item_name: string;
  user_role: "owner" | "finder" | string;
  owner_name: string;
  finder_name: string;
  unread_count: number;
  recovery_point?: ChatRecoveryPointRef | null;
  messages: ChatMessage[];
  created_at: string;
  updated_at: string;
}

export interface UnreadChatSummary {
  unread_count: number;
  by_match: Record<number, number>;
}

export type InboxFilterOption =
  | "all"
  | "high"
  | "medium"
  | "low"
  | "contacted"
  | "uncontacted"
  | "verified"
  | "returned";

export type InboxSortOption = "score_desc" | "recent_found" | "oldest_found";

export interface LostItemInboxOverview {
  lost_item_id: number;
  item_name: string;
  category?: string | null;
  color?: string | null;
  item_status: ItemStatus;
  has_image: boolean;
  image_url?: string | null;
  total_matches: number;
  highest_score?: number | null;
  contacted_finders: number;
  pending_conversations: number;
  unread_messages: number;
  high_matches: number;
  medium_matches: number;
  low_matches: number;
  reported_at: string;
}

export interface LostItemInboxSummaryResponse {
  items: LostItemInboxOverview[];
}

export interface PotentialFinderCandidate {
  match_id: number;
  lost_item_id: number;
  found_item_id: number;
  found_item_name: string;
  found_item_description: string;
  found_item_category?: string | null;
  found_item_color?: string | null;
  has_found_image: boolean;
  found_item_image_url?: string | null;
  finder_display_name: string;
  overall_score: number;
  priority_level: "high" | "medium" | "low" | string;
  priority_label: string;
  explanation: string;
  found_location?: string | null;
  found_location_category?: string | null;
  found_reported_at: string;
  match_status: MatchStatus;
  found_item_status: ItemStatus;
  owner_contacted: boolean;
  message_count: number;
  unread_count: number;
  verification_completed: boolean;
  is_returned: boolean;
  created_at: string;
}

export interface LostItemMatchInboxDetailResponse {
  lost_item: LostItemInboxOverview;
  candidates: PotentialFinderCandidate[];
  meta: PaginationMeta;
  score_disclaimer: string;
}

export interface ParsedApiError {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}
