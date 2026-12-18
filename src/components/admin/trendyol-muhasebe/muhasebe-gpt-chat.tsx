"use client";

import { useMemo, useState } from "react";
import { ExternalLink, MessageSquare } from "lucide-react";

import { TrendyolOceanShell } from "@/components/admin/trendyol-ocean-shell";

import "@/styles/muhasebe-ocean-glass.css";

const DEFAULT_CHAT_URL = "https://chatgpt.com/";

export function MuhasebeGptChat({
  chatUrl = DEFAULT_CHAT_URL,
}: {
  chatUrl?: string;
}) {
  const [frameBlocked, setFrameBlocked] = useState(false);
  const href = useMemo(() => {
    try {
      const u = new URL(chatUrl);
      if (u.protocol !== "https:") return DEFAULT_CHAT_URL;
      return u.toString();
    } catch {
      return DEFAULT_CHAT_URL;
    }
  }, [chatUrl]);

  return (
    <TrendyolOceanShell theme="muhasebe" label="Muhasebe">
      <div className="muhasebe-gpt-panel">
        <header className="muhasebe-gpt-head">
          <div>
            <p className="muhasebe-gpt-kicker">
              <MessageSquare size={14} aria-hidden /> ChatGPT sohbet
            </p>
            <h1>Muhasebe</h1>
            <p className="muhasebe-gpt-lead">
              Muhasebe buradan ChatGPT sohbetine bağlanır. Oturum açık değilse ChatGPT’de giriş
              yapman gerekir; özel sohbet linkini env ile sabitleyebilirsin.
            </p>
          </div>
          <a
            className="muhasebe-gpt-open"
            href={href}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={16} aria-hidden />
            Sohbeti yeni sekmede aç
          </a>
        </header>

        {frameBlocked ? (
          <div className="muhasebe-gpt-fallback">
            <p>
              ChatGPT bu sayfada gömülmeyi engelliyor. Sohbeti yeni sekmede aç — giriş yaptığın
              hesap ve son sohbetlerin orada.
            </p>
            <a className="muhasebe-gpt-open" href={href} target="_blank" rel="noreferrer">
              ChatGPT’yi aç
            </a>
          </div>
        ) : (
          <div className="muhasebe-gpt-frame-wrap">
            <iframe
              title="ChatGPT muhasebe sohbeti"
              src={href}
              className="muhasebe-gpt-frame"
              referrerPolicy="no-referrer"
              onLoad={() => {
                /* Many browsers leave a blank frame when XFO blocks; user can use the button. */
              }}
              onError={() => setFrameBlocked(true)}
            />
            <button
              type="button"
              className="muhasebe-gpt-frame-hint"
              onClick={() => setFrameBlocked(true)}
            >
              Çerçeve boş mu? Yeni sekmede aç
            </button>
          </div>
        )}
      </div>
    </TrendyolOceanShell>
  );
}
