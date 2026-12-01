/** Heuristic selectors for Robom SPA — refined after live login probe. */

export const LOGIN = {
  email: 'input[placeholder*="E-Posta" i], input[type="email"], input[name*="email" i]',
  password: 'input[placeholder*="Şifre" i], input[type="password"]',
  submit: 'button:has-text("Giriş Yap"), button[type="submit"]',
};

export const CAPTCHA = [
  'iframe[src*="recaptcha"]',
  'iframe[src*="hcaptcha"]',
  '[class*="captcha" i]',
  'text=/doğrulama|captcha|ben robot değilim/i',
];

export const NAV = {
  ecommerce: [
    'a:has-text("E-Ticaret")',
    'a:has-text("Eticaret")',
    'button:has-text("E-Ticaret")',
    'text=E-Ticaret',
  ],
  orders: [
    'a:has-text("Sipariş")',
    'a:has-text("Siparişler")',
    'button:has-text("Sipariş")',
    'text=Siparişler',
  ],
  invoices: [
    'a:has-text("Fatura")',
    'a:has-text("Faturalar")',
    'button:has-text("Fatura")',
    'text=Faturalar',
  ],
  drafts: [
    'a:has-text("Taslak")',
    'button:has-text("Taslak")',
    'text=/Taslak|Onay bekleyen/i',
  ],
  trendyol: ['a:has-text("Trendyol")', 'button:has-text("Trendyol")', 'text=Trendyol'],
};

export const SEARCH = [
  'input[placeholder*="Ara" i]',
  'input[placeholder*="Sipariş" i]',
  'input[type="search"]',
  'input[name*="search" i]',
];

export const APPROVE = [
  'button:has-text("Resmileştir")',
  'button:has-text("Onayla ve Resmileştir")',
  'button:has-text("Onayla")',
  'button:has-text("Fatura Kes")',
  'button:has-text("Kes")',
  'button:has-text("Onay")',
];

export const INVOICE_NUMBER = [
  'text=/Fatura\\s*No[:.\\s]/s*[A-Z0-9]{3,}/i',
  '[data-testid*="invoice" i]',
];
