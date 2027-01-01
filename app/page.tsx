"use client";

import { Show, UserButton, useAuth } from "@clerk/nextjs";
import CaptainsLog from "./components/CaptainsJournal";
import React, { useEffect, useMemo, useRef, useState } from "react";
import MarketplacePreview from "./components/MarketplacePreview";
import { motion } from "framer-motion";
import HarborDivider from "./components/HarborDivider";
import FeaturedMarketplace from "./components/FeaturedMarketplace";
import DockmastersNotice from "./components/DockmastersNotice";
import HarborAlpha from "./components/HarborAlpha";
import HarborFeeSchedule from "./components/HarborFeeSchedule";
import HarborWatchButton from "./components/HarborWatchButton";
import HarborSecrets from "./components/HarborSecrets";
import ChartOurCourse from "./components/ChartOurCourse";
import {
  

  Anchor,
  BadgeCheck,
  Camera,
  Coins,
  Crown,
  Database,
  Gem,
  ImagePlus,
  LockKeyhole,
  Menu,
  MonitorSmartphone,
  Search,
  ShieldCheck,
  ShipWheel,
  Sparkles,
  Store,

  UploadCloud,
  Users,

  X,
} from "lucide-react";
import CaptainsJournal from "./components/CaptainsJournal";

const sampleItems = [

  {
    title: "Vintage Brass Ship Lantern",
    slug: "vintage-brass-ship-lantern",
    price: "$68",
    category: "Antiques",
    tag: "Captain's Pick",
    seller: "Old Harbor Finds",
    description: "A weathered brass-style ship lantern with old harbor character, perfect for collectors, nautical décor, cabins, RVs, or treasure-room display.",
  },
  {
    title: "Desert Nugget Digger",
    slug: "desert-nugget-digger",
    price: "$75",
    category: "Gold & Prospecting",
    tag: "Handmade Tool",
    seller: "Davey's Workshop",
    description: "A rugged handmade prospecting tool built for scraping bedrock cracks, caliche seams, and hard-packed desert washes where gold likes to hide.",
  },
  {
    title: "Old Coin & Relic Lot",
    slug: "old-coin-relic-lot",
    price: "$42",
    category: "Collectibles",
    tag: "Treasure Bin",
    seller: "Relic Rider",
    description: "A small mystery-style relic lot with old coins, metal finds, and forgotten drawer treasures for collectors who enjoy the hunt.",
  },
  {
    title: "RV Parts Mystery Box",
    slug: "rv-parts-mystery-box",
    price: "$35",
    category: "RV & Auto",
    tag: "Useful Junk",
    seller: "Road Dog Salvage",
    description: "A useful mixed box of RV and road-life parts, hardware, fittings, and odd spares for tinkerers, travelers, and repair-minded treasure hunters.",
  },
  {
    title: "Prospector's Brass Scale",
    slug: "prospectors-brass-scale",
    price: "$58",
    category: "Gold & Prospecting",
    tag: "Field Gear",
    seller: "Quartzsite Cache",
    description: "A compact brass-style field scale made for weighing small finds, gold flakes, relics, and other tiny treasures from the trail.",
  },
  {
    title: "Estate Drawer Oddities",
    slug: "estate-drawer-oddities",
    price: "$29",
    category: "Estate Finds",
    tag: "Oddities",
    seller: "Second Drawer Co.",
    description: "A curious estate drawer bundle filled with small forgotten objects, unusual keepsakes, and conversation pieces from another life.",
  },
];
const categories = [
  "Gold & Prospecting",
  "Antiques",
  "Tools",
  "RV & Auto",
  "Collectibles",
  "Handmade",
  "Estate Finds",
  "Oddities",
  "Local Pickup",
  "Captain's Picks",
];
const categoryImages = {
  
  "Gold & Prospecting": "gold",
  "Antiques": "wheel",
  "RV & Auto": "compass",
  "Collectibles": "chest",
  "Handmade": "hammer",
  "Estate Finds": "scroll",
  "Oddities": "kraken",
  "Local Pickup": "anchor",
  "Captain's Picks": "flag",
}
const listingImages: Record<string, string> = {
  "Vintage Brass Ship Lantern": "/marketplace-art/lantern-card.png",
  "Desert Nugget Digger": "/marketplace-art/pick-card.png",
  "Old Coin & Relic Lot": "/marketplace-art/coin-card.png",
  "Prospector's Brass Scale": "/marketplace-art/scale-card.png",
  "Estate Drawer Oddities": "/marketplace-art/drawer-card.png",
  "RV Parts Mystery Box": "/marketplace-art/toolbox-card.png",
};

const brandButtons = [
  "Browse Treasure",
  "Become a Seller",
  "Captain's Picks",
  "Live Treasure Drops",
  "Explore Categories",
  "Trusted Captain's Cut",
];

function LogoBust() {
  return (
    <div className="relative mx-auto flex h-48 w-48 items-center justify-center rounded-full border border-amber-300/30 bg-gradient-to-b from-slate-700 via-slate-950 to-cyan-950 shadow-2xl shadow-cyan-950/70">
      <div className="absolute inset-2 rounded-full border border-cyan-200/10" />
      <div className="absolute bottom-4 h-10 w-32 rounded-t-full bg-amber-800/90 shadow-lg" />
      <div className="absolute bottom-6 flex h-14 w-36 items-center justify-center rounded-xl border border-amber-200/40 bg-gradient-to-b from-amber-500 to-amber-950 shadow-xl"><Gem className="h-6 w-6 text-cyan-100" /></div>
      <div className="absolute bottom-20 h-20 w-24 rounded-t-3xl rounded-b-xl bg-stone-300 shadow-xl" />
      <div className="absolute bottom-[106px] h-16 w-28 rounded-full bg-stone-200" />
      <div className="absolute bottom-[132px] h-7 w-40 rounded-full bg-slate-950" />
      <div className="absolute bottom-[145px] h-7 w-28 rounded-t-full bg-red-800" />
      <div className="absolute bottom-[123px] left-[76px] h-2 w-2 rounded-full bg-slate-950" />
      <div className="absolute bottom-[123px] right-[76px] h-2 w-2 rounded-full bg-slate-950" />
      <div className="absolute bottom-[104px] h-9 w-16 rounded-b-full bg-white/90" />
      <Crown className="absolute top-4 h-9 w-9 text-amber-300" />
      <Anchor className="absolute left-5 top-16 h-8 w-8 -rotate-12 text-cyan-200/80" />
      <Coins className="absolute right-5 bottom-14 h-8 w-8 text-amber-300/90" />
    </div>
  );
}
function Header() {
  const [menuOpen, setMenuOpen] = useState(false);

  
const links = [
  { href: "#home", label: "Home" },
  { href: "#join", label: "Sell Your Treasure" },
  { href: "/treasure-deck", label: "Search All Treasures" },
  { href: "/captains-picks", label: "From Land & Sea" },
  { href: "/harbor-sellers", label: "Harbor Sellers" },
  { href: "/captains-log", label: "Captain's Log" },
  { href: "/fresh-arrivals", label: "Fresh Arrivals" },
  {
    href: "/merch",
    label: "Apparel & Merch",
  },
  { href: "/harbor-fees", label: "Fees & Taxes" },
  { href: "/about", label: "About" },
  { href: "#join", label: "Join" },
];


  const navLink =
    "block rounded-md px-3 py-2 text-sm font-bold text-white transition hover:bg-amber-300/20 hover:text-amber-200";

  return (
    <header className="sticky top-0 z-[9999] w-full border-b border-white/10 bg-slate-950/90 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <a href="#home" className="shrink-0 text-3xl text-cyan-400" aria-label="Davey Jones Home">
          <Anchor size={30} />
        </a>

        <nav className="hidden min-w-0 flex-wrap items-center justify-end gap-1 xl:flex">
          {links.map((link) => (
            <a key={link.href + link.label} href={link.href} className={navLink}
              onClick={(event) => {
                if (link.label !== "Sell Your Treasure") return;
                const target = document.getElementById("join");
                if (!target) return;
                event.preventDefault();
                target.scrollIntoView({ behavior: "instant", block: "start" });
                window.history.pushState(null, "", "#join");
              }}>
              {link.label}
            </a>
          ))}
          <Show when="signed-out">
            {process.env.NEXT_PUBLIC_ENABLE_SELLER_ENROLLMENT === "true" && (<a href="/sign-up" className={navLink}>Sign Up</a>)}
            <a href="/sign-in" className={navLink}>Sign In</a>
          </Show>
          <Show when="signed-in">
            <UserButton />
          </Show>
        </nav>

        <button
          type="button"
          className="inline-flex items-center justify-center rounded-lg border border-amber-300/40 p-2 text-amber-300 xl:hidden"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={menuOpen}
          aria-controls="mobile-home-navigation"
        >
          {menuOpen ? <X size={25} /> : <Menu size={25} />}
        </button>
      </div>

      {menuOpen && (
        <nav
          id="mobile-home-navigation"
          className="max-h-[75dvh] overflow-y-auto border-t border-white/10 bg-slate-950/95 px-4 py-3 xl:hidden"
          aria-label="Mobile navigation"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-1 sm:grid-cols-2">
            {links.map((link) => (
              <a
                key={link.href + link.label}
                href={link.href}
                className={navLink}
                onClick={(event) => {
                  setMenuOpen(false);
                  if (link.label !== "Sell Your Treasure") return;
                  const target = document.getElementById("join");
                  if (!target) return;
                  event.preventDefault();
                  requestAnimationFrame(() => {
                    target.scrollIntoView({ behavior: "instant", block: "start" });
                    window.history.pushState(null, "", "#join");
                  });
                }}
              >
                {link.label}
              </a>
            ))}
            <Show when="signed-out">
              {process.env.NEXT_PUBLIC_ENABLE_SELLER_ENROLLMENT === "true" && (<a href="/sign-up" className={navLink} onClick={() => setMenuOpen(false)}>Sign Up</a>)}
              <a href="/sign-in" className={navLink} onClick={() => setMenuOpen(false)}>Sign In</a>
            </Show>
            <Show when="signed-in">
              <div className="px-3 py-2"><UserButton /></div>
            </Show>
          </div>
        </nav>
      )}
    </header>
  );
}
function Hero() {
  return (
    <>  
      <section
        id="home"
        className="relative flex min-h-screen w-full items-center overflow-hidden bg-cover bg-center text-white"
        style={{
          backgroundImage: "url('/harbor-hero.png')",
        }}
      >
        {/* Darkens the center slightly so the real text stays readable */}
       <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/10 via-slate-950/20 to-slate-950/45" />

        <motion.div
          className="relative z-10 mx-auto flex w-full max-w-5xl flex-col items-center px-5 py-16 text-center sm:px-8 md:py-20"
          initial={{ opacity: 0, y: 22 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
        >
          <p className="text-[10px] font-bold uppercase tracking-[0.28em] text-cyan-200 sm:text-xs md:text-sm">
  Harbor Marketplace
</p>

<h1 className="mt-3 font-serif text-4xl font-bold uppercase leading-[0.9] tracking-tight text-stone-100 [text-shadow:0_2px_2px_rgba(0,0,0,0.95)] sm:text-5xl md:text-6xl lg:text-7xl">
  Davey Jones
</h1>

<h2 className="mt-2 font-serif text-xl font-bold uppercase tracking-[0.12em] text-amber-300 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)] sm:text-2xl md:text-3xl lg:text-4xl">
  Junk-N-Treasure
</h2>

<div className="my-4 h-px w-44 bg-gradient-to-r from-transparent via-amber-300/80 to-transparent sm:w-60" />

<h3 className="max-w-3xl font-serif text-2xl font-bold leading-tight text-stone-100 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)] sm:text-3xl md:text-4xl">
  Where junk goes overboard
  <br />
  and <span className="text-amber-300">Treasure</span> rises.
</h3>

<p className="mt-3 max-w-2xl text-sm font-medium leading-6 text-stone-200 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)] sm:text-base md:text-lg">
  An adventurous marketplace for useful junk, rare finds, and honest Treasure.
</p>

          <div className="mt-8 flex w-full max-w-2xl flex-col gap-4 sm:flex-row">
  <a
    href="#join"
    className="w-full rounded-xl border border-amber-300/70 bg-slate-950/75 px-5 py-4 text-center font-bold text-amber-200 transition hover:-translate-y-1 hover:border-amber-200 hover:shadow-[0_0_24px_rgba(252,211,77,0.35)]"
  >
    &#9875; Become a Seller
  </a>

  <a
    href="/seller-chest"
    className="w-full rounded-xl border border-amber-300/70 bg-slate-950/75 px-5 py-4 text-center font-bold text-amber-200 transition hover:-translate-y-1 hover:border-amber-200 hover:shadow-[0_0_24px_rgba(252,211,77,0.35)]"
  >
    &#128230; Open Seller Chest
  </a>

  <a
    href="/treasure-deck"
    className="w-full rounded-xl border border-cyan-200/50 bg-slate-950/75 px-5 py-4 text-center font-bold text-cyan-100 transition hover:-translate-y-1 hover:border-amber-300 hover:shadow-[0_0_24px_rgba(252,211,77,0.35)]"
  >
    &#128142; Explore the Treasure Deck
  </a>
</div>
        </motion.div>
      </section>

      <ChartOurCourse />
      <HarborDivider />
      <CaptainsJournal />
      <FeaturedMarketplace items={sampleItems.slice(0, 5)} />
      <DockmastersNotice />
      <HarborAlpha />
    </>
  );
}



function Marketplace() {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All Treasure");
  const visibleItems = useMemo(() => {
    return sampleItems.filter((item) => {
      const matchesSearch = `${item.title} ${item.category} ${item.seller}`
        .toLowerCase()
        .includes(query.toLowerCase());

      const matchesCategory =
        selectedCategory === "All Treasure" ||
        (selectedCategory === "Captain's Picks"
          ? item.tag?.toLowerCase().includes("captain")
          : item.category === selectedCategory);

      return matchesSearch && matchesCategory;
    });
  },

    [query, selectedCategory]);
  return (
    <section
  id="marketplace"
  className="relative overflow-hidden bg-cover bg-center px-4 py-6 text-white sm:px-6 lg:px-8"
  style={{
    backgroundImage: "url('/public-marketplace-background-clean.png')"  
  }}
>
      <div className="mx-auto max-w-7xl"></div><div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
        <div><p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">Marketplace Preview</p>
          <h2 className="mt-0 text-xl font-bold tracking-tight text-amber-200"> Treasure by category</h2>
          <p className="mt-4 max-w-2xl text-slate-300"></p></div>
        <div className="relative mt-6 w-full md:max-w-sm">
          <Search className="pointer-events-none absolute left-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-amber-200" />
          <input value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the Treasure deck..." className="w-full rounded-2xl border border-amber-300/40 bg-slate-950/80 py-4 pl-12 pr-4 text-white placeholder:text-slate-400 outline-none focus:border-amber-200" /></div>
      </div>
      <div className="mt-2 flex flex-wrap gap-3">
        {["All Treasure", ...categories].map((category) => {
          const isActive = selectedCategory === category;

          return (
            <button
              key={category}
              type="button"
              onClick={() => setSelectedCategory(category)}
              className={`rounded-full border px-4 py-2 text-sm font-bold transition-all duration-300 ${isActive
                  ? "border-amber-300 bg-amber-300 text-slate-950 shadow-lg shadow-amber-300/40 scale-105"
                  : "border-cyan-300/30 bg-cyan-400/10 text-white hover:-translate-y-1 hover:border-amber-300/70 hover:bg-cyan-300/20 hover:shadow-lg hover:shadow-cyan-300/20"
                }`}
            >
              {category}
            </button>
          );
        })}
      </div>
      <div
        key={`${selectedCategory}-${query}`}
        className="mt-6 grid gap-4 animate-[fadeInUp_400ms_ease-out] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        {visibleItems.map((item) => (
          <a
            key={item.title}
            href={`#item-${item.slug}`}
            className="group relative block overflow-hidden rounded-[2rem] border border-white/15 bg-slate-950/70 p-5 shadow-xl backdrop-blur-sm transition-all duration-300 hover:-translate-y-3 
            hover:scale-[1.02] hover:border-amber-200/60 hover:bg-slate-950/85 hover:shadow-2xl hover:shadow-cyan-400/30"
          >
            <HarborWatchButton
              item={{
                title: item.title,
                slug: item.slug,
                price: item.price,
                category: item.category,
                seller: item.seller,
              }}
            />


           <div className="flex h-24 items-center justify-center overflow-hidden rounded-2xl bg-slate-800/90">
  
  {item.title === "Vintage Brass Ship Lantern" ? (
  <img
  src="/marketplace-art/lantern-card.png"
  alt={item.title}
  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
/>
  ) : item.title === "Old Coin & Relic Lot" ? (
  <img
    src="/marketplace-art/coin-card.png"
    alt={item.title}
    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
  />
  ) : item.title === "Prospector's Brass Scale" ? (
  <img
    src="/marketplace-art/scale-card.png"
    alt={item.title}
    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
  />
  
  ) : item.title === "Estate Drawer Oddities" ? (
  <img
    src="/marketplace-art/drawer-card.png"
    alt={item.title}
    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
  />

) : item.title === "Desert Nugget Digger" ? (
  <img
    src="/marketplace-pick.png"
    alt={item.title}
    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
  />
) : item.title === "RV Parts Mystery Box" ? (
  <img
    src="/marketplace-art/toolbox-card.png"
    alt={item.title}
    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
  />
) : (
  <span className="text-5xl">??</span>
)}
</div>
            <p className="mt-5 text-xs font-bold uppercase tracking-[0.22em] text-cyan-200">{item.tag}</p>
            <h3 className="mt-2 text-xl font-bold">{item.title}</h3><div className="mt-4 flex items-center justify-between">
              <span className="text-2xl font-bold text-amber-200">{item.price}</span>
              <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-bold text-slate-300">{item.category}</span></div>
            <p className="mt-3 text-sm font-semibold text-slate-400">Seller: {item.seller}</p>
          </a>
        ))}
      </div>
    </section>
  );
}

function ListingDetails() {
  return (
    <section
  className="bg-slate-950 bg-cover bg-center bg-fixed bg-no-repeat px-4 py-8 text-white sm:px-6 lg:px-8"
  style={{
    backgroundImage: "url('/treasure-details-background.png')",
  }}
>
      <div className="mx-auto max-w-7xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          Treasure Details 
        </p>

        <div className="mt-8 grid gap-6">
          {sampleItems.map((item) => (
            <div
              key={item.title}
              id={`item-${item.slug}`}
              className="scroll-mt-28 rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl"
            >


              <div className="group relative mx-auto mb-8 h-48 w-[54%] overflow-hidden rounded-[2rem] border border-white/15 bg-black/20 shadow-2xl sm:h-64">
  {listingImages[item.title] ? (
    <img
      src={listingImages[item.title]}
      alt={item.title}
      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
    />
  ) : (
    <div className="flex h-full w-full items-center justify-center bg-black/30">
      <span className="text-7xl">?</span>
    </div>
  )}

  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/10" />
</div>

              <p className="text-xs font-bold uppercase tracking-[0.3em] text-cyan-200">
                {item.tag}
              </p>

              <h3 className="mt-3 text-3xl font-bold text-amber-200">
                {item.title}
              </h3>

              <p className="mt-3 text-2xl font-bold">{item.price}</p>

              <p className="mt-3 text-lg text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95)]">
                Seller:{" "}
                <a href={`#seller-${item.seller.replaceAll(" ", "-").toLowerCase()}`} className="font-bold text-amber-200 hover:text-amber-100" >
                  {item.seller}
                </a>
              </p>

              <p className="mt-5 max-w-3xl leading-7 text-slate-300">
                This is an early Harbor Alpha listing preview. Full photos,
                condition notes, shipping options, seller profile, and contact
                tools will be added as the marketplace grows.
              </p>

              <p className="mt-6 text-slate-300">
                {item.description}
              </p>

              <div className="mt-8 rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
                <h3 className="text-lg font-bold text-amber-200">
                  Harbor Notes
                </h3>

                <ul className="mt-4 space-y-2 text-slate-300">
                  <li>• Handmade Tool</li>
                  <li>• Arizona Built</li>
                  <li>• Small Batch Production</li>
                  <li>• Ships from Seller Location</li>
                </ul>
              </div>

              <a
  href="#join"
  className="mt-6 inline-block rounded-full bg-amber-300 px-6 py-3 font-bold text-slate-950 hover:bg-amber-200"
>
  Ask About This Treasure
</a>

<a
  href={`/checkout?item=${item.slug}`}
  className="ml-3 mt-6 inline-block rounded-full bg-cyan-300 px-6 py-3 font-bold text-slate-950 hover:bg-cyan-200"
>
  Claim This Treasure
</a>

<a
  href="#marketplace"
  className="ml-3 mt-6 inline-block rounded-full border border-white/20 px-6 py-3 font-bold text-white hover:bg-white/10"
>
  Back to Treasure Deck
</a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function SellerProfiles() {
  const sellers = Array.from(new Set(sampleItems.map((item) => item.seller)));

  return (
    <section
  id="sellers"
  className="relative bg-slate-950 bg-cover bg-center bg-no-repeat px-4 py-20 text-white sm:px-6 lg:px-8"
  style={{
    backgroundImage: "url('/harbor-sellers-background.png')",
  }}
>
      <div className="mx-auto max-w-7xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          Harbor Sellers
        </p>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {sellers.map((seller) => (
            <div
              key={seller}
              id={`seller-${seller.replaceAll(" ", "-").toLowerCase()}`}
              className="scroll-mt-28 rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl"
            >

              <div className="mb-3 flex h-24 w-24 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-5xl">
                {seller === "Davey's Workshop" && "??"}
                {seller === "Road Dog Salvage" && "??"}
                {seller === "Relic Rider" && "??"}
                {seller === "Old Harbor Finds" && "??"}
                {seller === "Quartzsite Cache" && "??"}
                {seller === "Second Drawer Co." && "???"}
                {!["Davey's Workshop", "Road Dog Salvage", "Relic Rider", "Old Harbor Finds", "Quartzsite Cache", "Second Drawer Co."].includes(seller) && "?"}
              </div>

              <h3 className="text-3xl font-bold text-amber-200">{seller}</h3>
              <a
                href={`#harbor-${seller.replaceAll(" ", "-").toLowerCase()}`}
                className="mt-3 inline-block rounded-full border border-amber-300/30 px-4 py-2 text-sm font-bold text-amber-200 hover:bg-amber-300/10"
              >
                Visit Seller Harbor
              </a>
              <div className="mt-4 space-y-2 text-slate-300">
                <p>&#128205; Arizona</p>
                <p>&#9874; Gold Prospecting Tools & Field Equipment</p>
                <p>&#10003; Trusted Harbor Seller</p>
                <p>&#128230; Ships Throughout the United States</p>
                <p>&#9875; Harbor Member Since 2026</p>
              </div>
              <p>Transaction-based Harbor Reputation</p>
              <p>&#9889; Replies Within 24 Hours</p>
              <p>&#127919; Specialty: Curated Treasure Finds</p>

              <p className="mt-2 text-slate-300">
                Listings: {sampleItems.filter((item) => item.seller === seller).length}
              </p>

              <div className="mt-6">
                <h4 className="font-bold text-amber-200">
                  Seller Inventory
                </h4>

                <div className="mt-3 space-y-2">
                  {sampleItems
                    .filter((item) => item.seller === seller)
                    .map((item) => (
                      <a
                        key={item.title}
                        href={`#item-${item.slug}`}
                        className="block rounded-xl border border-white/10 bg-white/[0.04] p-3 font-bold text-white hover:bg-white/[0.08]"
                      >
                        {item.title} — {item.price}
                      </a>
                    ))}
                </div>
              </div>

              <a
                href="#marketplace"
                className="mt-6 inline-block rounded-full border border-white/20 px-6 py-3 font-bold text-white hover:bg-white/10"
              >
                View Treasure Deck
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function SellerHarbors() {
  const sellers = Array.from(new Set(sampleItems.map((item) => item.seller)));

  return (
    <section id="seller-harbors" className="bg-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-cyan-200">
          Seller Harbors
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight text-amber-200 sm:text-5xl">
          Storefronts inside the Harbor
        </h2>

        <div className="mt-10 grid gap-8">
          {sellers.map((seller) => (
            <div
              key={seller}
              id={`harbor-${seller.replaceAll(" ", "-").toLowerCase()}`}
              className="scroll-mt-28 rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl"
            >
              <h3 className="text-3xl font-bold text-amber-200">{seller}</h3>

              <p className="mt-4 max-w-3xl text-slate-300">
                This seller harbor is a storefront preview for {seller}. Full seller stories,
                photos, ratings, policies, and verified inventory will be added as the marketplace grows.
              </p>

              <div className="mt-6 rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
                <h4 className="font-bold text-amber-200">Current Harbor Inventory</h4>

                <div className="mt-4 space-y-3">
                  {sampleItems
                    .filter((item) => item.seller === seller)
                    .map((item) => (
                      <a
                        key={item.title}
                        href={`#item-${item.slug}`}
                        className="block rounded-xl border border-white/10 bg-white/[0.04] p-4 font-bold text-white hover:bg-white/[0.08]"
                      >
                        {item.title} — {item.price}
                      </a>
                    ))}
                </div>
              </div>

              <a
                href="#sellers"
                className="mt-6 inline-block rounded-full border border-white/20 px-6 py-3 font-bold text-white hover:bg-white/10"
              >
                Back to Seller Profiles
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function MessageBottles() {
  return (
    <section id="message-bottle" className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-cyan-950 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-cyan-200">
          Message Bottles
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight text-amber-200 sm:text-5xl">
          Send a Bottle across the Harbor.
        </h2>

        <p className="mt-5 text-lg leading-8 text-slate-300">
          Ask a seller about a treasure without leaving the Harbor. Buyer and seller information stays private until purchase.
        </p>

        <div className="mt-8 grid gap-4">
          <input
            placeholder="To: Seller name"
            className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-4 text-white placeholder:text-slate-500 outline-none focus:border-amber-200"
          />

          <input
            placeholder="Regarding: Treasure listing"
            className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-4 text-white placeholder:text-slate-500 outline-none focus:border-amber-200"
          />

          <textarea
            placeholder="Write your message bottle..."
            className="min-h-40 rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-4 text-white placeholder:text-slate-500 outline-none focus:border-amber-200"
          />
        </div>

        <div className="mt-8 rounded-[2rem] border border-amber-300/20 bg-amber-300/10 p-6 text-slate-200">
          <h3 className="font-bold text-amber-200">Harbor Communication Rules</h3>
          <ul className="mt-4 space-y-2">
            <li>&#8226; All buyer-seller communication stays inside Harbor before purchase.</li>
            <li>&#8226; No phone numbers, emails, outside payment links, or social handles before purchase.</li>
            <li>&#8226; Buyer and seller information remains private until the transaction is completed.</li>
            <li>&#8226; Harbor provides the message channel, but does not guarantee items, payments, delivery, or outcomes.</li>
          </ul>
        </div>

        <button className="mt-6 rounded-full bg-amber-300 px-8 py-4 font-bold text-slate-950 hover:bg-amber-200">
          Send Bottle
        </button>
      </div>
    </section>
  );
}

function HarborRules() {
  return (
    <section id="harbor-rules" className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          Harbor Code
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          The rules that keep the Harbor safe.
        </h2>

        <div className="mt-8 space-y-5 text-slate-300">
          <p>&#8226; All buyer and seller communication must remain inside Harbor until purchase is completed.</p>
          <p>&#8226; No phone numbers, emails, payment links, social handles, or outside contact information before purchase.</p>
          <p>&#8226; Buyer and seller information remains private until a transaction is completed.</p>
          <p>&#8226; Davey Jones Junk-N-Treasure provides marketplace, listing, and communication tools only.</p>
          <p>&#8226; Sellers are responsible for item condition, accuracy, shipping, pickup, fulfillment, and seller policies.</p>
          <p>&#8226; Buyers are responsible for reading listings, asking questions, and understanding what they purchase.</p>
          <p>&#8226; Harbor does not guarantee item authenticity, condition, delivery, refunds, payment outcomes, or seller claims.</p>
          <p>&#8226; Harbor may remove listings, sellers, buyers, or messages that violate the Harbor Code.</p>
        </div>

        <div className="mt-8 rounded-[2rem] border border-amber-300/20 bg-amber-300/10 p-6">
          <h3 className="font-bold text-amber-200">
            Captain’s Note
          </h3>
          <p className="mt-3 text-slate-200">
            This is an early Harbor Alpha rules draft. Formal legal terms, privacy policy,
            payment rules, refund language, and prohibited item policies will be developed before public launch.
          </p>
        </div>
      </div>
    </section>
  );
}

function SafeHarbor() {
  return (
    <section
      id="safe-harbor"
      className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">

        <p className="text-sm font-bold uppercase tracking-[0.3em] text-cyan-200">
          Safe Harbor
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight text-amber-200 sm:text-5xl">
          The Harbor rejects certain cargo.
        </h2>

        <div className="mt-8 space-y-5 text-slate-300">

          <p>&#8226; Stolen property and fraudulent listings.</p>

          <p>&#8226; Counterfeit goods and copyright violations.</p>

          <p>&#8226; Illegal items and prohibited materials.</p>

          <p>&#8226; Dangerous chemicals and hazardous substances.</p>

          <p>&#8226; Adult material and exploitative content.</p>

          <p>&#8226; Scam listings, deceptive practices, and misrepresentation.</p>

          <p>&#8226; Harassment, threats, and abusive behavior.</p>

          <p>&#8226; Attempts to bypass Harbor communication and payment systems.</p>

        </div>

        <div className="mt-8 rounded-[2rem] border border-amber-300/20 bg-amber-300/10 p-6">
          <h3 className="font-bold text-amber-200">
            Harbor Master's Authority-
          </h3>

          <p className="mt-3 text-slate-200">
            Davey Jones-Junk-N-Treasure reserves the right to remove
            listings, messages, buyers, sellers, or entire harbors that
            threaten the safety and integrity of the Harbor.
          </p>
        </div>

      </div>
    </section>
  );
}


function CaptainsPromise() {
  return (
    <section
      id="captains-promise"
      className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-cyan-950 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          Captain’s Promise
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          We protect the crew before the trade.
        </h2>

        <div className="mt-8 space-y-5 text-slate-300">
          <p>&#8226; Buyer and seller contact information stays private before purchase.</p>
          <p>&#8226; Harbor messages remain inside the site to protect both sides.</p>
          <p>&#8226; Payment details are handled through secure payment providers, not stored openly by Harbor.</p>
          <p>&#8226; Seller payout information should be handled by approved payment systems, not manually collected by Harbor.</p>
          <p>&#8226; Harbor may review messages or listings when safety, fraud, or rule violations are suspected.</p>
          <p>&#8226; Personal information should only be released when needed to complete a paid transaction.</p>
        </div>

        <div className="mt-8 rounded-[2rem] border border-cyan-300/20 bg-cyan-300/10 p-6">
          <h3 className="font-bold text-cyan-200">
            Privacy Note
          </h3>

          <p className="mt-3 text-slate-200">
            This is an early privacy promise for Harbor Alpha. A formal privacy policy
            will be written before public launch.
          </p>
        </div>
      </div>
    </section>
  );
}


function HarborFees() {
  return (
    <section
      id="harbor-fees"
      className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">

        <p className="text-sm font-bold uppercase tracking-[0.3em] text-cyan-200">
          Harbor Fees
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight text-amber-200 sm:text-5xl">
          No surprises. No hidden reefs.
        </h2>

        <div className="mt-8">
          <HarborFeeSchedule />
        </div>

      </div>
    </section>
  );
}

function ShippingReturns() {
  return (
    <section
      id="shipping-returns"
      className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-cyan-950 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          Shipping & Returns
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          Every seller ships their own cargo.
        </h2>

        <div className="mt-8 space-y-5 text-slate-300">
          <p>&#8226; Harbor does not own, store, inspect, pack, or ship seller items.</p>
          <p>&#8226; Sellers are responsible for accurate descriptions, item condition, packaging, shipping, pickup, and fulfillment.</p>
          <p>&#8226; Buyers should review listings carefully and ask questions through Message Bottles before purchase.</p>
          <p>&#8226; Shipping costs, pickup options, timelines, and return policies are set by the individual seller unless Harbor later creates site-wide rules.</p>
          <p>&#8226; Harbor does not issue refunds directly unless a future payment policy specifically allows it.</p>
          <p>&#8226; Disputes may be reviewed by Harbor when fraud, misrepresentation, or Harbor Code violations are suspected.</p>
        </div>

        <div className="mt-8 rounded-[2rem] border border-amber-300/20 bg-amber-300/10 p-6">
          <h3 className="font-bold text-amber-200">
            Captain’s Reminder
          </h3>

          <p className="mt-3 text-slate-200">
            Ask before you buy. Every treasure has a story, and every voyage should begin with clear expectations.
          </p>
        </div>
      </div>
    </section>
  );
}

function HarborReputation() {
  return (
    <section
      id="harbor-reputation"
      className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">

        <p className="text-sm font-bold uppercase tracking-[0.3em] text-cyan-200">
          Harbor Reputation
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight text-amber-200 sm:text-5xl">
          Trust is treasure.
        </h2>

        <div className="mt-8 space-y-5 text-slate-300">

          <p>
            &#8226; Harbor Reputation is earned through honesty, communication, and successful voyages.
          </p>

          <p>
            &#8226; Buyers and sellers can leave positive or negative feedback on eligible transactions.
          </p>

          <p>
            &#8226; Response times, completed sales, and repeat customers help build a seller's standing.
          </p>

          <p>
            &#8226; Harbor recognizes Trusted Harbor Sellers, Captain's Picks, and Featured Captains.
          </p>

          <p>
            &#8226; Reputation takes time to earn and can be lost through dishonesty or Harbor Code violations.
          </p>

        </div>

        <div className="mt-8 rounded-[2rem] border border-amber-300/20 bg-amber-300/10 p-6">

          <h3 className="font-bold text-amber-200">
            Harbor Master's Wisdom
          </h3>

          <p className="mt-3 text-slate-200">
            A good reputation is worth more than gold.
            The Harbor remembers honest sailors.
          </p>

        </div>

      </div>
    </section>
  );
}


function TreasureChest() {
  return (
    <section
      id="treasure-chest"
      className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-cyan-950 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">

        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          Treasure Chest
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          Keep track of treasures worth revisiting.
        </h2>

        <div className="mt-8 space-y-5 text-slate-300">

          <p>&#8226; Save favorite treasures for future voyages.</p>

          <p>&#8226; Follow trusted captains and their harbors.</p>

          <p>&#8226; Watch treasures before committing to purchase.</p>

          <p>&#8226; Return to recently viewed items.</p>

          <p>&#8226; Build a personal collection of interesting finds.</p>

        </div>

        <div className="mt-8 rounded-[2rem] border border-amber-300/20 bg-amber-300/10 p-6">

          <h3 className="font-bold text-amber-200">
            Captain's Reminder
          </h3>

          <p className="mt-3 text-slate-200">
            Not every treasure must be claimed immediately.
            Some are worth keeping close until the time is right.
          </p>

        </div>

      </div>
    </section>
  );
}
function HarborRanks() {
  return (
    <section
      id="harbor-ranks"
      className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-6xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">

        <p className="text-sm font-bold uppercase tracking-[0.3em] text-cyan-200">
          Harbor Ranks
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight text-amber-200 sm:text-5xl">
          Every sailor begins somewhere.
        </h2>

        <div className="mt-10 grid gap-6 md:grid-cols-2">

          <div className="rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
            ? <span className="font-bold text-amber-200">Swabby</span>
            <p className="mt-3 text-slate-300">
              New arrival. Learning the ropes.
            </p>
          </div>

          <div className="rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
            ?? <span className="font-bold text-amber-200">Deckhand</span>
            <p className="mt-3 text-slate-300">
              First successful voyages.
            </p>
          </div>

          <div className="rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
            ?? <span className="font-bold text-amber-200">Able Seaman</span>
            <p className="mt-3 text-slate-300">
              Reliable and steady.
            </p>
          </div>

          <div className="rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
            ?? <span className="font-bold text-amber-200">Boatswain</span>
            <p className="mt-3 text-slate-300">
              Trusted crew member.
            </p>
          </div>

          <div className="rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
            ?? <span className="font-bold text-amber-200">Quartermaster</span>
            <p className="mt-3 text-slate-300">
              Keeper of cargo and trade.
            </p>
          </div>

          <div className="rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
            ?? <span className="font-bold text-amber-200">First Mate</span>
            <p className="mt-3 text-slate-300">
              Veteran sailor and trusted hand.
            </p>
          </div>

          <div className="rounded-[2rem] border border-amber-300/30 bg-amber-300/10 p-6">
            ????? <span className="font-bold text-amber-200">Captain</span>
            <p className="mt-3 text-slate-200">
              Master merchant and proven leader.
            </p>
          </div>

          <div className="rounded-[2rem] border border-cyan-300/30 bg-cyan-300/10 p-6">
            ??? <span className="font-bold text-cyan-200">Commodore</span>
            <p className="mt-3 text-slate-200">
              Distinguished among the fleet.
            </p>
          </div>

          <div className="rounded-[2rem] border border-purple-300/30 bg-purple-300/10 p-6">
            ?? <span className="font-bold text-purple-200">Admiral</span>
            <p className="mt-3 text-slate-200">
              Hall of Legends status.
            </p>
          </div>

        </div>

        <div className="mt-10 rounded-[2rem] border border-amber-300/20 bg-amber-300/10 p-6">
          <h3 className="font-bold text-amber-200">
            Harbor Master's Wisdom
          </h3>

          <p className="mt-3 text-slate-200">
            Gold may buy treasure, but only honesty, service, and successful voyages earn a sailor his rank.
          </p>
        </div>

      </div>
    </section>
  );
}
function FeaturedCaptains() {
  return (
    <section id="featured-captains" className="scroll-mt-24 bg-gradient-to-b from-slate-950 via-cyan-950 to-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          Featured Captains
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          Captains worth following.
        </h2>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          <div className="rounded-[2rem] border border-amber-300/20 bg-amber-300/10 p-6">
            <p className="text-5xl">??</p>
            <h3 className="mt-4 text-2xl font-bold text-amber-200">Davey&apos;s Workshop</h3>
            <p className="mt-3 text-slate-300">Captain of handmade prospecting tools and field gear.</p>
            <p className="mt-4 font-bold text-cyan-200">Rank: First Mate</p>
          </div>

          <div className="rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
            <p className="text-5xl">??</p>
            <h3 className="mt-4 text-2xl font-bold text-amber-200">Old Harbor Finds</h3>
            <p className="mt-3 text-slate-300">Keeper of brass, lanterns, relics, and maritime curiosities.</p>
            <p className="mt-4 font-bold text-cyan-200">Rank: Deckhand</p>
          </div>

          <div className="rounded-[2rem] border border-white/10 bg-white/[0.04] p-6">
            <p className="text-5xl">??</p>
            <h3 className="mt-4 text-2xl font-bold text-amber-200">Road Dog Salvage</h3>
            <p className="mt-3 text-slate-300">Useful junk, RV parts, and road-life treasure from the long haul.</p>
            <p className="mt-4 font-bold text-cyan-200">Rank: Able Seaman</p>
          </div>
        </div>

        <div className="mt-10 rounded-[2rem] border border-cyan-300/20 bg-cyan-300/10 p-6">
          <h3 className="font-bold text-cyan-200">How Captains Are Featured</h3>
          <p className="mt-3 text-slate-200">
            Featured Captains may be chosen by reputation, completed voyages, helpful communication, unusual treasures, and service to the Harbor.
          </p>
        </div>
      </div>
    </section>
  );
}

function Section({ id, eyebrow, title, children }: { id?: string; eyebrow: string; title: string; children: React.ReactNode }) {
  return <section id={id} className="bg-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8"><div className="mx-auto max-w-7xl">
    <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">{eyebrow}</p>
    <h2 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">{title}</h2>{children}</div></section>;
}

function Cards({ items }: { items: [string, string, React.ReactNode?][] }) {
  return <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">{items.map(([title, text, icon]) =>
    <div key={title} className="rounded-[2rem] border border-white/10 bg-white/[0.06] p-4 shadow-xl">{icon}
      <h3 className="mt-2 text-lg font-bold text-amber-200">{title}</h3><p className="mt-2 leading-5 text-slate-300">{text}</p></div>)}</div>;
}

function IdentityAndBuild() {
  const tech = [["Frontend", "React/Next.js for the public site, marketplace pages, seller dashboard, admin panel, and mobile layout.", <MonitorSmartphone className="h-9 w-9 text-amber-200" key="a" />], ["Database", "PostgreSQL through Supabase or Neon for users, sellers, listings, images, orders, messages, and moderation.", <Database className="h-9 w-9 text-amber-200" key="b" />], ["Login System", "Supabase Auth, Clerk, or Auth.js for buyers, sellers, admins, dashboards, and permissions.", <LockKeyhole className="h-9 w-9 text-amber-200" key="c" />], ["Image Uploads", "Cloudinary, Supabase Storage, or S3-compatible storage for product photos and homepage artwork.", <UploadCloud className="h-9 w-9 text-amber-200" key="d" />], ["Payments", "Stripe Connect first for marketplace payment splitting and seller payouts; PayPal Commerce later.", <Gem className="h-9 w-9 text-amber-200" key="e" />], ["Admin Control", "Moderation queue, listing approval, seller flags, disputes, refunds, and prohibited item controls.", <ShieldCheck className="h-9 w-9 text-amber-200" key="f" />]] as [string, string, React.ReactNode][];
  return <><Section id="identity" eyebrow="Official Identity System" title="The permanent face of the harbor."><p className="mt-6 max-w-4xl text-lg leading-8 text-slate-300">A cinematic maritime marketplace identity built around discovery, mystery, forgotten valuables, and trustworthy seller culture.</p><div className="mt-8 flex flex-wrap gap-4">{brandButtons.map((button) => <button key={button} className="rounded-full border border-amber-200/20 bg-gradient-to-br from-slate-950 to-cyan-950 px-6 py-4 font-bold text-amber-100 shadow-xl transition hover:scale-[1.03] hover:border-amber-200/40">{button}</button>)}</div></Section><Section id="build" eyebrow="Marketplace V2 Build Plan" title="The real engine underneath the Treasure deck."><Cards items={tech} /></Section></>;
}

function SellerInviteForm() {
  const enrollmentOpen = process.env.NEXT_PUBLIC_ENABLE_SELLER_ENROLLMENT === "true";
  const { isLoaded, isSignedIn, userId } = useAuth();
  const [application, setApplication] = useState<{ sellerId?: string | null; status?: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitLock = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setApplication(null);
    setError("");
    setLoading(true);
    if (isLoaded && isSignedIn) {
      fetch("/api/seller-applications", { cache: "no-store" })
        .then(async response => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Could not load application.");
          if (!cancelled) setApplication(data.application);
        })
        .catch(() => { if (!cancelled) setError("Could not load your application. Refresh to try again."); })
        .finally(() => { if (!cancelled) setLoading(false); });
    } else if (isLoaded) setLoading(false);
    return () => { cancelled = true; };
  }, [isLoaded, isSignedIn, userId]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    submitLock.current = true;
    setSaving(true);
    setError("");
    try {
      const body = Object.fromEntries(new FormData(event.currentTarget));
      const response = await fetch("/api/seller-applications", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not submit application.");
      setApplication({ status: "PENDING" });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not submit application.");
    } finally {
      submitLock.current = false;
      setSaving(false);
    }
  }

  return (
    <section
      id="join"
      className="scroll-mt-24 bg-gradient-to-b from-cyan-950 to-slate-950 px-4 py-12 text-white sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-6 shadow-2xl sm:p-8 lg:p-10">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          Seller Harbor Intake
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          {enrollmentOpen ? "Apply to become a Harbor seller." : "Prepare to join the Harbor."}
        </h2>

        <p className="mt-4 max-w-4xl text-lg leading-7 text-slate-300">
          Seller applications are reviewed carefully to help maintain
          trust, atmosphere, quality listings, and discovery culture.
        </p>

        {error && <p role="alert" className="mt-5 text-rose-300">{error}</p>}
        {!isLoaded || loading ? <p className="mt-6">Loading...</p> :
          !isSignedIn ? (
            <div className="mt-6 flex flex-wrap gap-3">
              {enrollmentOpen ? (
                <a className="rounded-full bg-amber-300 px-6 py-3 font-bold text-slate-950" href="/sign-up?redirect_url=%2F%23join">Create an account</a>
              ) : (
                <p className="w-full text-amber-100">Seller enrollment is temporarily unavailable. Existing members may still sign in.</p>
              )}
              <a className="rounded-full border border-amber-300 px-6 py-3 font-bold" href="/sign-in?redirect_url=%2F%23join">Sign in</a>
            </div>
          ) : application?.sellerId ? (
            <a className="mt-6 inline-block rounded-full bg-amber-300 px-6 py-3 font-bold text-slate-950" href="/seller-chest">Open Seller Chest</a>
          ) : application?.status ? (
            <p className="mt-6 rounded-xl border border-amber-300/40 p-4 text-amber-100" role="status">
              {application.status === "PENDING" ? "Your application is awaiting manual review." : application.status === "REJECTED" ? "Your application was not approved. Contact the Harbor if you have questions." : "Your application has been reviewed. Refresh to check your account."}
            </p>
          ) : error && error.includes("Refresh to try again") ? null : !enrollmentOpen ? (
            <p className="mt-6 rounded-xl border border-amber-300/40 p-4 text-amber-100" role="status">
              New seller applications are temporarily unavailable.
            </p>
          ) : (
        <form onSubmit={handleSubmit} className="mt-8">
          <div className="grid gap-4 md:grid-cols-2">
            <input
              name="sellerName"
              maxLength={100}
              required
              placeholder="Full name or seller name"
              className="min-w-0 rounded-2xl border border-white/10 bg-slate-950 px-5 py-4 text-white outline-none transition focus:border-amber-300"
            />



            <input
              name="primaryItems"
              maxLength={200}
              required
              placeholder="What do you primarily sell?"
              className="min-w-0 rounded-2xl border border-white/10 bg-slate-950 px-5 py-4 text-white outline-none transition focus:border-amber-300"
            />

            <input
              name="website"
              maxLength={300}
              placeholder="Website or social media (optional)"
              className="min-w-0 rounded-2xl border border-white/10 bg-slate-950 px-5 py-4 text-white outline-none transition focus:border-amber-300"
            />
          </div>

          <textarea
            name="story"
            maxLength={2000}
            required
            rows={5}
            placeholder="Tell the harbor about your treasure, story, or specialties..."
            className="mt-4 w-full resize-y rounded-2xl border border-white/10 bg-slate-950 px-5 py-4 text-white outline-none transition focus:border-amber-300"
          />

          <div className="mt-6 flex flex-wrap gap-4">
            <button
              type="submit"
              disabled={saving}
              className="rounded-full bg-amber-300 px-8 py-4 font-bold text-slate-950 shadow-lg shadow-amber-300/20 transition hover:-translate-y-1 hover:bg-amber-200"
            >
              {saving ? "Submitting..." : "Submit Harbor Application"}
            </button>

            <a
              href="/about"
              className="rounded-full border border-white/20 bg-white/5 px-8 py-4 font-bold text-white transition hover:-translate-y-1 hover:border-amber-300/60 hover:bg-amber-300/10"
            >
              Learn About Seller Benefits
            </a>
          </div>

          <p className="mt-4 text-sm text-slate-400">
            Your application is reviewed by the Harbor before you can publish listings.
          </p>
        </form>
          )}

      </div>
    </section>
  );
}
function About() {
  return (
    <section id="about" className="bg-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-xl">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
          About the Harbor
        </p>

        <h2 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
          Built for useful junk, rare finds, and honest treasure.
        </h2>

        <p className="mt-5 text-lg leading-8 text-slate-300">
          Davey Jones Junk-N-Treasure is a harbor-style marketplace for sellers, collectors,
          prospectors, estate finds, handmade tools, RV parts, oddities, and stories worth keeping.
        </p>

        <p className="mt-4 text-lg leading-8 text-slate-300">
          The goal is simple: lower fees, real sellers, trusted listings, and a marketplace with
          character instead of a cold corporate catalog.
        </p>
      </div>
    </section>
  );
}
function Footer() {
  return (
    <footer className="border-t border-white/10 bg-slate-950 px-4 py-10 text-center text-sm text-slate-400">
      © {new Date().getFullYear()} Davey Jones Junk-N-Treasure
    </footer>
  );
}


export default function Home() {
  return (
    <div className="min-h-screen bg-slate-950 font-sans text-white">
      <Header />
      
      <Hero />
      
      <Marketplace />
      <ListingDetails />
      <SellerProfiles />
      <SellerHarbors />
      <MessageBottles />
      <HarborRules />
      <SafeHarbor />
      <CaptainsPromise />
      <HarborFees />
      <ShippingReturns />
      <HarborReputation />
      <TreasureChest />
      <HarborRanks />
      <FeaturedCaptains />
      <IdentityAndBuild />
      <SellerInviteForm />
      <About />
      <Footer />
    </div>
  );
}


