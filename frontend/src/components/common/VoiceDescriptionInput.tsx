import React, { useState } from "react";
import { Languages, Mic, MicOff } from "lucide-react";

interface VoiceDescriptionInputProps {
  value: string;
  onChange: (val: string) => void;
  error?: string;
  placeholder?: string;
}

type SpeechLang = "en-IN" | "te-IN" | "hi-IN";

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const VoiceDescriptionInput: React.FC<VoiceDescriptionInputProps> = ({
  value,
  onChange,
  error,
  placeholder,
}) => {
  const [language, setLanguage] = useState<SpeechLang>("en-IN");
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const SpeechCtor =
    typeof window !== "undefined"
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition)
      : undefined;

  const speechSupported = typeof SpeechCtor === "function";

  const handleVoiceCapture = () => {
    if (!speechSupported) return;
    setVoiceError(null);
    const recognition = new (SpeechCtor as new () => BrowserSpeechRecognition)();
    recognition.lang = language;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        onChange(value ? `${value.trim()} ${transcript}` : transcript);
      }
    };
    recognition.onerror = () => {
      setVoiceError("Browser voice capture failed or microphone permission was denied. Please type your description.");
      setListening(false);
    };
    recognition.onend = () => setListening(false);

    setListening(true);
    recognition.start();
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Languages className="h-4 w-4 text-[#6D28D9]" />
          <span>Supports English, Telugu, or Hindi text (processed by Phase 1 AI matching)</span>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Report input language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as SpeechLang)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
          >
            <option value="en-IN">English</option>
            <option value="te-IN">Telugu (తెలుగు / Tenglish)</option>
            <option value="hi-IN">Hindi (हिन्दी / Hinglish)</option>
          </select>
          {speechSupported && (
            <button
              type="button"
              onClick={handleVoiceCapture}
              disabled={listening}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {listening ? <MicOff className="h-3.5 w-3.5 text-rose-600" /> : <Mic className="h-3.5 w-3.5 text-[#6D28D9]" />}
              {listening ? "Listening..." : "Browser Voice Input"}
            </button>
          )}
        </div>
      </div>

      <textarea
        rows={4}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input-field"
      />

      {speechSupported ? (
        <p className="text-xs text-slate-500">
          Optional browser-side SpeechRecognition transcript — please review and edit before submitting.
        </p>
      ) : (
        <p className="text-xs text-slate-500">
          Browser voice recognition is unavailable in this browser; text input works for English, Telugu, and Hindi.
        </p>
      )}
      {voiceError && <p className="text-xs text-amber-700">{voiceError}</p>}
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
};
