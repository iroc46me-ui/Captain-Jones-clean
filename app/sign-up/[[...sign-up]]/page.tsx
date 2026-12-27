import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { HARBOR_MEMBERSHIP_MONTHLY_CENTS } from "../../../lib/harbor-membership";

export default function SignUpPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-[#071116] px-4 py-10">
      <p className="max-w-md text-center text-sm leading-6 text-stone-200">Our planned membership is ${HARBOR_MEMBERSHIP_MONTHLY_CENTS / 100} per month for registered buyers and sellers. Billing is not yet active. Guest purchases require no membership. <Link href="/harbor-fees" className="text-cyan-200 underline">View all fees and taxes before registering.</Link></p>
      <SignUp />
    </main>
  );
}