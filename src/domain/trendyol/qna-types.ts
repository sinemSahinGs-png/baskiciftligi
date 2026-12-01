export type TrendyolQuestionStatus =
  | "WAITING_FOR_ANSWER"
  | "WAITING_FOR_APPROVE"
  | "ANSWERED"
  | "REPORTED"
  | "REJECTED"
  | "UNANSWERED";

export type TrendyolQuestion = {
  id: number;
  text: string;
  status: TrendyolQuestionStatus | string;
  creationDate: number;
  customerId?: number;
  userName?: string;
  showUserName?: boolean;
  productName?: string;
  productMainId?: string;
  imageUrl?: string;
  webUrl?: string;
  public?: boolean;
  answeredDateMessage?: string;
  answer?: {
    id: number;
    creationDate: number;
    text: string;
  } | null;
};

export type TrendyolQuestionsPage = {
  content: TrendyolQuestion[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
};
