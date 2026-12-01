export type TrendyolProductStarReview = {
  id: string;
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
  aggregateReviewCount?: number;
};

export type TrendyolProductReviewsSnapshot = {
  content: TrendyolProductStarReview[];
  productCount: number;
  scannedProducts: number;
  fetchedAt: string;
  note?: string;
};
