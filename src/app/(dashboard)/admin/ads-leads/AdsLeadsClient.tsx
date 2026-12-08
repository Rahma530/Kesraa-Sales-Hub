"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link as LinkIcon, RefreshCw } from "lucide-react";
import { getErrorMessage } from "@/lib/errors";

type Config = {
  sheetUrl: string;
  lastSyncedAt: string | Date | null;
  lastSyncCount: number | null;
} | null;

export default function AdsLeadsClient({ initialConfig }: { initialConfig: Config }) {
  const router = useRouter();
  const [sheetUrl, setSheetUrl] = useState(initialConfig?.sheetUrl ?? "");
  const [config, setConfig] = useState(initialConfig);
  const [savingLink, setSavingLink] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);

  const handleSaveLink = async () => {
    setSavingLink(true);
    setMessage(null);
    try {
      const res = await fetch("/api/ads-sheet/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sheetUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setConfig(data.config);
      setMessage({ type: "success", text: "تم حفظ رابط الشيت." });
    } catch (e) {
      setMessage({ type: "error", text: getErrorMessage(e) });
    } finally {
      setSavingLink(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setMessage(null);
    try {
      const res = await fetch("/api/ads-sheet/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setMessage({
        type: "success",
        text: `تم سحب ${data.newCount} Lead جديد وتوزيعهم تلقائيًا على فريق Tele-Sales${data.skippedCount ? `، و${data.skippedCount} كانوا موجودين بالفعل وتم تخطيهم` : ""}.`,
      });
      router.refresh();
    } catch (e) {
      setMessage({ type: "error", text: getErrorMessage(e) });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      {message && (
        <div
          className={`rounded-xl border p-4 text-sm ${
            message.type === "error"
              ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="bg-[#121826] p-6 rounded-3xl border border-white/5 shadow-xl">
        <h2 className="text-2xl font-bold text-white mb-2 flex items-center gap-2">
          <LinkIcon size={18} className="text-accent" /> شيت Google الخاص بالـ Ads
        </h2>
        <p className="text-slate-400 text-sm mb-6">
          الصق رابط شيت الـ Ads leads هنا. يمكن تغييره في أي وقت — فقط تأكد أولًا أن الشيت تمت مشاركته
          (Viewer) مع إيميل الـ service account. الـ Leads الجديدة التي يتم سحبها تُوزّع تلقائيًا وبالتساوي
          على فريق Tele-Sales النشط، تمامًا مثل رفع ملف Excel.
        </p>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/..."
            className="flex-1 rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-accent/50"
          />
          <button
            onClick={handleSaveLink}
            disabled={savingLink || !sheetUrl}
            className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-accent hover:opacity-90 transition disabled:opacity-50 whitespace-nowrap"
          >
            {savingLink ? "..." : "حفظ الرابط"}
          </button>
          <button
            onClick={handleSync}
            disabled={syncing || !config}
            className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-500 transition disabled:opacity-50 whitespace-nowrap flex items-center justify-center gap-2"
          >
            <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
            {syncing ? "جاري المزامنة..." : "مزامنة الآن"}
          </button>
        </div>

        {config?.lastSyncedAt && (
          <p className="text-xs text-slate-500 mt-3">
            آخر مزامنة: {new Date(config.lastSyncedAt).toLocaleString()} — تم سحب {config.lastSyncCount ?? 0} Lead جديد.
          </p>
        )}
      </div>
    </div>
  );
}
