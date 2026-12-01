"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { exchangeGmailCode } from "@/lib/integrations/email";

export default function GmailCallback() {
  const router = useRouter();
  const search = useSearchParams();
  const [status, setStatus] = useState("Finishing sign-in…");

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = search.get("code");
    const err = search.get("error");
    if (err) { setStatus("Google returned an error: " + err); return; }
    if (!code) { setStatus("No authorization code in URL."); return; }
    (async () => {
      const ok = await exchangeGmailCode(code, search.get("state"));
      if (ok) {
        setStatus("Connected. Redirecting…");
        setTimeout(() => router.replace("/integrations/email"), 800);
      } else {
        setStatus("Token exchange failed. Check the client id/secret you saved.");
      }
    })().catch((error: unknown) => {
      setStatus(error instanceof Error ? error.message : "Could not finish connecting Gmail.");
    });
  }, [router, search]);

  return (
    <div style={{ padding: 60, textAlign: "center" }}>
      <div style={{ fontFamily: "Instrument Serif, serif", fontSize: 36 }}>Email</div>
      <div style={{ marginTop: 12, color: "var(--muted)" }}>{status}</div>
      <Link href="/integrations/email">Return to email settings</Link>
    </div>
  );
}
