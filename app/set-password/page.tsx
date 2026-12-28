import { SetPasswordForm } from "@/components/PasswordForms";
import { findValidLink } from "@/lib/passwords";

export const metadata = { title: "Set your password — CanopyOS" };
export const dynamic = "force-dynamic";

// One-time set/reset link (emailed or copied by a super admin). The token is checked
// here only to show who it's for; the API re-checks it when the password is saved.
export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const link = await findValidLink(token).catch(() => null);
  return (
    <div className="min-h-screen grid place-items-center px-4 py-10 bg-forest-grad">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/canopyos-wordmark.png" alt="CanopyOS" className="h-12 w-auto" />
          <p className="mt-4 text-sm text-mint">{link?.purpose === "setup" ? "Set up your sign-in" : "Choose a new password"}</p>
        </div>
        {link ? (
          <SetPasswordForm token={token} email={link.user.email} setup={link.purpose === "setup"} />
        ) : (
          <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-5 text-sm text-white">
            <p>This link has expired or was already used. Links work once, for 72 hours.</p>
            <a href="/forgot-password" className="mt-4 inline-block text-mint underline underline-offset-2">Email me a new link</a>
          </div>
        )}
      </div>
    </div>
  );
}
