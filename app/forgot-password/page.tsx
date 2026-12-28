import { ForgotPasswordForm } from "@/components/PasswordForms";

export const metadata = { title: "Forgot password — CanopyOS" };

export default function ForgotPasswordPage() {
  return (
    <div className="min-h-screen grid place-items-center px-4 py-10 bg-forest-grad">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/canopyos-wordmark.png" alt="CanopyOS" className="h-12 w-auto" />
          <p className="mt-4 text-sm text-mint">Reset your password</p>
        </div>
        <ForgotPasswordForm />
      </div>
    </div>
  );
}
