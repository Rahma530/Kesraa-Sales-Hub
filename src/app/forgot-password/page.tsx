"use client";

import { useState } from "react";
import Link from "next/link";
import { getErrorMessage } from "@/lib/errors";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "حدث خطأ");
      setSent(true);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-kesra-hero px-4">
      <div className="glass-panel w-full max-w-md p-10 py-12">
        <div className="mb-10 text-center">
          <h1 className="text-3xl font-bold text-white">Kesra CRM</h1>
          <p className="mt-1 text-sm text-[#a89bb8]">إعادة تعيين كلمة المرور</p>
        </div>

        {sent ? (
          <div className="flex flex-col gap-4 text-center">
            <p className="text-sm text-slate-300">
              لو في حساب مسجل بـ <span dir="ltr" className="font-semibold text-white">{email}</span>، تم إرسال رابط إعادة تعيين كلمة المرور إليه. افحص بريدك الوارد (وملف الـ spam) — الرابط صالح لمدة ساعة واحدة.
            </p>
            <Link href="/login" className="btn-primary w-full text-center">
              العودة لتسجيل الدخول
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">
                البريد الإلكتروني
              </label>
              <input
                type="email"
                className="input-field w-full"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
              <p className="mt-1.5 text-xs text-slate-500">
                أدخل نفس البريد الإلكتروني اللي سجّلت دخولك بيه — هنبعتلك رابط إعادة التعيين عليه.
              </p>
            </div>

            {error && (
              <p className="rounded-lg bg-status-hot/10 px-3 py-2 text-sm text-status-hot">
                {error}
              </p>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? "جاري الإرسال..." : "إرسال رابط إعادة التعيين"}
            </button>

            <Link href="/login" className="block text-center text-xs text-slate-400 hover:text-white">
              العودة لتسجيل الدخول
            </Link>
          </form>
        )}
      </div>
    </div>
  );
}
