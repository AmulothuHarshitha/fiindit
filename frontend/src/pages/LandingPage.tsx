import React from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Compass,
  Languages,
  MapPin,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { PublicNavbar } from "../components/layout/PublicNavbar";
import heroRecoveryImg from "../assets/hero-recovery.jpg";

export const LandingPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F4F3FB] text-[#141236]">
      <PublicNavbar />

      {/* Hero Section */}
      <section
        id="home"
        className="border-b border-[#E7E3F8] bg-gradient-to-b from-white via-[#F9F8FF] to-[#F4F3FB]"
      >
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:px-8 lg:py-20">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-50 px-3.5 py-1 text-xs font-semibold text-violet-700">
              <Sparkles className="h-3.5 w-3.5 text-[#7C3AED]" />
              Multimodal &amp; Explainable AI Recovery Network
            </span>
            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-[#141236] sm:text-5xl">
              Your Lost Belongings Deserve to Be Found.
            </h1>
            <p className="mt-4 text-lg leading-relaxed text-slate-600">
              An intelligent lost-and-found network that connects people, places and AI to make
              item recovery easier.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link to="/report-lost" className="btn-primary px-6 py-3 text-base">
                Report Lost Item
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/report-found" className="btn-secondary px-6 py-3 text-base">
                Report Found Item
              </Link>
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Honest AI assistance: scores indicate candidate likelihood and guide safe handover
              coordination—no system can guarantee every lost item is recovered.
            </p>
          </div>

          {/* Structured Visual Overview Card */}
          <div className="overflow-hidden rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-[#171645] via-[#27206A] to-[#121138] p-6 text-white shadow-2xl shadow-indigo-950/20">
            <div className="mb-5 overflow-hidden rounded-2xl border border-white/10">
              <img
                src={heroRecoveryImg}
                alt="FindIt AI multimodal lost and found recovery network"
                className="h-44 w-full object-cover object-center"
              />
            </div>

            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                  Multi-Agent Investigation Pipeline
                </p>
                <p className="mt-1 text-lg font-bold">Evidence-Backed Candidate Ranking</p>
              </div>
              <Compass className="h-7 w-7 text-violet-300" />
            </div>

            <div className="mt-4 space-y-2.5 text-sm">
              {[
                {
                  label: "Visual Similarity (CLIP ViT-B/32)",
                  detail: "Compares uploaded item photos across angles & lighting",
                },
                {
                  label: "Semantic Matching (Multilingual MiniLM)",
                  detail: "Understands English, Telugu & Hindi paraphrases",
                },
                {
                  label: "Object Attribute Discrimination",
                  detail: "Separates look-alike items using colour, brand & accessories",
                },
                {
                  label: "Safe Handover Coordination",
                  detail: "Private match chat, agreed meeting points, and two-party confirmation",
                },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3"
                >
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                  <div>
                    <p className="font-semibold text-white">{row.label}</p>
                    <p className="text-xs text-indigo-100/80">{row.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Three-Step Process */}
      <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-[#141236] sm:text-3xl">How It Works</h2>
          <p className="mt-2 text-sm text-slate-600">
            Three structured steps powered by 10 specialized AI agents.
          </p>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {[
            {
              step: "1. Report",
              title: "Describe & Upload",
              desc: "Upload an image and describe your lost or found item in English, Telugu, or Hindi, along with approximate transit stops.",
              icon: Camera,
            },
            {
              step: "2. Match",
              title: "Explainable AI Analysis",
              desc: "AI analyses visual similarity, descriptions, attributes, location and time without penalizing missing fields as mismatches.",
              icon: Compass,
            },
            {
              step: "3. Recover",
              title: "Connect & Coordinate",
              desc: "Review potential matches, chat privately, and agree on a safe handover point with two-party confirmation.",
              icon: ShieldCheck,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.step} className="card">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-100 text-[#6D28D9]">
                  <Icon className="h-5 w-5" />
                </div>
                <p className="mt-4 text-xs font-bold uppercase tracking-wider text-[#6D28D9]">
                  {card.step}
                </p>
                <h3 className="mt-1 text-lg font-bold text-[#141236]">{card.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{card.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Feature Highlights */}
      <section id="features" className="border-y border-[#E7E3F8] bg-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold text-[#141236] sm:text-3xl">
              Built for Real-World Ambiguity
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Ordinary keyword search fails when a black laptop bag is reported as a dark backpack
              two bus stops later. FindIt AI evaluates every available signal transparently.
            </p>
          </div>

          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Camera,
                title: "Cross-Angle Visual Search",
                text: "CLIP visual embeddings compare photos across lighting and camera angles.",
              },
              {
                icon: Languages,
                title: "Multilingual Support",
                text: "Handles English, Telugu, and Hindi descriptions with attribute extraction.",
              },
              {
                icon: MapPin,
                title: "Location & Recovery Map",
                text: "Compares reported lost and found areas and coordinates safe handover desks.",
              },
              {
                icon: ShieldCheck,
                title: "Safe Handover",
                text: "Participant-only chat and explicit two-party handover confirmation keep exchanges secure.",
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div key={feat.title} className="rounded-2xl border border-[#E7E3F8] bg-[#FAF9FE] p-5">
                  <Icon className="h-6 w-6 text-[#6D28D9]" />
                  <h3 className="mt-3 text-base font-bold text-[#141236]">{feat.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600">{feat.text}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Why FindIt AI */}
      <section id="about" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-3xl bg-gradient-to-r from-[#171645] via-[#2B1E6E] to-[#4338CA] p-8 text-white shadow-xl sm:p-10">
          <div className="grid gap-8 lg:grid-cols-2 lg:items-center">
            <div>
              <h2 className="text-2xl font-bold sm:text-3xl">Why FindIt AI?</h2>
              <p className="mt-3 text-sm leading-relaxed text-indigo-100">
                Built for campus and public-transit communities, FindIt AI keeps humans in control:
                every match highlights both supporting and conflicting evidence, never claims 100%
                certainty from a photo alone, and keeps participant coordination private until
                mutual handover confirmation.
              </p>
            </div>
            <div className="flex flex-wrap gap-4 lg:justify-end">
              <Link to="/register" className="btn-primary bg-white px-6 py-3 !text-[#4C1D95] hover:bg-indigo-50">
                Create Free Account
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center justify-center rounded-xl border border-white/25 bg-white/10 px-6 py-3 text-sm font-semibold text-white hover:bg-white/20"
              >
                Sign In
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#E7E3F8] bg-white py-8 text-center text-xs text-slate-500">
        FindIt AI &bull; OpenVerse &apos;26 &bull; Lost? Not for long!
      </footer>
    </div>
  );
};
