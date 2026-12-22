import { auth } from "@clerk/nextjs/server";
import { isHarborAdmin } from "../../../lib/seller-application";
import ReviewApplications from "./review-applications";

export default async function AdminSellerApplications() {
  const { userId } = await auth();
  if (!isHarborAdmin(userId, process.env.HARBOR_ADMIN_CLERK_USER_IDS)) {
    return <main className="min-h-screen bg-slate-950 p-6 text-white"><h1 className="text-xl font-bold">Access restricted</h1><a href="/">Return to Harbor</a></main>;
  }
  return <ReviewApplications />;
}
