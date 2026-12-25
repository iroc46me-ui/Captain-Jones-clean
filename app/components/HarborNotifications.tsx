"use client";

import { useAuth } from "@clerk/nextjs";
import { Mail, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

type UnreadConversation = {
  id: string;
  listingTitle: string;
  unreadCount: number;
  scope: "buyer" | "seller";
};

export default function HarborNotifications() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const [result, setResult] = useState<{
    owner: string;
    conversations: UnreadConversation[];
  } | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setResult(null);
    setOpen(false);

    if (!isLoaded || !isSignedIn || !userId) return;

    let active = true;
    let busy = false;
    const controller = new AbortController();

    async function refresh() {
      if (!active || busy || document.hidden) return;
      busy = true;

      try {
        const response = await fetch("/api/harbor-unread", {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) return;

        const data = await response.json();

        if (active && data.success &&
            Array.isArray(data.conversations)) {
          setResult({
            owner: userId!,
            conversations: data.conversations,
          });
        }
      } catch {
        // Notifications must not interrupt shopping.
      } finally {
        busy = false;
      }
    }

    void refresh();

    const timer = window.setInterval(refresh, 60000);

    window.addEventListener("focus", refresh);
    window.addEventListener("harbor-unread-refresh", refresh);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("harbor-unread-refresh", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isLoaded, isSignedIn, userId]);

  const conversations =
    result && result.owner === userId
      ? result.conversations : [];

  const count = conversations.reduce(
    (sum, item) => sum + Number(item.unreadCount), 0
  );

  if (!isSignedIn || count === 0) return null;

  return (
    <aside className="fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)]">
      {open && (
        <section className="mb-3 w-80 max-w-full rounded-2xl border border-amber-300/40 bg-slate-950 p-4 text-stone-100 shadow-xl">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-amber-200">
              Harbor Messages
            </h2>
            <button
              type="button"
              aria-label="Close notifications"
              onClick={() => setOpen(false)}
              className="p-2"
            >
              <X size={20} />
            </button>
          </div>

          <div className="max-h-[50vh] space-y-2 overflow-y-auto">
            {conversations.map(item => (
              <Link
                key={item.id}
                href={
                  (item.scope === "seller"
                    ? "/seller-chest/harbor-messages/"
                    : "/captains-locker/messages/") +
                  encodeURIComponent(item.id)
                }
                onClick={() => {
                  setOpen(false);
                  window.dispatchEvent(
                    new Event("harbor-conversation-refresh")
                  );
                }}
                className="block rounded-xl border border-white/10 p-3 hover:bg-white/10"
              >
                <p className="break-words font-semibold">
                  {item.listingTitle}
                </p>
                <p className="mt-1 text-sm text-cyan-200">
                  {item.unreadCount} unread
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <button
        type="button"
        aria-label={count + " unread Harbor messages"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="ml-auto flex min-h-12 items-center gap-2 rounded-full border border-amber-300/50 bg-slate-950 px-4 py-3 text-amber-200 shadow-lg"
      >
        <Mail size={22} />
        <span className="text-sm font-bold">Harbor</span>
        <span className="rounded-full bg-amber-300 px-2 py-0.5 text-sm font-bold text-slate-950">
          {count > 99 ? "99+" : count}
        </span>
      </button>
    </aside>
  );
}
