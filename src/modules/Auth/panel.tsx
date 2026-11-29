import React, { useState } from "react";
import { LoginFormData, initialLoginForm, AuthSessionState } from "./model.ts";
import { AuthController } from "./controller.ts";
import { ForgotPasswordWindow } from "./window.tsx";
import civicBuildingImg from "../../assets/images/civic_administration_building_1795928503750.jpg";
import {
  Eye,
  EyeOff,
  Lock,
  User,
  Info,
  ShieldCheck,
  ArrowRight
} from "lucide-react";

interface AuthPanelProps {
  onLoginSuccess: (session: AuthSessionState) => void;
  onOpenPrivacy?: () => void;
  idleTimeoutNotice?: string | null;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({
  onLoginSuccess,
  onOpenPrivacy,
  idleTimeoutNotice = null
}) => {
  const [form, setForm] = useState<LoginFormData>(initialLoginForm);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  // Check if logout was due to idle session timeout
  const [sessionTimeoutAlert, setSessionTimeoutAlert] = useState<string | null>(() => {
    if (idleTimeoutNotice) return idleTimeoutNotice;
    const reason = localStorage.getItem("gtax_logout_reason");
    if (reason === "idle_timeout") {
      localStorage.removeItem("gtax_logout_reason");
      return "Your session timed out due to inactivity. Please sign in again.";
    }
    return null;
  });

  const [isForgotOpen, setIsForgotOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.identifier || !form.password) {
      setErrorMessage("Please enter both email or mobile and password.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await AuthController.login(form);
      if (res.success && res.data) {
        onLoginSuccess({
          isAuthenticated: true,
          user: res.data.user,
          role: res.data.role,
          rights: res.data.rights || [],
          token: res.data.token
        });
      } else {
        setErrorMessage(res.message);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 sm:p-6 lg:p-8 font-sans selection:bg-emerald-600 selection:text-white"
      style={{ backgroundColor: "#ddebdd" }}
    >
      {/* Uniform Card Container */}
      <div
        className="w-full max-w-5xl rounded-3xl shadow-[0_25px_60px_-15px_rgba(20,50,30,0.12)] border border-[#bddbbd] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[620px]"
        style={{ backgroundColor: "#ddebdd" }}
      >
        {/* Left Side: Professional Full-Bleed Civic Showcase with Clean Info Content */}
        <div className="lg:col-span-6 relative overflow-hidden flex flex-col justify-end p-6 sm:p-8 text-white min-h-[380px] lg:min-h-full">
          {!imgFailed ? (
            <img
              src={civicBuildingImg}
              alt="Municipal City Hall & Revenue Administration Center"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover select-none"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900" />
          )}

          {/* Measured High-Contrast Bottom Scrim */}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent pointer-events-none" />

          {/* Clean Info Content Box */}
          <div className="relative z-10 p-4 rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 text-white space-y-1.5 max-w-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <Info className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>System Information (प्रणाली विवरण)</span>
            </div>
            <div className="text-[11px] text-slate-200 leading-relaxed">
              Gtax Municipal Revenue &amp; Property Tax Administration Portal
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1.5 border-t border-white/10 font-mono">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>256-Bit SSL Encrypted</span>
              </span>
              {/* <span>FY 2081/82 BS</span> */}
            </div>
          </div>
        </div>

        {/* Right Side: Professional Clean Login Form */}
        <div
          className="lg:col-span-6 px-6 py-8 sm:px-10 sm:py-10 lg:p-12 flex flex-col justify-between"
          style={{ backgroundColor: "#ddebdd" }}
        >
          <div className="w-full max-w-sm mx-auto">
            {/* Brand Header */}
            <div className="mb-6">
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white font-black text-base flex items-center justify-center shadow-xs">
                  G
                </div>
                <div>
                  <h1 className="font-bold text-lg text-slate-900 leading-tight">
                    Gtax Enterprise
                  </h1>
                  <p className="text-[11px] text-slate-600">
                    Municipal Property Tax &amp; Revenue Portal
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-600 mt-2">
                Sign in with your official municipal credentials to access revenue and taxpayer assessments.
              </p>
            </div>

            {/* Session Timeout Notice */}
            {sessionTimeoutAlert && (
              <div className="mb-4 p-3 text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl flex items-center justify-between gap-2">
                <span>{sessionTimeoutAlert}</span>
                <button
                  type="button"
                  onClick={() => setSessionTimeoutAlert(null)}
                  className="font-semibold underline text-amber-700 shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Error Message */}
            {errorMessage && (
              <div className="mb-4 p-3 text-xs bg-rose-50 border border-rose-200 text-rose-700 rounded-xl">
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  User ID / Official Email (प्रयोगकर्ता / इमेल)
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={form.identifier}
                    onChange={(e) => setForm({ ...form, identifier: e.target.value })}
                    placeholder="e.g. superadmin@gtax.enterprise"
                    aria-label="User ID or Email"
                    className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 rounded-xl shadow-2xs focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 transition-colors placeholder:text-slate-400"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password (गोप्य पासवर्ड)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="Enter your account password"
                    aria-label="Password"
                    className="w-full pl-10 pr-11 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 rounded-xl shadow-2xs focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 transition-colors placeholder:text-slate-400"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.rememberMe}
                    onChange={(e) => setForm({ ...form, rememberMe: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                  <span>Remember Me</span>
                </label>

                <button
                  type="button"
                  onClick={() => setIsForgotOpen(true)}
                  className="text-xs text-emerald-800 hover:text-emerald-950 font-medium hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full mt-2 py-3 bg-gradient-to-r from-emerald-700 to-teal-700 hover:from-emerald-600 hover:to-teal-600 text-white font-bold text-xs tracking-wider uppercase rounded-xl shadow-sm hover:shadow-md disabled:opacity-50 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{submitting ? "Authenticating..." : "Sign In to Portal"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {/* Bottom Links */}
            <div className="mt-6 pt-3 flex items-center justify-center gap-3 text-xs text-slate-600">
              {onOpenPrivacy && (
                <button
                  type="button"
                  onClick={onOpenPrivacy}
                  className="hover:text-slate-900 transition-colors cursor-pointer"
                >
                  Privacy Policy &amp; Terms
                </button>
              )}
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-[11px] text-slate-500 font-mono">
                GovTech Nepal Compliant
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Forgot Password Modal Dialog */}
      <ForgotPasswordWindow
        isOpen={isForgotOpen}
        onClose={() => setIsForgotOpen(false)}
      />
    </div>
  );
};

