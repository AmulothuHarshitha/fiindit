import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut, Save, Shield, UserCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { authService } from "../services/authService";
import { AlertBanner } from "../components/common/AlertBanner";
import { StatusBadge } from "../components/common/StatusBadge";
import { parseApiError } from "../utils/error";
import { formatDateTime } from "../utils/format";

export const ProfilePage: React.FC = () => {
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [phone, setPhone] = useState(user?.phone_number || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name || "");
      setPhone(user.phone_number || "");
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await authService.updateProfile({
        full_name: fullName.trim(),
        phone_number: phone.trim() || undefined,
      });
      await refreshUser();
      setSuccess("Profile updated successfully.");
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#141236]">Profile &amp; Account Settings</h1>
        <p className="text-sm text-slate-600">Manage your account information and session.</p>
      </div>

      {error && <AlertBanner variant="error" message={error} />}
      {success && <AlertBanner variant="success" message={success} />}

      <div className="card space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <UserCircle className="h-10 w-10 text-[#141236]" />
            <div>
              <p className="font-bold text-[#141236]">{user?.full_name}</p>
              <p className="text-xs text-slate-500">{user?.email}</p>
            </div>
          </div>
          <StatusBadge value={user?.role || "user"} />
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Full name</label>
            <input
              type="text"
              required
              minLength={2}
              className="input-field"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Phone number</label>
            <input
              type="tel"
              className="input-field"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Optional"
            />
          </div>
          <p className="text-xs text-slate-500">
            Member since {formatDateTime(user?.created_at)}
          </p>
          <button type="submit" disabled={saving} className="btn-primary">
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </form>
      </div>

      <div className="card space-y-3">
        <div className="flex items-center gap-2 font-semibold text-[#141236]">
          <Shield className="h-4 w-4 text-[#10B981]" />
          Privacy &amp; Session Security
        </div>
        <p className="text-xs text-slate-600">
          Passwords are hashed with Argon2 and private ownership verification answers are hashed
          with salted PBKDF2-HMAC-SHA256 on the server. Signing out immediately revokes your
          current JWT on the backend.
        </p>
        <button type="button" onClick={handleLogout} className="btn-danger text-xs">
          <LogOut className="h-4 w-4" />
          Sign Out &amp; Revoke Session
        </button>
      </div>
    </div>
  );
};
