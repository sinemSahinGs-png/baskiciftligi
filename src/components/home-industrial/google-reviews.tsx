const REVIEWS = [
  {
    name: "Berke Can Aydın",
    text: "Kendi STL dosyamı yükledim, fiyat hemen çıktı. Destek bir ölçü uyarısı verdi, düzelttim, baskı tertemiz geldi. İkinci siparişi de buradan vereceğim.",
  },
  {
    name: "Kutay Güleç",
    text: "NFC anahtarlığı sipariş ettim, kutu özenliydi. Telefona yaklaştırınca albüm sorunsuz açıldı. Kargo 2 günde elime ulaştı, ekstra bir şey sormama gerek kalmadı.",
  },
  {
    name: "Mert Yılmaz",
    text: "Etkinlik için 80 adet logo magnet bastırdık. Numuneyi onayladıktan sonra üretim kaymadı, renkler de katalogdaki gibi. Fatura ve kargo tek seferde halloldu.",
  },
  {
    name: "Ceren Tan",
    text: "Düğün için hatıra magnet aldık. Misafirler telefona dokundurunca mesaj bırakabildi, kimse takılmadı. Teslim tarihi net söylendi ve o gün elimizdeydi.",
  },
  {
    name: "Fatma Erden",
    text: "Ofis açılışına kurumsal hediye yaptırdık. WhatsApp’tan ölçü ve malzeme netleşti, revizyon da aynı gün döndü. Kutulama düzgündü, utandıracak bir parça çıkmadı.",
  },
  {
    name: "Berke Karakaş",
    text: "Hazır modellerden vazo aldım. Fotoğraftakiyle aynı duruyor, katman izi neredeyse yok. Kargo biraz geç çıktı ama paketleme sağlamdı, kırık yoktu.",
  },
];

function Stars() {
  return (
    <span className="octo-review-stars" aria-label="5 üzerinden 5">
      {Array.from({ length: 5 }, (_, index) => (
        <svg key={index} viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <path
            fill="#fbbc04"
            d="M10 1.6 12.4 7l5.8.5-4.4 3.8 1.3 5.6L10 14.8 4.9 16.9l1.3-5.6L1.8 7.5 7.6 7 10 1.6z"
          />
        </svg>
      ))}
    </span>
  );
}

function Card({ name, text }: { name: string; text: string }) {
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2);
  return (
    <article className="octo-review-card">
      <header className="octo-review-head">
        <span className="octo-review-avatar" aria-hidden="true">
          {initials}
        </span>
        <div>
          <p className="octo-review-name">{name}</p>
          <p className="octo-review-meta">Google · 5,0</p>
        </div>
        <Stars />
      </header>
      <p>{text}</p>
    </article>
  );
}

export function GoogleReviews() {
  const loop = [...REVIEWS, ...REVIEWS];
  return (
    <div className="octo-reviews" aria-label="Müşteri yorumları">
      <div className="octo-reviews-track">
        {loop.map((review, index) => (
          <Card key={`${review.name}-${index}`} name={review.name} text={review.text} />
        ))}
      </div>
    </div>
  );
}
