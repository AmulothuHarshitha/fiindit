import React from "react";
import { Link } from "react-router-dom";
import { Compass } from "lucide-react";

export const NotFoundPage: React.FC = () => (
  <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F3FB] px-4 text-center">
    <div className="rounded-2xl bg-violet-100 p-4 text-[#6D28D9]">
      <Compass className="h-8 w-8" />
    </div>
    <h1 className="mt-4 text-3xl font-bold text-[#141236]">Page Not Found</h1>
    <p className="mt-2 max-w-md text-sm text-slate-600">
      The requested route does not exist in FindIt AI.
    </p>
    <Link to="/" className="btn-primary mt-6">
      Return Home
    </Link>
  </div>
);
