import { auth } from "@clerk/nextjs/server";
import { isHarborAdmin } from "../../../lib/seller-application";
import ReviewDeliveries from "./review-deliveries";

export default async function AdminOrderDelivery() {
  const { userId } = await auth();
  if (!isHarborAdmin(userId, process.env.HARBOR_ADMIN_CLERK_USER_IDS)) {
    return <main className="min-h-screen bg-slate-950 p-6 text-white"><h1 className="text-xl font-bold">Access restricted</h1><a href="/">Return to Harbor</a></main>;
  }
  return <ReviewDeliveries />;
}
