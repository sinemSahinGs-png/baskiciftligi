import { expect, test } from "@playwright/test";

test.describe("LIL’ DISC case", () => {
  test("closed albums have no peek control and Kadın cover loads", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/kategori/lil-disc");
    await page.locator("#albumler").scrollIntoViewIfNeeded();

    const kadinCard = page.locator(".lil-card", { hasText: "Kadın" });
    await expect(kadinCard.locator(".lil-scene[data-can-open='true']")).toHaveCount(0);
    await expect(kadinCard.getByText("İçini gör")).toHaveCount(0);

    const kadin = kadinCard.locator(".lil-lid-front img");
    await expect(kadin).toHaveAttribute("src", /lil-disc-webp\/kadin\/cover\.webp/);
    const loaded = await kadin.evaluate((node) => {
      const image = node as HTMLImageElement;
      return {
        complete: image.complete,
        width: image.naturalWidth,
        src: image.currentSrc,
      };
    });
    expect(loaded.complete).toBe(true);
    expect(loaded.width).toBeGreaterThan(0);
    expect(loaded.src).toMatch(/lil-disc-webp\/kadin\/cover\.webp/);
  });

  test("reduced motion opens Nevermind without lid transition", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/kategori/lil-disc");
    const card = page.locator(".lil-card", { hasText: "Nevermind" });
    const peek = card.locator(".lil-peek");
    await expect(peek).toHaveCount(1, { timeout: 10_000 });
    await peek.scrollIntoViewIfNeeded();
    const lid = card.locator(".lil-lid");
    const duration = await lid.evaluate((node) => getComputedStyle(node).transitionDuration);
    const zero = duration
      .split(",")
      .map((part) => Number.parseFloat(part.trim()))
      .every((value) => value === 0);
    expect(zero, `transitionDuration=${duration}`).toBe(true);

    const ticker = await page.locator(".lil-ticker-track").evaluate((node) => {
      return getComputedStyle(node).animationName;
    });
    expect(ticker === "none" || ticker === "").toBe(true);

    await peek.focus();
    await page.keyboard.press("Enter");
    await expect(peek).toHaveAttribute("aria-expanded", "true");
    const openCase = page.locator(".lil-detail");
    await expect(openCase.locator(".lil-lid-inner img")).toHaveAttribute(
      "src",
      /lil-disc-webp\/nevermind\/inner\.webp/,
    );
    await expect(openCase.locator(".lil-disc")).toHaveAttribute(
      "src",
      /lil-disc-webp\/nevermind\/disc\.webp/,
    );
    await expect(page.locator(".lil-nav-count")).toHaveText("0");

    await peek.focus();
    await page.keyboard.press("Enter");
    await expect(peek).toHaveAttribute("aria-expanded", "false");
  });
});
