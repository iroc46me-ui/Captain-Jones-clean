import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Anchor, ArrowUpRight } from "lucide-react";

export const metadata: Metadata = {
  title: "Apparel & Merch | Davey Jones Junk-N-Treasure",
  description: "Discover original artwork and choose your treasure.",
};

const STORE = "https://davey-jones-junkntreasure.printify.me/";

const artwork = [
  {
    id: "forgotten-hangar",
    title: "The Forgotten Hangar",
    description: "A mysterious vessel rests within the ruins of a forgotten civilization.",
    image: "/merch/azrathis/forgotten-hangar.webp",
    width: 1200,
    height: 676,
    products: [
      { label: "Jigsaw Puzzle", id: "36507725" },
      { label: "T-Shirt", id: "35006970" },
    ],
  },
  {
    id: "age-of-awakening",
    title: "The Age of Awakening",
    description: "Discover Alúratheon as it flourished in its ancient golden age.",
    image: "/merch/azrathis/age-of-awakening.webp",
    width: 1200,
    height: 943,
    products: [
      { label: "Jigsaw Puzzle", id: "36507056" },
    ],
  },
  {
    id: "royal-gardens",
    title: "The Royal Gardens",
    description: "Ancient guardians watch over a magnificent garden lost beneath the sea.",
    image: "/merch/azrathis/royal-gardens.webp",
    width: 1000,
    height: 1200,
    products: [
      { label: "T-Shirt", id: "35007472" },
    ],
  },
];

export default function MerchPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-amber-300/20">
        <div className="mx-auto flex max-w-7xl items-center px-4 py-5 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 font-semibold text-amber-300 transition hover:text-amber-100"
          >
            <Anchor size={23} />
            Return to DJJT
          </Link>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-4 py-12 text-center sm:px-6 sm:py-20">
        <h1 className="text-4xl font-bold tracking-tight text-amber-200 sm:text-6xl">
          Apparel &amp; Merch
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-slate-300">
          Discover original designs, ready-made treasures and unique gifts.
        </p>

        <div className="mx-auto mt-8 grid max-w-3xl gap-4 sm:grid-cols-2">
          <a
            href={STORE}
            style={{ color: "#020617" }} className="rounded-xl border border-amber-300/50 bg-amber-300 px-5 py-5 font-bold text-slate-950 transition hover:bg-amber-200"
          >
            Shop Ready-Made Merchandise
          </a>

          <a
            href="#artwork"
            className="rounded-xl border border-amber-300/50 px-5 py-5 font-bold text-amber-200 transition hover:bg-amber-300/10"
          >
            Choose Your Artwork
          </a>
        </div>
      </section>

      <section
        id="artwork"
        className="mx-auto max-w-7xl scroll-mt-6 px-4 pb-16 sm:px-6"
      >
        <h2 className="text-3xl font-bold text-amber-200 sm:text-4xl">
          Alúratheon — The Lost City of Light
        </h2>
        <p className="mt-3 max-w-2xl text-slate-300">
          Select your favorite scene and explore the merchandise available for that design.
        </p>

        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {artwork.map((item) => (
            <article
              key={item.id}
              className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-amber-300/25 bg-slate-900"
            >
              <div className="aspect-[4/3] overflow-hidden bg-slate-950">
                <Image
                  src={item.image}
                  alt={item.title}
                  width={item.width}
                  height={item.height}
                  sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                  className="h-full w-full object-contain"
                />
              </div>

              <div className="flex flex-1 flex-col p-5">
                <h3 className="text-2xl font-bold text-amber-100">
                  {item.title}
                </h3>
                <p className="mt-3 flex-1 leading-relaxed text-slate-300">
                  {item.description}
                </p>

                <div className="mt-6 space-y-3">
                  {item.products.map((product) => (
                    <a
                      key={product.id}
                      href={`${STORE}product/${product.id}`}
                      aria-label={`${item.title} — ${product.label} on Printify`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-amber-300/30 px-4 py-3 font-semibold text-amber-200 transition hover:bg-amber-300/10"
                    >
                      {product.label}
                      <ArrowUpRight size={18} className="shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>

        <p className="mt-6 text-sm text-slate-400">
          Product options, pricing, previews and checkout are provided by our Printify storefront.
        </p>
      </section>
    </main>
  );
}