import { redirect } from "next/navigation";

// Retired 2026-12-28: the Login Audit checked (and reset people to) the shared starter
// password. Sign-in status and one-time set/reset links now live on Settings & Admin →
// Users & Access (super admins). Kept as a redirect for old bookmarks.
export default function LoginAuditPage() {
  redirect("/manage/managers");
}
