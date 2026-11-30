"use client";

import type { Route } from "next";
import { useTranslations } from "next-intl";

import { mineralCutouts } from "@/components/home-industrial/industrial-slots";
import { ScrollWords } from "@/components/home-industrial/scroll-words";
import { SlotImage } from "@/components/home-industrial/slot-image";
import { HomeTrackLink } from "@/components/home/home-track-link";

export function WholesaleBand() {
  const t = useTranslations();
  return (
    <section
      id="toptan-bayiler"
      data-home-theme="void"
      data-octo-zone="commerce"
      className="octo-band octo-band-void"
      aria-labelledby="wholesale-heading"
    >
      <div className="hi-shell octo-band-shell">
        <article className="octo-wholesale octo-wholesale-chamber">
          <span className="octo-wholesale-media" data-wholesale-banner="" aria-hidden="true">
            <SlotImage
              src={mineralCutouts.wholesaleBanner}
              alt=""
              fill
              priority
              className="object-cover"
              sizes="(max-width: 767px) 100vw, 100vw"
            />
          </span>
          <div className="octo-wholesale-copy">
            <ScrollWords
              as="h2"
              id="wholesale-heading"
              className="octo-band-title octo-band-title-light"
              text={t("home.wholesalePlanTitle")}
            />
            <ScrollWords as="p" className="octo-band-lede" text={t("home.wholesalePlanCopy")} />
            <HomeTrackLink
              event="corporate_cta_clicked"
              href={"/toptan" as Route}
              className="octo-start-cta"
            >
              {t("home.wholesalePlanCta")}
            </HomeTrackLink>
          </div>
        </article>
      </div>
    </section>
  );
}
