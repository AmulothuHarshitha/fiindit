import React, { useCallback, useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { verificationService } from "../services/verificationService";
import type { VerificationContextResponse, VerificationResponse } from "../types";
import { AlertBanner } from "../components/common/AlertBanner";
import { LoadingSkeleton } from "../components/common/LoadingSkeleton";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";
import { formatDateTime } from "../utils/format";

export const VerificationPage: React.FC = () => {
  const { matchId } = useParams();
  const numericMatchId = Number(matchId);

  const [context, setContext] = useState<VerificationContextResponse | null>(null);
  const [verification, setVerification] = useState<VerificationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Set Up Private Verification state (only shown when no challenge is configured yet; never persisted in storage)
  const [setupQuestion, setSetupQuestion] = useState("");
  const [setupAnswer, setSetupAnswer] = useState("");
  const [confirmAnswer, setConfirmAnswer] = useState("");
  const [showSetupAnswer, setShowSetupAnswer] = useState(false);
  const [savingSetup, setSavingSetup] = useState(false);

  // Verification answer submission state (in-memory only, cleared on submit)
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [showVerifyAnswer, setShowVerifyAnswer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [recovering, setRecovering] = useState(false);

  const loadVerification = useCallback(async () => {
    if (!numericMatchId) {
      setLoading(false);
      setError("Invalid match ID.");
      return;
    }
    setLoading(true);
    setError(null);
    setInfoMsg(null);
    try {
      const ctx = await verificationService.getContext(numericMatchId);
      setContext(ctx);

      if (!ctx.is_owner && !ctx.session) {
        setVerification(null);
        return;
      }

      // If a challenge already exists on the Lost Item and no active session exists yet, start directly
      if (ctx.is_owner && ctx.has_challenge_configured && ctx.verification_status === "not_started") {
        const started = await verificationService.startVerification(numericMatchId, {});
        setVerification(started);
        setContext({
          ...ctx,
          verification_status: started.status,
          session: started,
        });
        return;
      }

      setVerification(ctx.session ?? null);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [numericMatchId]);

  useEffect(() => {
    setAnswers({});
    setSetupQuestion("");
    setSetupAnswer("");
    setConfirmAnswer("");
    void loadVerification();
  }, [loadVerification]);

  const handleSetupAndStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSetup) return;
    setError(null);
    setInfoMsg(null);

    if (setupQuestion.trim().length < 3) {
      setError("Please enter a private question (at least 3 characters).");
      return;
    }
    if (!setupAnswer.trim()) {
      setError("Please enter a private answer that only you know.");
      return;
    }
    if (
      setupAnswer.trim().toLowerCase() !== confirmAnswer.trim().toLowerCase()
    ) {
      setError("Private answer and Confirm Answer must match.");
      return;
    }

    setSavingSetup(true);
    try {
      const started = await verificationService.setupChallengeAndStart(numericMatchId, {
        question: setupQuestion.trim(),
        answer: setupAnswer.trim(),
        confirm_answer: confirmAnswer.trim(),
      });
      setSetupAnswer("");
      setConfirmAnswer("");
      setShowSetupAnswer(false);
      setVerification(started);
      setContext((prev) =>
        prev
          ? {
              ...prev,
              has_challenge_configured: true,
              configured_question: started.questions[0]?.question_text || setupQuestion.trim(),
              verification_status: started.status,
              session: started,
            }
          : prev
      );
      setInfoMsg(
        "Private challenge saved securely and verification started. Answer below to verify ownership."
      );
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSavingSetup(false);
    }
  };

  const handleSubmitAnswers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !verification) return;
    setSubmitting(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await verificationService.submitAnswers(numericMatchId, answers);
      setVerification(res);
      setContext((prev) =>
        prev
          ? {
              ...prev,
              verification_status: res.status,
              session: res,
            }
          : prev
      );
      setAnswers({});
      if (res.status === "failed") {
        setError(res.message || "The submitted answer did not match. Please try again.");
      } else {
        setInfoMsg(res.message);
      }
    } catch (err) {
      const parsed = parseApiError(err);
      setError(parsed.message);
      await verificationService
        .getContext(numericMatchId)
        .then((ctx) => {
          setContext(ctx);
          setVerification(ctx.session ?? null);
        })
        .catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryReset = () => {
    setAnswers({});
    setError(null);
    setInfoMsg(null);
  };

  const handleRecoverWithSavedChallenge = async () => {
    if (recovering) return;
    setRecovering(true);
    setError(null);
    setInfoMsg(null);
    try {
      const fresh = await verificationService.recoverLockedSession(numericMatchId, {});
      setVerification(fresh);
      setContext((prev) =>
        prev
          ? {
              ...prev,
              verification_status: fresh.status,
              is_legacy_locked: false,
              can_recover_locked_session: false,
              session: fresh,
            }
          : prev
      );
      setInfoMsg(fresh.message);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setRecovering(false);
    }
  };

  const handleRecoverWithNewChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recovering) return;
    setError(null);
    setInfoMsg(null);

    if (setupQuestion.trim().length < 3) {
      setError("Please enter a private question (at least 3 characters).");
      return;
    }
    if (!setupAnswer.trim()) {
      setError("Please enter a private answer that only you know.");
      return;
    }
    if (
      setupAnswer.trim().toLowerCase() !== confirmAnswer.trim().toLowerCase()
    ) {
      setError("Private answer and Confirm Answer must match.");
      return;
    }

    setRecovering(true);
    try {
      const fresh = await verificationService.recoverLockedSession(numericMatchId, {
        question: setupQuestion.trim(),
        answer: setupAnswer.trim(),
        confirm_answer: confirmAnswer.trim(),
      });
      setSetupAnswer("");
      setConfirmAnswer("");
      setShowSetupAnswer(false);
      setVerification(fresh);
      setContext((prev) =>
        prev
          ? {
              ...prev,
              has_challenge_configured: true,
              configured_question: fresh.questions[0]?.question_text || setupQuestion.trim(),
              verification_status: fresh.status,
              is_legacy_locked: false,
              can_recover_locked_session: false,
              session: fresh,
            }
          : prev
      );
      setInfoMsg(fresh.message);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setRecovering(false);
    }
  };

  const handleRestartExpired = async () => {
    if (restarting) return;
    setRestarting(true);
    setError(null);
    setInfoMsg(null);
    try {
      const started = await verificationService.startVerification(numericMatchId, {});
      setVerification(started);
      setContext((prev) =>
        prev ? { ...prev, verification_status: started.status, session: started } : prev
      );
      setInfoMsg("New verification session started using your saved private challenge.");
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setRestarting(false);
    }
  };

  const currentStatus =
    verification?.status || context?.verification_status || "not_configured";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        to={`/matches/${numericMatchId}`}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Match Details
      </Link>

      <div>
        <h1 className="text-2xl font-bold text-[#141236]">
          Private Ownership Verification
        </h1>
        <p className="text-sm text-slate-600">
          Match #{numericMatchId} &bull; Salted PBKDF2 verification keeps private identifying
          details hidden from finders and never stores secrets in browser storage.
        </p>
      </div>

      <AlertBanner
        variant="warning"
        title="Important Legal Notice"
        message="Question-based verification reduces false claims and supports recovery, but it is not absolute legal proof of ownership."
      />

      {error && <AlertBanner variant="error" message={error} />}
      {infoMsg && (
        <AlertBanner
          variant={currentStatus === "failed" ? "warning" : "info"}
          message={infoMsg}
        />
      )}

      {loading ? (
        <LoadingSkeleton lines={4} />
      ) : context && !context.is_owner ? (
        <div className="card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#141236]">Finder Status View</h2>
            <StatusBadge value={context.verification_status} />
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 text-sm text-slate-700">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#6D28D9]" />
            <div className="space-y-1">
              <p className="font-semibold text-[#141236]">
                {context.finder_status_message || "Ownership verification pending."}
              </p>
              <p className="text-xs text-slate-600">
                Owner verification questions, private answers, hashes, and notes are strictly
                restricted and never visible to finders.
              </p>
            </div>
          </div>
          {context.admin_review && (
            <AlertBanner
              variant={
                context.admin_review.decision === "manual_approved" ? "info" : "warning"
              }
              title={
                context.admin_review.decision === "manual_approved"
                  ? "Manual Administrator Review Approved (Not Cryptographically Verified)"
                  : "Manual Administrator Review Rejected"
              }
              message={`Reason: ${context.admin_review.reason}\n${context.admin_review.disclaimer}`}
            />
          )}
          {(context.verification_status === "verified" ||
            context.admin_review?.decision === "manual_approved") && (
            <Link to="/recovery-points" className="btn-primary inline-flex">
              <ShieldCheck className="h-4 w-4" />
              View Recovery Points
            </Link>
          )}
        </div>
      ) : !verification && context && !context.has_challenge_configured ? (
        <form onSubmit={handleSetupAndStart} className="card space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-3">
              <KeyRound className="mt-0.5 h-5 w-5 text-[#6D28D9]" />
              <div>
                <h2 className="text-base font-bold text-[#141236]">
                  Set Up Private Verification
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  No private verification challenge was set on this lost item yet. Choose a
                  question whose answer is something only you (the owner) know and is not visible
                  in public photos (for example, an item inside a pocket or a hidden mark).
                </p>
              </div>
            </div>
            <StatusBadge value="not_configured" />
          </div>

          <div>
            <label
              htmlFor="setup-question"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Private question *
            </label>
            <input
              id="setup-question"
              type="text"
              required
              minLength={3}
              className="input-field"
              placeholder="e.g., What small card or sticker is inside the front zip pocket?"
              value={setupQuestion}
              onChange={(e) => setSetupQuestion(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="setup-answer"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Private answer *
              </label>
              <div className="relative">
                <input
                  id="setup-answer"
                  type={showSetupAnswer ? "text" : "password"}
                  required
                  className="input-field pr-10"
                  placeholder="Something only you know"
                  value={setupAnswer}
                  onChange={(e) => setSetupAnswer(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showSetupAnswer ? "Hide answer" : "Show answer"}
                  onClick={() => setShowSetupAnswer((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                >
                  {showSetupAnswer ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="setup-confirm-answer"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Confirm Answer *
              </label>
              <input
                id="setup-confirm-answer"
                type={showSetupAnswer ? "text" : "password"}
                required
                className="input-field"
                placeholder="Re-enter your private answer"
                value={confirmAnswer}
                onChange={(e) => setConfirmAnswer(e.target.value)}
              />
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Your answer is hashed on the backend with a unique random salt before storage and is
            never shown again after saving.
          </p>

          <button type="submit" disabled={savingSetup} className="btn-primary">
            <ShieldCheck className="h-4 w-4" />
            {savingSetup ? "Saving..." : "Save and Start Verification"}
          </button>
        </form>
      ) : verification ? (
        <div className="card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-[#141236]">
                Private Ownership Verification
              </h2>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Status:</span>
                <StatusBadge value={verification.status} />
              </div>
            </div>
            <div className="text-right text-xs text-slate-600">
              <p>Expires: {formatDateTime(verification.expires_at)}</p>
            </div>
          </div>

          {verification.status === "verified" ? (
            <div className="space-y-4">
              <AlertBanner
                variant="success"
                title="Verification Successful"
                message={`Verified at ${formatDateTime(verification.verified_at)}. You may now coordinate handover through Recovery Points or close your report once recovered.`}
              />
              <div className="flex flex-wrap gap-3">
                <Link to="/recovery-points" className="btn-primary">
                  <ShieldCheck className="h-4 w-4" />
                  View Recovery Points
                </Link>
                <Link to="/my-reports" className="btn-secondary">
                  Go to My Reports
                </Link>
              </div>
            </div>
          ) : verification.status === "locked" ? (
            <div className="space-y-4">
              <AlertBanner
                variant="info"
                title="Previous Session History Preserved"
                message={`Earlier verification session ${verification.session_id} was locked under a legacy attempt policy and remains preserved in audit history (not verified).`}
              />
              {context?.admin_review && (
                <div className="space-y-3">
                  <AlertBanner
                    variant={
                      context.admin_review.decision === "manual_approved"
                        ? "info"
                        : "warning"
                    }
                    title={
                      context.admin_review.decision === "manual_approved"
                        ? "Manual Administrator Review Approved (Not Cryptographically Verified)"
                        : "Manual Administrator Review Rejected"
                    }
                    message={`Recorded ${formatDateTime(context.admin_review.reviewed_at)} — Reason: ${context.admin_review.reason}\n${context.admin_review.disclaimer}`}
                  />
                  {context.admin_review.decision === "manual_approved" && (
                    <Link to="/recovery-points" className="btn-primary inline-flex">
                      <ShieldCheck className="h-4 w-4" />
                      View Recovery Points (Supervised Handover)
                    </Link>
                  )}
                </div>
              )}

              {context?.can_recover_locked_session && (
                <div className="rounded-xl border border-slate-200 bg-[#FAF9FE] p-4 space-y-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[#141236]">
                      Start Fresh Private Verification
                    </h3>
                    <p className="text-xs text-slate-600">
                      {context.has_challenge_configured
                        ? "Start a fresh retry-enabled verification session using your saved private question without altering previous audit history."
                        : "Configure a private verification question and answer (stored with salted PBKDF2 hashing) to verify ownership without altering previous audit history."}
                    </p>
                  </div>

                  {context.has_challenge_configured ? (
                    <button
                      type="button"
                      onClick={handleRecoverWithSavedChallenge}
                      disabled={recovering}
                      className="btn-primary text-xs"
                    >
                      <RefreshCw className="h-4 w-4" />
                      {recovering ? "Starting..." : "Start Fresh Verification Session"}
                    </button>
                  ) : (
                    <form onSubmit={handleRecoverWithNewChallenge} className="space-y-4">
                      <div>
                        <label
                          htmlFor="recover-question"
                          className="mb-1 block text-sm font-medium text-slate-700"
                        >
                          Private question *
                        </label>
                        <input
                          id="recover-question"
                          type="text"
                          required
                          minLength={3}
                          className="input-field"
                          placeholder="e.g., What distinctive accessory or mark is inside your bag?"
                          value={setupQuestion}
                          onChange={(e) => setSetupQuestion(e.target.value)}
                        />
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="recover-answer"
                            className="mb-1 block text-sm font-medium text-slate-700"
                          >
                            Private answer *
                          </label>
                          <div className="relative">
                            <input
                              id="recover-answer"
                              type={showSetupAnswer ? "text" : "password"}
                              required
                              className="input-field pr-10"
                              placeholder="Something only you know"
                              value={setupAnswer}
                              onChange={(e) => setSetupAnswer(e.target.value)}
                            />
                            <button
                              type="button"
                              aria-label={showSetupAnswer ? "Hide answer" : "Show answer"}
                              onClick={() => setShowSetupAnswer((v) => !v)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                            >
                              {showSetupAnswer ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="recover-confirm-answer"
                            className="mb-1 block text-sm font-medium text-slate-700"
                          >
                            Confirm Answer *
                          </label>
                          <input
                            id="recover-confirm-answer"
                            type={showSetupAnswer ? "text" : "password"}
                            required
                            className="input-field"
                            placeholder="Re-enter your private answer"
                            value={confirmAnswer}
                            onChange={(e) => setConfirmAnswer(e.target.value)}
                          />
                        </div>
                      </div>

                      <button type="submit" disabled={recovering} className="btn-primary">
                        <ShieldCheck className="h-4 w-4" />
                        {recovering ? "Starting..." : "Save and Start Fresh Verification"}
                      </button>
                    </form>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Lock className="h-4 w-4" />
                <span>Preserved Legacy Session: {verification.session_id}</span>
              </div>
            </div>
          ) : verification.status === "expired" ? (
            <div className="space-y-4">
              <AlertBanner
                variant="error"
                title="Verification Session Expired"
                message="This verification challenge timed out. Start a new session using your saved private question."
              />
              <button
                type="button"
                onClick={handleRestartExpired}
                disabled={restarting}
                className="btn-primary text-xs"
              >
                <RefreshCw className="h-4 w-4" />
                {restarting ? "Starting..." : "Start New Verification Session"}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitAnswers} className="space-y-4">
              {verification.status === "failed" && !error && (
                <AlertBanner
                  variant="warning"
                  title="Answer Did Not Match"
                  message="Please double-check your private answer and try again."
                />
              )}
              {verification.questions.map((q) => (
                <div key={q.question_id}>
                  <label
                    htmlFor={`ans-${q.question_id}`}
                    className="mb-1.5 block text-sm font-semibold text-[#141236]"
                  >
                    {q.question_text}
                  </label>
                  <div className="relative">
                    <input
                      id={`ans-${q.question_id}`}
                      type={showVerifyAnswer ? "text" : "password"}
                      required
                      className="input-field pr-10"
                      placeholder="Enter your private answer"
                      value={answers[q.question_id] || ""}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.question_id]: e.target.value,
                        }))
                      }
                    />
                    <button
                      type="button"
                      aria-label={showVerifyAnswer ? "Hide answer" : "Show answer"}
                      onClick={() => setShowVerifyAnswer((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                    >
                      {showVerifyAnswer ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" disabled={submitting} className="btn-primary">
                  <ShieldCheck className="h-4 w-4" />
                  {submitting ? "Verifying..." : "Verify"}
                </button>
                {verification.status === "failed" && (
                  <button
                    type="button"
                    onClick={handleRetryReset}
                    className="btn-secondary"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Try Again
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      ) : null}
    </div>
  );
};
