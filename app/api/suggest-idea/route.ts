import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const { name, email, title, details } = await request.json();

    if (!name || !email || !title || !details) {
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
        subject: `Captain's Log Submission: ${title}`,
        text: `New Captain's Log Submission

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