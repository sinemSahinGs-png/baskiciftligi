export type TrendyolProductStarKind = "summary" | "review";

export type TrendyolProductStarReview = {
  id: string;
  kind: TrendyolProductStarKind;
  contentId: string;
  productName: string;
  productUrl: string;
  imageUrl?: string;
  authorName: string;
  body: string;
  rating: number;
  datePublished: string;
  datePublishedMs: number;
  aggregateRating?: number;
  /** Toplam yıldızlı değerlendirme (yorumlu + yorumsuz). */
  aggregateRatingCount?: number;
  /** Metinli yorum sayısı. */
  aggregateCommentCount?: number;
};

export type TrendyolProductReviewsSnapshot = {
  content: TrendyolProductStarReview[];
  /** Ürün bazlı güncel puan özetleri (yüksek değerlendirme üstte). */
  summaries: TrendyolProductStarReview[];
  /** Metinli / yıldızlı yorumlar — en yeniden eskiye. */
  reviews: TrendyolProductStarReview[];
  productCount: number;
  scannedProducts: number;
  ratingSummaryCount: number;
  reviewCount: number;
  /** Mağaza genel ortalama (özetlerden). */
  storeAverageRating: number | null;
  storeRatingCount: number;
  fetchedAt: string;
  note?: string;
};
