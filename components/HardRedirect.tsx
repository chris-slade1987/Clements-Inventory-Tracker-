"use client";

import { useEffect } from "react";

// A full-page redirect. Used by the (app) layout for the forced password change:
// calling redirect() from the layout during an in-page refresh (e.g. after saving a
// call-out or a record) left managers on a blank green screen at /account?required=1
// (COO 2026-12-31, Emily). A real page load always renders the account page. The card
// below shows for the split second before it, and works without JavaScript.
export default function HardRedirect({ href, title, message }: { href: string; title: string; message: string }) {
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return (
    <div className="min-h-screen grid place-items-center bg-[#f4f6f5] p-6">
      <div className="max-w-md rounded-2xl bg-white p-6 text-center shadow-sm">
        <div className="text-lg font-light text-[#0e1b15]">{title}</div>
        <p className="mt-2 text-sm text-[#5b6b63]">{message}</p>
        <a href={href} className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-grad px-4 py-2.5 text-sm font-medium text-white">Continue</a>
      </div>
    </div>
  );
}
