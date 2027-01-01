import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { HARBOR_MEMBERSHIP_MONTHLY_CENTS } from "../../../lib/harbor-membership";

export default function SignUpPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-[#071116] px-4 py-10">
      <p className="max-w-md text-center text-sm leading-6 text-stone-200">Our planned membership is ${HARBOR_MEMBERSHIP_MONTHLY_CENTS / 100} per month for registered buyers and sellers. Registration is currently free. The planned monthly membership charge is not active. Marketplace purchases are separate, and guest purchases require no membership. <Link href="/harbor-fees" className="text-cyan-200 underline">View all fees and taxes before registering.</Link></p>
      {process.env.NEXT_PUBLIC_ENABLE_SELLER_ENROLLMENT === "true" ? (
        <SignUp />
      ) : (
        <div className="max-w-md text-center text-white">
          <h1 className="text-3xl font-bold text-amber-200">Registration Temporarily Unavailable</h1>
          <p className="mt-4">Please check back later to register. Existing members may still sign in.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-5">
            <Link href="/sign-in" className="text-cyan-200 underline">Sign In</Link>
            <Link href="/" className="text-amber-200 underline">Return to the Harbor</Link>
          </div>
        </div>
      )}
    </main>
  );
}