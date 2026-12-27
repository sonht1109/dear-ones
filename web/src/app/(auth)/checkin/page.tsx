"use client";

import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, APIError } from "@/lib/api";

export default function CheckInPage() {
  return (
    <Suspense>
      <CheckInContent />
    </Suspense>
  );
}

function CheckInContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState<"confirm" | "loading" | "success" | "error">(token ? "confirm" : "error");
  const [errorMsg, setErrorMsg] = useState("");

  // Mail programs open links to scan them, so only a click may count as a check-in.
  const checkIn = async () => {
    setStatus("loading");
    try {
      await api.checkInByEmail(token ?? "");
      setStatus("success");
    } catch (err) {
      setErrorMsg(err instanceof APIError ? err.message : "Something went wrong. Please try again.");
      setStatus("error");
    }
  };

  return (
    <div className="text-center space-y-4">
      {status === "confirm" && (
        <>
          <h1 className="text-xl font-semibold text-text-primary">Are you OK?</h1>
          <p className="text-sm text-text-secondary">
            Press the button to check in. This resets your timer, and it stops a delivery that waits to start.
          </p>
          <Button className="w-full mt-2" onClick={checkIn}>I&apos;m OK, check me in</Button>
        </>
      )}

      {status === "loading" && (
        <>
          <Loader2 className="h-10 w-10 text-primary animate-spin mx-auto" />
          <p className="text-sm text-text-secondary">Checking you in…</p>
        </>
      )}

      {status === "success" && (
        <>
          <CheckCircle2 className="h-12 w-12 text-success-600 mx-auto" />
          <h1 className="text-xl font-semibold text-text-primary">You&apos;re checked in</h1>
          <p className="text-sm text-text-secondary">
            Your timer has been reset. We&apos;ll reach out again when your next check-in is due.
          </p>
          <Button asChild className="w-full mt-2">
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
        </>
      )}

      {status === "error" && (
        <>
          <XCircle className="h-12 w-12 text-destructive mx-auto" />
          <h1 className="text-xl font-semibold text-text-primary">Check-in did not work</h1>
          <p className="text-sm text-text-secondary">
            {errorMsg || "This link is not complete."} You can check in directly from your dashboard.
          </p>
          <Button asChild variant="outline" className="w-full mt-2">
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
        </>
      )}
    </div>
  );
}
