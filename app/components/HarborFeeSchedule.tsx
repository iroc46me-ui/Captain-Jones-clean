import Link from "next/link";
import {
  FOUNDING_HARBOR_FEE_PERCENT, STANDARD_HARBOR_FEE_PERCENT,
  FOUNDING_ENROLLMENT_DAYS, getHarborSaleBreakdown,
} from "../../lib/harbor-fees";
import { HARBOR_MEMBERSHIP_MONTHLY_CENTS } from "../../lib/harbor-membership";

const money = (cents: number) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD",
}).format(cents / 100);

export default function HarborFeeSchedule({ detailed = false }: { detailed?: boolean }) {
  const example = getHarborSaleBreakdown(10000, 1000, 800, STANDARD_HARBOR_FEE_PERCENT);
  return (
    <div className="space-y-6 text-stone-200">
      <p className="rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-sm leading-6 text-amber-100">
        Current marketplace fee schedule. Registration is free. The planned monthly membership charge is not active. Marketplace purchases are separate from membership billing.
      </p>
      <dl className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-slate-950/55 px-4 sm:px-6">
        {[
          ["Public browsing and guest purchases", "No membership fee"],
          ["Registered buyer or seller", "Free currently; planned " + money(HARBOR_MEMBERSHIP_MONTHLY_CENTS) + " / month"],
          ["Founding Crew lifetime commission", FOUNDING_HARBOR_FEE_PERCENT + "% for the lifetime of DJJT"],
          ["Standard seller commission", STANDARD_HARBOR_FEE_PERCENT + "%"],
          ["Commission cap", "None"],
          ["Current listing fees", "$0"],
        ].map(([label, value]) => (
          <div key={label} className="grid gap-1 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
            <dt className="min-w-0 font-medium">{label}</dt>
            <dd className="min-w-0 break-words font-bold text-amber-200 sm:text-right">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="leading-7">One membership covers both buying and selling. Approved Founding Crew sellers joining before launch or within its first {FOUNDING_ENROLLMENT_DAYS} days receive a permanent {FOUNDING_HARBOR_FEE_PERCENT}% selling commission for the lifetime of Davey Jones Junk-N-Treasure, starting no earlier than launch. Founding Crew recognition and the commission benefit are nontransferable. The enrollment window does not limit the duration of the benefit.</p>
      <p className="leading-7">The commission is calculated on the item price plus any agreed buyer-paid shipping, excluding government tax. It is deducted from seller proceeds. The planned membership is separate from marketplace payments; guests still pay for items, shipping when applicable, and any applicable tax.</p>
      {detailed ? (
        <>
          <section className="space-y-3">
            <h2 className="font-serif text-2xl font-bold text-amber-200">Taxes and payment totals</h2>
            <p className="leading-7">Any legally applicable tax must be calculated and shown separately before payment. The amount depends on the transaction and jurisdiction, including how shipping and membership are taxed. Tax is not Harbor commission or seller proceeds. Applicable tax is calculated through Stripe Checkout according to the transaction and seller tax configuration.</p>
            <p className="leading-7">Sellers arrange their own shipping. The final agreed shipping charge will be included in the on-site payment; no separate off-site payments. The buyer will see an itemized total, and the seller will see the commission and expected proceeds before completing a sale.</p>
          </section>
          <section className="rounded-2xl border border-cyan-300/20 bg-slate-950/70 p-4 sm:p-6">
            <h2 className="font-serif text-2xl font-bold text-cyan-100">Example sale at the standard rate</h2>
            <p className="mt-2 text-sm leading-6 text-stone-300">Hypothetical shipping and tax amounts, not a tax quote or a live invoice.</p>
            <dl className="mt-4 space-y-3">
              {[
                ["Item", example.itemCents], ["Agreed shipping", example.shippingCents],
                ["Illustrative government tax", example.taxCents],
                ["Buyer pays", example.buyerTotalCents],
                ["Harbor commission (" + STANDARD_HARBOR_FEE_PERCENT + "%)", example.harborFeeCents],
                ["Seller proceeds before other adjustments", example.sellerProceedsCents],
              ].map(([label, amount]) => (
                <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-white/10 pb-2">
                  <dt>{label}</dt><dd className="font-semibold tabular-nums text-amber-200">{money(Number(amount))}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-stone-300">Membership charges and any applicable membership tax are separate. The buyer does not pay a second Harbor selling commission at checkout.</p>
          </section>
          <p className="leading-7">No additional mandatory Harbor charges are part of this approved schedule. Future standard commissions and other fees may change with advance disclosure, but the Founding Crew lifetime 8% commission remains protected. Changes must be disclosed before they take effect and before a payment is authorized.</p>
          <div className="flex flex-wrap gap-4 text-cyan-200">
            <Link href="/membership" className="underline">Membership details</Link>
            <Link href="/seller-rules" className="underline">Seller rules</Link>
            <Link href="/terms" className="underline">Terms of use</Link>
          </div>
        </>
      ) : (
        <Link href="/harbor-fees" className="inline-block rounded-full border border-amber-300/40 px-5 py-3 font-semibold text-amber-200">Full fees, taxes and examples</Link>
      )}
    </div>
  );
}
