"use client";

import { Suspense } from "react";
import { useAuth } from "@clerk/nextjs";
import TransactionsView from "@/components/transactions/TransactionsView";

export default function TransactionsPage() {
  const { getToken } = useAuth();
  // useSearchParams needs a Suspense boundary to prerender.
  return (
    <Suspense>
      <TransactionsView getToken={getToken} />
    </Suspense>
  );
}
