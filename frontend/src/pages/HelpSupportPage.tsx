import React from "react";
import { Link } from "react-router-dom";
import {
  Compass,
  FilePlus2,
  HelpCircle,
  Lock,
  MapPin,
  MessageSquare,
  PackageSearch,
  QrCode,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

export const HelpSupportPage: React.FC = () => {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-2xl bg-gradient-to-r from-[#1E1B4B] via-[#312E81] to-[#5B21B6] p-6 text-white shadow-lg">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-violet-200">
          <HelpCircle className="h-4 w-4" />
          FindIt AI Recovery Guide
        </div>
        <h1 className="mt-2 text-2xl font-bold">Help &amp; Support</h1>
        <p className="mt-1 max-w-2xl text-sm text-indigo-100">
          Learn how FindIt AI uses real CLIP visual matching, multilingual descriptions, private
          ownership verification, and safe recovery desks to help bring belongings home.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {[
          {
            title: "1. Report Lost or Found Items",
            desc: "Upload clear photographs, describe unique marks in English, Hindi, or Telugu, and optionally pick the location on the map.",
            icon: FilePlus2,
            to: "/report-lost",
            cta: "Report Lost Item",
          },
          {
            title: "2. Review AI Smart Match Alerts",
            desc: "CLIP & MiniLM evaluate similarity independently. Similarity scores rank candidates cleanly and never bypass verification.",
            icon: Sparkles,
            to: "/inbox",
            cta: "Open Match Inbox",
          },
          {
            title: "3. Verify Ownership Privately",
            desc: "Challenge answers are salted & hashed with PBKDF2. Finders never see your private questions or secret answers.",
            icon: ShieldCheck,
            to: "/my-reports",
            cta: "View My Reports",
          },
          {
            title: "4. Coordinate & Scan QR Safe Desks",
            desc: "Use private chat, agree on a campus or station recovery desk, scan its QR poster, and confirm mutual handover.",
            icon: QrCode,
            to: "/recovery-points",
            cta: "Open Recovery Points",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="card flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="inline-flex rounded-xl bg-[#EDE9FE] p-2.5 text-[#6D28D9]">
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="text-base font-bold text-[#141236]">{item.title}</h2>
                <p className="text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
              <Link
                to={item.to}
                className="text-xs font-semibold text-[#5B4DF6] hover:underline"
              >
                {item.cta} &rarr;
              </Link>
            </div>
          );
        })}
      </div>

      <div className="card space-y-3">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#6D28D9]" />
          <h2 className="text-base font-bold text-[#141236]">
            Safe &bull; Secure &bull; Private Guarantees
          </h2>
        </div>
        <ul className="grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
          <li className="flex items-start gap-2 rounded-xl bg-[#FAF9FE] p-3 border border-[#ECE8FA]">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#6D28D9]" />
            <span>Exact coordinates are rounded for non-owners; live GPS is never shared automatically.</span>
          </li>
          <li className="flex items-start gap-2 rounded-xl bg-[#FAF9FE] p-3 border border-[#ECE8FA]">
            <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#6D28D9]" />
            <span>Private chats are isolated by match ID and hide emails, phone numbers, and secret answers.</span>
          </li>
          <li className="flex items-start gap-2 rounded-xl bg-[#FAF9FE] p-3 border border-[#ECE8FA]">
            <PackageSearch className="mt-0.5 h-4 w-4 shrink-0 text-[#6D28D9]" />
            <span>Scanning a Recovery Point QR opens public desk details only and never completes handover alone.</span>
          </li>
          <li className="flex items-start gap-2 rounded-xl bg-[#FAF9FE] p-3 border border-[#ECE8FA]">
            <Compass className="mt-0.5 h-4 w-4 shrink-0 text-[#6D28D9]" />
            <span>Both Finder drop-off and Owner receipt confirmations are required to mark an item returned.</span>
          </li>
        </ul>
      </div>
    </div>
  );
};
