"use client";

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
      </div>
    </section>
  );
}
