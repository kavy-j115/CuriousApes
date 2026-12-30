"use client";

import { useState } from "react";
import StoreLoginForm from "./StoreLoginForm";

// Shown once, on a merchant's first visit from Shopify. Always skippable: the dashboard works without
// it, and the same form stays on the Profile page.
export default function StoreLoginPrompt({ cookieName, onClose }: { cookieName: string; onClose: () => void }) {
  const [created, setCreated] = useState(false);

  function close() {
    document.cookie = `${cookieName}=1; path=/; max-age=31536000; samesite=lax`;
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/75 p-3">
      <div role="dialog" aria-modal="true" aria-label="Create your login" className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
        <h2 className="mb-1 text-base font-semibold text-zinc-50">Create your login</h2>
        <p className="mb-4 text-sm leading-relaxed text-zinc-400">
          Set an email and password to sign in to this dashboard without going through Shopify.
        </p>
        <StoreLoginForm onCreated={() => setCreated(true)} onSkip={close} />
        {created && (
          <button type="button" onClick={close} className="mt-4 rounded-md bg-accent px-3 py-2 text-sm font-medium text-white">
            Continue
          </button>
        )}
      </div>
    </div>
  );
}
