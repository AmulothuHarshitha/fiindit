import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, MapPin, ShieldCheck } from "lucide-react";
import authCollageBg from "../../assets/auth-collage-bg.jpg";
import heroRecoveryImg from "../../assets/hero-recovery.jpg";
import objFolderDocsImg from "../../assets/obj-folder-docs.jpg";
import objPhoneIdImg from "../../assets/obj-phone-id.jpg";
import objWatchWalletKeysImg from "../../assets/obj-watch-wallet-keys.jpg";

interface AuthLayoutProps {
  title: React.ReactNode;
  subtitle: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}

/**
 * 3D-shaded Books & Spiral Notebook illustration so academic items appear crisp
 * alongside the photographic 3D object renders on both left and right edges.
 */
const BooksAndNotebook3D: React.FC = () => (
  <svg
    viewBox="0 0 220 180"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="h-full w-full drop-shadow-[0_12px_24px_rgba(124,58,237,0.45)]"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="bookBottom" x1="20" y1="108" x2="185" y2="155" gradientUnits="userSpaceOnUse">
        <stop stopColor="#6D28D9" />
        <stop offset="1" stopColor="#3B82F6" />
      </linearGradient>
      <linearGradient id="bookMid" x1="34" y1="74" x2="178" y2="118" gradientUnits="userSpaceOnUse">
        <stop stopColor="#A855F7" />
        <stop offset="1" stopColor="#6366F1" />
      </linearGradient>
      <linearGradient id="notebookCover" x1="92" y1="22" x2="196" y2="98" gradientUnits="userSpaceOnUse">
        <stop stopColor="#38BDF8" />
        <stop offset="0.55" stopColor="#6366F1" />
        <stop offset="1" stopColor="#7C3AED" />
      </linearGradient>
      <linearGradient id="pagesCream" x1="0" y1="0" x2="1" y2="0">
        <stop stopColor="#F8FAFC" />
        <stop offset="1" stopColor="#CBD5E1" />
      </linearGradient>
    </defs>

    {/* Bottom Indigo-Violet Hardcover Book */}
    <path d="M22 122 L126 98 L194 124 L92 156 Z" fill="url(#bookBottom)" stroke="#C4B5FD" strokeWidth="1.5" />
    <path d="M22 122 L92 156 L92 170 L22 136 Z" fill="#4C1D95" />
    <path d="M92 156 L194 124 L194 136 L92 169 Z" fill="url(#pagesCream)" />
    <line x1="96" y1="158" x2="190" y2="128" stroke="#94A3B8" strokeWidth="1" />

    {/* Middle Purple Book */}
    <path d="M36 92 L134 70 L186 92 L90 120 Z" fill="url(#bookMid)" stroke="#DDD6FE" strokeWidth="1.5" />
    <path d="M36 92 L90 120 L90 132 L36 104 Z" fill="#6D28D9" />
    <path d="M90 120 L186 92 L186 103 L90 131 Z" fill="url(#pagesCream)" />
    {/* Bookmark ribbon */}
    <path d="M138 106 L146 103 L146 125 L142 121 L138 126 Z" fill="#F472B6" />

    {/* Top Tilted Spiral Notebook */}
    <g transform="rotate(-11 132 62)">
      <rect x="64" y="24" width="96" height="68" rx="10" fill="url(#notebookCover)" stroke="#BAE6FD" strokeWidth="1.75" />
      <rect x="76" y="34" width="72" height="48" rx="5" fill="white" fillOpacity="0.16" />
      <line x1="84" y1="46" x2="138" y2="46" stroke="#E0F2FE" strokeWidth="2.5" strokeLinecap="round" strokeOpacity="0.85" />
      <line x1="84" y1="57" x2="128" y2="57" stroke="#E0E7FF" strokeWidth="2.5" strokeLinecap="round" strokeOpacity="0.65" />
      <line x1="84" y1="68" x2="116" y2="68" stroke="#E0E7FF" strokeWidth="2.5" strokeLinecap="round" strokeOpacity="0.5" />
      {/* Spiral metallic rings */}
      {[31, 41, 51, 61, 71, 81].map((y) => (
        <ellipse key={y} cx="64" cy={y} rx="6" ry="2.6" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="1" />
      ))}
    </g>
  </svg>
);

export const AuthLayout: React.FC<AuthLayoutProps> = ({
  title,
  subtitle,
  maxWidthClass = "max-w-md",
  children,
}) => {
  return (
    <div className="relative flex min-h-screen flex-col justify-center overflow-hidden bg-[#07071A] px-4 py-10 text-white sm:px-6 lg:px-8">
      {/* Dark Navy/Purple Gradient & Brightened Lost-Item Collage Backdrop */}
      <div className="pointer-events-none fixed inset-0 select-none overflow-hidden">
        <img
          src={authCollageBg}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-cover object-center opacity-50 brightness-125 contrast-110 saturate-125"
        />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(10,10,30,0.42)_0%,rgba(10,10,32,0.72)_58%,rgba(7,7,26,0.88)_100%)]" />
        <div className="absolute -left-24 top-12 h-96 w-96 rounded-full bg-[#7C3AED]/30 blur-[110px]" />
        <div className="absolute -right-24 top-1/4 h-96 w-96 rounded-full bg-[#2563EB]/30 blur-[110px]" />
        <div className="absolute bottom-0 left-1/3 h-80 w-80 rounded-full bg-[#6366F1]/25 blur-[120px]" />

        {/* Floating 3D Lost-and-Found Objects — LEFT SIDE */}
        {/* 1. Backpack (Left Top, Midground Crisp) */}
        <div className="animate-float-slow absolute -left-8 top-24 hidden w-36 rounded-3xl border border-violet-400/40 bg-[#171642]/75 p-2 shadow-[0_0_45px_-6px_rgba(139,92,246,0.7)] backdrop-blur-md sm:block md:left-6 md:top-24 md:w-44 xl:left-14 xl:top-16 xl:w-52">
          <div className="overflow-hidden rounded-2xl">
            <img
              src={heroRecoveryImg}
              alt=""
              aria-hidden="true"
              className="h-28 w-full scale-110 object-cover object-center brightness-125 contrast-110 md:h-32 xl:h-36"
            />
          </div>
        </div>

        {/* 2. Wristwatch, Wallet & Keys (Left Middle, Foreground High Contrast) */}
        <div className="animate-float-medium absolute -left-10 top-[42%] hidden w-44 rounded-3xl border border-sky-400/40 bg-[#151742]/80 p-2 shadow-[0_0_50px_-6px_rgba(59,130,246,0.7)] backdrop-blur-md md:block md:left-4 md:w-48 lg:left-8 lg:w-56 xl:left-16 xl:w-64">
          <div className="overflow-hidden rounded-2xl">
            <img
              src={objWatchWalletKeysImg}
              alt=""
              aria-hidden="true"
              className="h-32 w-full object-cover object-center brightness-[1.15] contrast-110 lg:h-36 xl:h-44"
            />
          </div>
        </div>

        {/* 3. Books & Spiral Notebook (Left Bottom, Depth Layer) */}
        <div className="animate-float-reverse absolute -left-4 bottom-4 w-28 rounded-3xl border border-violet-300/35 bg-[#1B174D]/70 p-2.5 opacity-60 blur-[0.4px] shadow-[0_0_40px_-6px_rgba(168,85,247,0.6)] backdrop-blur-md sm:left-4 sm:bottom-8 sm:w-36 sm:opacity-85 md:bottom-10 md:left-10 md:w-44 md:opacity-95 xl:left-20 xl:w-48">
          <BooksAndNotebook3D />
        </div>

        {/* Floating 3D Lost-and-Found Objects — RIGHT SIDE */}
        {/* 4. Mobile Phone & Campus ID Card (Right Top, Foreground Sharp) */}
        <div className="animate-float-medium absolute -right-8 top-10 w-28 rounded-3xl border border-violet-400/45 bg-[#161542]/80 p-2 opacity-60 shadow-[0_0_50px_-6px_rgba(168,85,247,0.7)] backdrop-blur-md sm:right-4 sm:top-12 sm:w-36 sm:opacity-90 md:right-6 md:w-44 lg:right-10 lg:w-52 xl:right-16 xl:w-56">
          <div className="overflow-hidden rounded-2xl">
            <img
              src={objPhoneIdImg}
              alt=""
              aria-hidden="true"
              className="h-24 w-full object-cover object-center brightness-[1.15] contrast-110 sm:h-32 md:h-40 xl:h-48"
            />
          </div>
        </div>

        {/* 5. Documents & Folders (Right Middle, Midground Crisp) */}
        <div className="animate-float-slow absolute right-4 top-[45%] hidden w-40 rounded-3xl border border-indigo-400/40 bg-[#18164A]/75 p-2 shadow-[0_0_45px_-6px_rgba(99,102,241,0.7)] backdrop-blur-md md:block md:w-44 lg:right-12 lg:w-52 xl:right-20 xl:w-56">
          <div className="overflow-hidden rounded-2xl">
            <img
              src={objFolderDocsImg}
              alt=""
              aria-hidden="true"
              className="h-32 w-full object-cover object-center brightness-[1.15] contrast-110 lg:h-36 xl:h-44"
            />
          </div>
        </div>

        {/* 6. Keys & Tan Leather Wallet Zoom Accent (Right Bottom, Soft Depth) */}
        <div className="animate-float-reverse absolute -right-6 bottom-8 hidden w-36 rounded-3xl border border-blue-400/35 bg-[#151742]/75 p-2 opacity-90 blur-[0.5px] shadow-[0_0_40px_-6px_rgba(56,189,248,0.6)] backdrop-blur-md sm:block md:right-8 md:bottom-10 md:w-44 xl:right-16 xl:w-48">
          <div className="overflow-hidden rounded-2xl">
            <img
              src={objWatchWalletKeysImg}
              alt=""
              aria-hidden="true"
              className="h-28 w-full scale-[1.35] object-cover object-[85%_60%] brightness-125 contrast-110 md:h-32 xl:h-36"
            />
          </div>
        </div>
      </div>

      {/* Subtle top back link */}
      <div className="relative z-10 mx-auto mb-4 flex w-full max-w-md justify-start sm:mb-6">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-indigo-100/80 backdrop-blur-md transition hover:border-violet-400/40 hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to FindIt AI
        </Link>
      </div>

      <div className={`animate-auth-enter relative z-10 mx-auto w-full ${maxWidthClass}`}>
        {/* Brand Logo Header with Purple-Blue Gradient Glow */}
        <Link to="/" className="group mb-7 flex flex-col items-center text-center">
          <div className="relative mb-3">
            <div className="absolute -inset-2 rounded-3xl bg-gradient-to-r from-[#8B5CF6] to-[#2563EB] opacity-55 blur-xl transition duration-300 group-hover:opacity-80" />
            <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-white/20 bg-gradient-to-br from-[#8B5CF6] via-[#6366F1] to-[#2563EB] text-white shadow-xl">
              <MapPin className="h-7 w-7 drop-shadow" />
            </div>
          </div>
          <span className="text-3xl font-extrabold tracking-tight text-white">
            FindIt{" "}
            <span className="bg-gradient-to-r from-[#C4B5FD] via-[#8B5CF6] to-[#60A5FA] bg-clip-text text-transparent">
              AI
            </span>
          </span>
          <span className="mt-0.5 text-xs font-medium tracking-wider text-indigo-200/75">
            Lost? Not for long!
          </span>
        </Link>

        {/* Glassmorphism Card */}
        <div className="auth-glass-card">
          <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/60 to-transparent" />

          <div className="text-center">
            <h1 className="bg-gradient-to-r from-white via-[#EDE9FE] to-[#93C5FD] bg-clip-text text-2xl font-extrabold tracking-tight text-transparent sm:text-3xl">
              {title}
            </h1>
            <p className="mt-2 text-sm text-indigo-100/75">{subtitle}</p>
          </div>

          {children}
        </div>

        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[11px] text-indigo-200/60">
          <ShieldCheck className="h-3.5 w-3.5 text-violet-400" />
          Protected with JWT Bearer sessions &amp; participant-only handover privacy
        </p>
      </div>
    </div>
  );
};
