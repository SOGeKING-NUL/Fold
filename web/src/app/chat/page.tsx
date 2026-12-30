"use client";

import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { ChevronDown } from "lucide-react";
import { PromptInputBox } from "@/components/ui/ai-prompt-box";
import { OrbitalLoader } from "@/components/ui/OrbitalLoader";
import { Emote, categoryEmote, type EmoteName } from "@/components/art/Emote";
import { CategoryPicker, budgetLine, categoryName } from "./CategoryPicker";
import type { Budget } from "@/lib/api";

const LINEUP: [EmoteName, string][] = [
  ["auto", "size-14 -rotate-6 sm:size-20"],
  ["samosa", "size-14 rotate-3 sm:size-20"],
  ["chai", "size-20 sm:size-28"],
  ["ticket", "size-14 -rotate-3 sm:size-20"],
  ["shoe", "size-14 rotate-6 sm:size-20"],
];

export default function ChatPage() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const [isLoading, setIsLoading] = useState(false);

  type ProcessingMode = "text" | "image" | "audio";
  const [processingMode, setProcessingMode] = useState<ProcessingMode>("text");
  type ExtractionResult = {
    message?: string;
    budget_alert?: Budget | null;
    extracted_data?: {
      amount?: number;
      amount_source?: string;
      merchant?: string;
      category?: string;
      payment_method?: string;
      payment_provider?: string;
      cash_flow?: string;
      bank_account?: string;
    };
    ledger_result?: {
      id?: number;
      reason?: string;
    };
  };

  const [resultData, setResultData] = useState<ExtractionResult | null>(null);
  const [message, setMessage] = useState<string | React.ReactNode | null>(null);
  // The photo or voice note that failed, kept so it can be sent again by hand.
  const [retry, setRetry] = useState<File | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const steps = useMemo(() => {
    const map: Record<ProcessingMode, string[]> = {
      text: [
        "Reading your note...",
        "Extracting merchant and amount...",
        "Categorizing transaction...",
        "Saving to ledger...",
      ],
      image: [
        "Uploading receipt...",
        "Reading the photo...",
        "Categorizing transaction...",
        "Saving to ledger...",
      ],
      audio: [
        "Uploading audio...",
        "Transcribing speech...",
        "Extracting merchant and amount...",
        "Categorizing transaction...",
        "Saving to ledger...",
      ],
    };
    return map[processingMode];
  }, [processingMode]);

  const handleSendMessage = async (text: string, files?: File[]) => {
    if (!isSignedIn) {
      setMessage("Please sign in to continue");
      return;
    }

    if (files && files.length > 0) {
      const file = files[0];
      const isAudio =
        file.type.startsWith("audio/") || file.name.endsWith(".webm");
      setProcessingMode(isAudio ? "audio" : "image");
    } else {
      setProcessingMode("text");
    }

    setIsLoading(true);
    setMessage(null);
    setResultData(null);
    setRetry(null);

    let sent = false;
    let response: Response | undefined;
    // Set when the failure does not tell us whether the expense was saved.
    let maybeSaved = false;

    try {
      const token = await getToken();
      const API_BASE =
        process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

      sent = true;

      if (files && files.length > 0) {
        const formData = new FormData();
        formData.append("file", files[0]);

        const isAudio =
          files[0].type.startsWith("audio/") || files[0].name.endsWith(".webm");
        const endpoint = isAudio
          ? "/api/v1/web/extract/audio"
          : "/api/v1/web/extract/image";

        response = await fetch(`${API_BASE}${endpoint}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        });
      } else {
        response = await fetch(`${API_BASE}/api/v1/web/extract/text`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ text }),
        });
      }

      if (!response.ok) {
        const { detail } = await response.json().catch(() => ({}));
        // Our own 502 to 504 replies say nothing was saved. A crash, or a reply from the host, may not.
        maybeSaved = response.status === 500 || (response.status > 500 && typeof detail !== "string");
        const fallback =
          response.status === 413 ? "That upload is too big. Try a smaller one." : "Could not read that. Try again.";
        throw new Error(typeof detail === "string" ? detail : fallback);
      }

      const result = await response.json();
      setIsLoading(false);

      // Only an entry with an id was saved. Anything else gets a message, not a receipt.
      if (result.ledger_result?.id) {
        setResultData(result);
      } else if (result.ledger_result?.reason === "no_amount") {
        setMessage("I couldn't find an amount, so nothing was saved. Try something like “chai 20”.");
      } else {
        setMessage(result.message || "Nothing was saved. Try again.");
      }

      if (result.ledger_result?.reason === "no_payment_method") {
        setMessage(
          <div className="flex flex-col items-center gap-3">
            <span>{result.message}</span>
            <Link
              href="/accounts"
              className="rounded-full bg-mustard px-4 py-2 text-sm font-semibold text-ink"
            >
              Add Payment Method
            </Link>
          </div>,
        );
      }
    } catch (error) {
      console.error("Error:", error);
      // No error reply at all: the connection dropped, or the reply was cut off.
      const dropped = sent && (!response || response.ok);
      const reason = dropped
        ? "The connection dropped before we heard back."
        : error instanceof Error ? error.message : "An error occurred";
      setMessage(
        dropped || maybeSaved ? (
          <div className="flex flex-col items-center gap-1">
            <span>{reason}</span>
            <span className="text-sm text-cream-soft">
              It may already be saved.{" "}
              <Link href="/transactions" className="text-cream underline">
                Check your transactions
              </Link>{" "}
              before trying again.
            </span>
          </div>
        ) : (
          reason
        ),
      );
      setRetry(files?.[0] ?? null);
      setIsLoading(false);
    }
  };

  if (!isLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <OrbitalLoader message="Loading..." />
      </div>
    );
  }

  const alertBudget =
    resultData?.budget_alert && resultData.budget_alert.status !== "ok"
      ? resultData.budget_alert
      : null;

  return (
    <div className="min-h-screen flex flex-col">
      <main className="flex-1 px-4 pb-24 pt-8 mt-16 sm:px-8">
        <div className="w-full max-w-[1400px] mx-auto space-y-8">
          <div className="text-center mb-8">
            <div aria-hidden className="mb-5 flex items-end justify-center gap-1 sm:gap-3">
              {LINEUP.map(([name, look], i) => (
                <span key={name} className="emote-pop" style={{ "--i": i } as CSSProperties}>
                  <Emote name={name} className={look} />
                </span>
              ))}
            </div>
            <h1 className="display text-[34px] md:text-[48px] text-cream mb-3">
              Your AI Financial Assistant
            </h1>
            <p className="text-base text-cream-soft">
              Upload receipts, record voice notes, or simply type to track your
              expenses. Let AI handle the rest.
            </p>
          </div>

          <div className="mx-auto w-full max-w-6xl">
            <PromptInputBox
              onSend={handleSendMessage}
              isLoading={isLoading}
              onRecordingChange={setIsRecording}
              placeholder="Type, snap or say what you spent"
            />
          </div>

          {isLoading && !message && !resultData && (
            <div className="w-full mt-4">
              <OrbitalLoader steps={steps} />
            </div>
          )}

          {message && !resultData && (
            <div role="status" className="text-center animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
              <div className="inline-flex flex-col items-center gap-3 rounded-2xl border border-night-line bg-night-raised px-5 py-3 text-cream">
                <div>{message}</div>
                {retry && (
                  <button
                    type="button"
                    // A request started mid-recording would collide with the voice note.
                    disabled={isRecording}
                    onClick={() => handleSendMessage("", [retry])}
                    className="min-h-10 cursor-pointer rounded-full bg-mustard px-5 text-sm font-semibold text-ink transition-transform duration-150 active:scale-[0.97] disabled:cursor-default disabled:opacity-50"
                  >
                    Try again
                  </button>
                )}
              </div>
            </div>
          )}

          <div className={`mx-auto max-w-6xl ${resultData ? "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]" : ""}`}>
            {resultData && resultData.extracted_data && (
              <div className="w-full animate-in fade-in slide-in-from-bottom-4 duration-300 motion-reduce:animate-none">
                <div className="rounded-2xl border border-night-line bg-night-raised">
                  <div className="flex items-start justify-between gap-4 rounded-t-[15px] bg-receipt p-5 font-mono text-ink">
                    <div>
                      <div className="text-sm font-bold mb-2">Transaction recorded</div>
                      <div className="text-xs text-ink-soft">
                        <span className="capitalize">
                          {resultData.extracted_data.payment_method || "unknown"}
                        </span>
                        {resultData.extracted_data.payment_provider && (
                          <span> • {resultData.extracted_data.payment_provider}</span>
                        )}
                        <span className="block mt-1 capitalize">
                          {resultData.extracted_data.cash_flow || "expense"}
                        </span>
                      </div>
                    </div>
                    <div className="tnum text-3xl font-bold">
                      ₹{resultData.extracted_data.amount?.toLocaleString("en-IN")}
                    </div>
                  </div>

                  <div className="p-5 space-y-4">
                    {alertBudget && (
                      <p className={`font-semibold ${alertBudget.status === "over" ? "text-tomato-lift" : "text-mustard"}`}>
                        {budgetLine(alertBudget)}
                      </p>
                    )}

                    {resultData.extracted_data.merchant && (
                      <div className="flex items-center gap-3 p-3 rounded-2xl border border-night-line">
                        <div className="text-sm text-cream-soft min-w-20">Merchant</div>
                        <div className="text-sm font-semibold text-cream">
                          {resultData.extracted_data.merchant}
                        </div>
                      </div>
                    )}

                    <div className="border border-night-line rounded-2xl p-4">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <Emote
                            key={resultData.extracted_data.category}
                            name={categoryEmote(resultData.extracted_data.category)}
                            className="emote-pop size-12"
                          />
                          <div>
                            <div className="text-sm text-cream-soft">Category</div>
                            <div className="text-base font-semibold text-cream">
                              {categoryName(resultData.extracted_data.category || "unknown")}
                            </div>
                          </div>
                        </div>
                        {resultData.ledger_result?.id && (
                          <div className="text-right">
                            <div className="text-sm text-cream-soft">Journal ID</div>
                            <div className="tnum text-sm font-mono text-cream">
                              #{resultData.ledger_result.id}
                            </div>
                          </div>
                        )}
                      </div>

                      {resultData.ledger_result?.id && (
                        <CategoryPicker
                          key={resultData.ledger_result.id}
                          transactionId={resultData.ledger_result.id}
                          category={resultData.extracted_data.category}
                          onChanged={(id, category) =>
                            setResultData((prev) =>
                              prev?.ledger_result?.id === id
                                ? {
                                    ...prev,
                                    // The alert described the old category.
                                    budget_alert: null,
                                    extracted_data: { ...prev.extracted_data, category },
                                  }
                                : prev,
                            )
                          }
                        />
                      )}
                    </div>

                    <details className="group">
                      <summary className="flex items-center justify-between cursor-pointer p-3 rounded-2xl hover:bg-cream/5 transition-colors">
                        <span className="text-sm text-cream-soft">Technical Details</span>
                        <ChevronDown className="size-4 text-cream-soft transition-transform group-open:rotate-180" />
                      </summary>
                      <div className="mt-2 p-4 rounded-2xl border border-night-line">
                        <div className="grid grid-cols-2 gap-3 text-xs">
                          {[
                            ["Amount Source", resultData.extracted_data.amount_source || "llm"],
                            ["UPI Evidence", resultData.extracted_data.payment_method === "upi" ? "Yes" : "No"],
                            ["Provider", resultData.extracted_data.payment_provider || "None"],
                            ["Bank Account", resultData.extracted_data.bank_account || "None"],
                          ].map(([label, value]) => (
                            <div key={label}>
                              <div className="text-cream-soft mb-1">{label}</div>
                              <div className="text-cream font-mono">{value}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </details>
                  </div>

                  <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-night-line text-sm text-cream-soft">
                    <span>Saved successfully</span>
                    <Link href="/transactions" className="text-cream hover:underline">
                      View all transactions →
                    </Link>
                  </div>
                </div>
              </div>
            )}

            <div className={`grid grid-cols-1 gap-4 ${resultData ? "" : "pt-4 md:grid-cols-3"}`}>
              {([
                { href: "/accounts", art: "card", title: "Add Payment Method", line: "Connect your bank, card, or wallet" },
                { href: "/reports", art: "coin", title: "View Reports", line: "See your spending insights" },
                { href: "/transactions", art: "book", title: "All Transactions", line: "View your complete history" },
              ] as const).map((card) => (
                <Link
                  key={card.href}
                  href={card.href}
                  className="group flex items-center gap-4 rounded-2xl border border-night-line bg-night-raised p-5 transition-[transform,border-color] duration-150 hover:border-cream/40 active:scale-[0.97]"
                >
                  <Emote
                    name={card.art}
                    className="size-14 transition-transform duration-200 ease-(--ease-squash) motion-safe:group-hover:-rotate-6 motion-safe:group-hover:scale-110"
                  />
                  <div>
                    <h3 className="text-lg font-semibold text-cream">{card.title}</h3>
                    <p className="text-sm text-cream-soft">{card.line}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <div className={`flex-wrap items-center justify-center gap-3 pt-4 ${resultData ? "hidden" : "flex"}`}>
            {([
              ["phone", "Image Recognition"],
              ["mic", "Voice Input"],
              ["samosa", "AI Categorization"],
              ["coin", "Smart Analytics"],
            ] as const).map(([art, label]) => (
              <div key={label} className="flex items-center gap-2 rounded-full border border-night-line bg-night-raised py-1.5 pl-2 pr-4 text-xs text-cream-soft">
                <Emote name={art} className="size-7" />
                {label}
              </div>
            ))}
          </div>
        </div>
      </main>

    </div>
  );
}
