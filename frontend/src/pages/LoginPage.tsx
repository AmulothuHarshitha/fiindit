import React, { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Lock, LogIn, Mail } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { AlertBanner } from "../components/common/AlertBanner";
import { AuthLayout } from "../components/layout/AuthLayout";
import { parseApiError } from "../utils/error";

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export const LoginPage: React.FC = () => {
  const { isAuthenticated, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const fromPath =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ||
    "/dashboard";

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setApiError(null);
    try {
      await login(values.email, values.password);
      navigate(fromPath, { replace: true });
    } catch (err) {
      setApiError(parseApiError(err).message);
    }
  };

  return (
    <AuthLayout
      title="Welcome Back!"
      subtitle="Your lost items are one step closer to home."
    >
      {apiError && <AlertBanner variant="error" dark message={apiError} className="mt-5" />}

      <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
        <div>
          <label
            htmlFor="login-email"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
          >
            Email address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-300/65" />
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              className="auth-input pl-10"
              placeholder="you@example.com"
              {...register("email")}
            />
          </div>
          {errors.email && (
            <p className="mt-1.5 text-xs text-rose-300">{errors.email.message}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
          >
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-300/65" />
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              className="auth-input pl-10 pr-11"
              placeholder="Enter your password"
              {...register("password")}
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-indigo-200/70 transition hover:bg-white/10 hover:text-white"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && (
            <p className="mt-1.5 text-xs text-rose-300">{errors.password.message}</p>
          )}
        </div>

        <button type="submit" disabled={isSubmitting} className="auth-btn-gradient mt-2">
          <LogIn className="h-4 w-4" />
          {isSubmitting ? "Signing in..." : "Sign In"}
        </button>
      </form>

      <p className="mt-4 text-center text-[11px] text-indigo-200/60">
        Session uses Bearer JWT stored in tab sessionStorage (cleared on sign-out or tab close).
      </p>

      <div className="mt-5 border-t border-white/10 pt-5 text-center text-sm text-indigo-100/80">
        Don&apos;t have an account?{" "}
        <Link
          to="/register"
          className="bg-gradient-to-r from-[#C4B5FD] to-[#60A5FA] bg-clip-text font-bold text-transparent transition hover:brightness-125"
        >
          Create Account
        </Link>
      </div>
    </AuthLayout>
  );
};
