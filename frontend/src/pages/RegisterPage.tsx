import React, { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Lock, Mail, Phone, User, UserPlus } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { AlertBanner } from "../components/common/AlertBanner";
import { AuthLayout } from "../components/layout/AuthLayout";
import { parseApiError } from "../utils/error";

const registerSchema = z
  .object({
    full_name: z.string().min(2, "Full name must be at least 2 characters."),
    email: z.string().email("Please enter a valid email address."),
    phone_number: z.string().optional(),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters.")
      .regex(/[A-Z]/, "Must contain at least one uppercase letter.")
      .regex(/[a-z]/, "Must contain at least one lowercase letter.")
      .regex(/\d/, "Must contain at least one number."),
    confirm_password: z.string().min(1, "Please confirm your password."),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: "Passwords do not match.",
    path: ["confirm_password"],
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export const RegisterPage: React.FC = () => {
  const { isAuthenticated, register: registerUser, login } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const onSubmit = async (values: RegisterFormValues) => {
    setApiError(null);
    setSuccessMsg(null);
    try {
      await registerUser({
        full_name: values.full_name,
        email: values.email,
        password: values.password,
        phone_number: values.phone_number || undefined,
      });
      await login(values.email, values.password);
      setSuccessMsg("Account created! Redirecting to dashboard...");
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setApiError(parseApiError(err).message);
    }
  };

  return (
    <AuthLayout
      title="Join FindIt AI"
      subtitle="Start your journey to recover lost belongings."
      maxWidthClass="max-w-lg"
    >
      {apiError && <AlertBanner variant="error" dark message={apiError} className="mt-5" />}
      {successMsg && <AlertBanner variant="success" dark message={successMsg} className="mt-5" />}

      <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
        <div>
          <label
            htmlFor="reg-name"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
          >
            Full name
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-300/65" />
            <input
              id="reg-name"
              type="text"
              className="auth-input pl-10"
              placeholder="Rahul Sharma"
              {...register("full_name")}
            />
          </div>
          {errors.full_name && (
            <p className="mt-1.5 text-xs text-rose-300">{errors.full_name.message}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="reg-email"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
            >
              Email address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-300/65" />
              <input
                id="reg-email"
                type="email"
                className="auth-input pl-10"
                placeholder="rahul@example.com"
                {...register("email")}
              />
            </div>
            {errors.email && (
              <p className="mt-1.5 text-xs text-rose-300">{errors.email.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="reg-phone"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
            >
              Phone number (optional)
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-300/65" />
              <input
                id="reg-phone"
                type="tel"
                className="auth-input pl-10"
                placeholder="+91-9000000001"
                {...register("phone_number")}
              />
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="reg-password"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
          >
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-300/65" />
            <input
              id="reg-password"
              type={showPassword ? "text" : "password"}
              className="auth-input pl-10 pr-11"
              placeholder="Min 8 chars, upper, lower, digit"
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

        <div>
          <label
            htmlFor="reg-confirm"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
          >
            Confirm password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-300/65" />
            <input
              id="reg-confirm"
              type={showPassword ? "text" : "password"}
              className="auth-input pl-10"
              placeholder="Re-enter password"
              {...register("confirm_password")}
            />
          </div>
          {errors.confirm_password && (
            <p className="mt-1.5 text-xs text-rose-300">{errors.confirm_password.message}</p>
          )}
        </div>

        <button type="submit" disabled={isSubmitting} className="auth-btn-gradient mt-2">
          <UserPlus className="h-4 w-4" />
          {isSubmitting ? "Creating account..." : "Create Account"}
        </button>
      </form>

      <div className="mt-5 border-t border-white/10 pt-5 text-center text-sm text-indigo-100/80">
        Already registered?{" "}
        <Link
          to="/login"
          className="bg-gradient-to-r from-[#C4B5FD] to-[#60A5FA] bg-clip-text font-bold text-transparent transition hover:brightness-125"
        >
          Sign In
        </Link>
      </div>
    </AuthLayout>
  );
};
