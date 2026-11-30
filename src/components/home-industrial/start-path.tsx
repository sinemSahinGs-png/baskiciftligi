"use client";

import { useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { mineralCutouts } from "@/components/home-industrial/industrial-slots";
import { ScrollWords } from "@/components/home-industrial/scroll-words";
import { SlotImage } from "@/components/home-industrial/slot-image";
import { HomeTrackLink } from "@/components/home/home-track-link";

export function StartPath() {
  const t = useTranslations();

  return (
    <section
      id="nereden-baslamali"
      data-home-theme="copper"
      data-octo-zone="atelier"
      className="octo-band octo-band-copper octo-portals"
      aria-labelledby="start-path-heading"
    >
      <div className="hi-shell octo-band-shell">
        <ScrollWords
          as="h2"
          id="start-path-heading"
          className="octo-band-title octo-band-title-light hi-title"
          text={t("home.startPathTitle")}
        />
        <div className="octo-chambers">
          <article className="octo-chamber octo-chamber-sand" data-portal="file">
            <div className="octo-chamber-stage">
              <span className="octo-chamber-photo">
                <SlotImage
                  src={mineralCutouts.startFilePhoto}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="(max-width: 767px) 100vw, 42vw"
                />
              </span>
            </div>
            <div className="octo-chamber-copy">
              <h3>{t("home.startFileTitle")}</h3>
              <p>{t("home.startFileCopy")}</p>
              <HomeTrackLink
                event="upload_cta_clicked"
                href={"/model-yukle" as Route}
                className="octo-start-cta"
              >
                {t("home.startFileCta")}
              </HomeTrackLink>
            </div>
          </article>
          <article className="octo-chamber octo-chamber-rock" data-portal="find">
            <div className="octo-chamber-stage">
              <span className="octo-chamber-photo">
                <SlotImage
                  src={mineralCutouts.startFindPhoto}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="(max-width: 767px) 100vw, 42vw"
                />
              </span>
            </div>
            <div className="octo-chamber-copy">
              <h3>{t("home.startFindTitle")}</h3>
              <p>{t("home.startFindCopy")}</p>
              <Link href={"/hazir-modeller" as Route} className="octo-start-cta octo-start-cta-ghost">
                {t("home.startFindCta")}
              </Link>
            </div>
          </article>
        </div>
        <IdeaNoteForm />
      </div>
    </section>
  );
}

function IdeaNoteForm() {
  const t = useTranslations();
  const [status, setStatus] = useState<"idle" | "sending" | "ok" | "error">("idle");
  const [message, setMessage] = useState("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setStatus("sending");
    setMessage("");
    try {
      const response = await fetch("/api/hazir-modeller/consultation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "homepage",
          customerName: String(data.get("name") ?? ""),
          customerPhone: String(data.get("phone") ?? ""),
          customerEmail: String(data.get("email") ?? ""),
          customerNote: String(data.get("note") ?? ""),
        }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) {
        setStatus("error");
        setMessage(payload.error ?? t("special.fail"));
        return;
      }
      setStatus("ok");
      setMessage(payload.message ?? t("special.ok"));
      form.reset();
    } catch {
      setStatus("error");
      setMessage(t("special.connection"));
    }
  }

  return (
    <form
      id="bize-anlat"
      className="octo-idea-form"
      onSubmit={(event) => void onSubmit(event)}
      aria-labelledby="octo-idea-heading"
    >
      <h3 id="octo-idea-heading">{t("home.startIdeaCopy")}</h3>
      <label>
        {t("special.name")}
        <input name="name" required minLength={2} maxLength={120} autoComplete="name" />
      </label>
      <label>
        {t("special.phone")}
        <input name="phone" required minLength={7} maxLength={30} autoComplete="tel" />
      </label>
      <label>
        {t("special.email")}
        <input name="email" type="email" maxLength={160} autoComplete="email" />
      </label>
      <label>
        {t("special.note")}
        <textarea
          name="note"
          required
          minLength={8}
          maxLength={800}
          rows={5}
          placeholder={t("special.placeholder")}
        />
      </label>
      <button type="submit" disabled={status === "sending"}>
        {status === "sending" ? t("special.sending") : t("special.send")}
      </button>
      {message ? (
        <p role="status" data-idea-status={status}>
          {message}
        </p>
      ) : null}
    </form>
  );
}
