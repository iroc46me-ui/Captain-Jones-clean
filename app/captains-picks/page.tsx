
export default function CaptainsPicksPage() {
  return (
    <main className="relative min-h-screen bg-slate-950 text-white">
      <div
        className="bg-cover bg-bottom bg-no-repeat md:bg-center"
        style={{
          backgroundImage: "url('/land-and-sea.png?v=2')",
        }}
      >
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 pb-8 pt-8 sm:px-8 md:pt-12">
        {/* Title over the harbor artwork */}
        <header className="land-sea-reveal mx-auto w-full text-center text-white [text-shadow:0_2px_5px_rgba(0,0,0,0.95)]">
          <p className="font-serif text-xl font-bold tracking-[0.25em] sm:text-3xl md:text-5xl">
            FROM
          </p>

          <h1 className="mt-1 whitespace-nowrap font-serif text-[clamp(2rem,9vw,6rem)] font-black leading-none tracking-tight">
            LAND &amp; SEA
          </h1>

          <p className="mx-auto mt-3 max-w-full text-[9px] font-extrabold leading-snug tracking-wide sm:text-sm md:text-lg">
            TREASURES FROM EVERY SHORE, STORY, AND SEASON
          </p>
        </header>

        {/* Keep the description near the lower portion */}
        <div className="flex-1" />

        <section className="land-sea-reveal mx-auto w-full max-w-3xl px-2 py-4 text-center [text-shadow:0_2px_6px_rgba(0,0,0,1)]">
          <h2 className="text-2xl font-black text-amber-300 sm:text-3xl">
            Stories, Discoveries &amp; Shared Adventures
          </h2>

          <p className="mt-4 text-base font-semibold leading-7 text-white sm:text-lg sm:leading-8">
            Every journey has a story. Every discovery has a history. Explore the people, places, and treasures that make life an adventure.
          </p>
        </section>

        <a
          href="#explore-our-world"
          className="mx-auto mt-5 w-fit rounded-full border border-amber-300/50 bg-slate-950/60 px-6 py-3 font-bold text-amber-200 transition hover:bg-amber-300 hover:text-black"
        >
          Explore &amp; Share Your Story &#8595;
        </a>
      </div>
      </div>
          <section id="explore-our-world" className="bg-[#071116] px-4 py-12 text-white sm:px-8 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center font-serif text-3xl font-bold text-amber-200 sm:text-4xl">
            Explore Our World
          </h2>

          <div className="mt-8 grid gap-5 sm:grid-cols-2">
            {[
              {
                title: "The Landlubber's Trail",
                description: "RV journeys, camping, open roads, and unexpected roadside discoveries.",
              },
              {
                title: "Beyond the Beaten Path",
                description: "Gold prospecting, mining towns, forgotten places, and exploration.",
              },
              {
                title: "Every Treasure Has a Story",
                description: "Collectibles, antiques, useful old tools, restoration, and the history behind our discoveries.",
              },
              {
                title: "From the Seven Seas",
                description: "Fishing, coastal adventures, maritime history, and discoveries from the water.",
              },
            ].map((category) => (
              <article
                key={category.title}
                className="rounded-2xl border border-amber-300/30 bg-white/[0.04] p-6"
              >
                <h3 className="font-serif text-2xl font-bold text-amber-200">
                  {category.title}
                </h3>
                <p className="mt-3 leading-7 text-slate-200">
                  {category.description}
                </p>
              </article>
            ))}
          </div>

          <section className="mt-10 rounded-2xl border border-cyan-300/30 bg-slate-950/60 p-6 sm:p-8">
            <h2 className="font-serif text-3xl font-bold text-amber-200">
              Share Your Adventure
            </h2>

            <p className="mt-4 leading-7 text-slate-200">
              Every treasure has a story, and every adventure offers something worth sharing.
            </p>

            <p className="mt-4 leading-7 text-slate-200">
              As a privilege of being an approved Harbor seller, you are invited to share your real-life adventures, interesting discoveries, personal experiences, and the stories behind your treasures.
            </p>

            <p className="mt-4 leading-7 text-slate-200">
              We encourage Harbor sellers to share published stories with their friends, families, and communities. Harbor storefronts and treasures may be featured within these stories, creating opportunities for discovery, connection, and mutual growth.
            </p>

            <p className="mt-4 leading-7 text-slate-300">
              All submissions are reviewed privately by the Captain. Publication is not guaranteed and remains at the Captain&apos;s sole discretion. Please share only material you own or have permission to use.
            </p>

            <a
              href="/captains-log/ideas?mode=story"
              className="mt-6 inline-block rounded-full border border-cyan-300/40 bg-cyan-300/10 px-6 py-3 font-bold text-cyan-200 hover:bg-cyan-300/20"
            >
              Share Your Treasure Story
            </a>
            <p className="mt-3 text-sm text-slate-300">Exclusive to approved Harbor sellers.</p>
          </section>

          <a
            href="/"
            className="mt-8 inline-block rounded-full border border-amber-300/40 px-6 py-3 font-bold text-amber-200"
          >
            Return to Harbor
          </a>
        </div>
      </section>
    </main>
  );
}
