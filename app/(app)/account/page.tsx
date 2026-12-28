import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import ChangePasswordForm from "./ChangePasswordForm";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="My Account" subtitle={`Signed in as ${user.email}`} />
      {user.mustChangePassword ? (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-medium">Choose your own password to continue.</span> You signed in with a temporary or shared
          password. Enter it as your current password below, then pick a new one only you know (at least 10 characters).
        </div>
      ) : null}
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Change password</div>
      <ChangePasswordForm required={user.mustChangePassword} />
    </>
  );
}
