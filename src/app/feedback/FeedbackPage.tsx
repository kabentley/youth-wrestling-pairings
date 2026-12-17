import { redirect } from "next/navigation";

import FeedbackClient from "./FeedbackClient";

import { feedbackViewer } from "@/lib/feedback";

export async function FeedbackPage() {
  const user = await feedbackViewer().catch(() => null);
  if (!user) redirect("/");
  return <FeedbackClient />;
}

