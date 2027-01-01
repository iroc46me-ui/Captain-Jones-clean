import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { auth } from "@clerk/nextjs/server";

export async function POST(request: Request) {
  try {
    const { name, email, title, details, kind = "idea" } = await request.json();

    if (kind !== "idea" && kind !== "story") {
      return NextResponse.json(
        { error: "Invalid submission type." },
        { status: 400 }
      );
    }

    let sellerIdentity = "";

    if (kind === "story") {
      const { userId } = await auth();

      if (!userId) {
        return NextResponse.json(
          { error: "Please sign in with your approved seller account." },
          { status: 401 }
        );
      }

      const sql = neon(process.env.DATABASE_URL!);
      const sellers = await sql`
        SELECT s."id", s."name"
        FROM "Seller" s
        JOIN "User" u ON u."id" = s."userId"
        WHERE u."clerkUserId" = ${userId}
        LIMIT 1
      `;

      if (sellers.length !== 1) {
        return NextResponse.json(
          { error: "Story submissions are exclusive to approved Harbor sellers." },
          { status: 403 }
        );
      }

      sellerIdentity = `Verified Harbor seller: ${sellers[0].name} (${sellers[0].id})`;
    }

    if (
      typeof name !== "string" || !name.trim() || name.length > 200 ||
      typeof email !== "string" || !email.trim() || email.length > 320 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof title !== "string" || !title.trim() || title.length > 200 ||
      /[\r\n]/.test(title) ||
      typeof details !== "string" || !details.trim() || details.length > 30000
    ) {
      return NextResponse.json(
        { error: "Please complete all fields." },
        { status: 400 }
      );
    }

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Davey Jones Junk-N-Treasure <onboarding@resend.dev>",
        to: ["iroc46me@gmail.com"],
        reply_to: email,
        subject: `${kind === "story" ? "Harbor Treasure Story" : "Captain's Log Idea"}: ${title}`,
        text: `New Captain's Log Submission

Submission type: ${kind}
${sellerIdentity}

Name: ${name}
Email: ${email}
Title: ${title}

Details:
${details}`,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      console.error("Resend error:", error);

      return NextResponse.json(
        { error: "The message could not be sent." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Suggest idea error:", error);

    return NextResponse.json(
      { error: "Something went wrong." },
      { status: 500 }
    );
  }
}