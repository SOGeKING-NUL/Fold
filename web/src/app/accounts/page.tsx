"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { Emote, accountEmote } from "@/components/art/Emote";
import { OrbitalLoader } from "@/components/ui/OrbitalLoader";
import { CreditCard } from "@/components/shared-assets/credit-card/credit-card";
import { AccountForm } from "@/components/accounts/AccountForm";
import { parseRupees } from "@/components/transactions/logic";
import {
  addFunds,
  getLedgerAccounts,
  getPaymentProfiles,
  linkPaymentProfile,
  setDefaultAccount,
  type Account,
  type PaymentProfile,
} from "@/lib/api";

const errorText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again.");

export default function AccountsPage() {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const userRef = userId ?? "";
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [profiles, setProfiles] = useState<PaymentProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "cards" | "cash" | "upi">("overview");
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const fetchAccounts = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token || !userId) return;

      const [data, profData] = await Promise.all([
        getLedgerAccounts(userId, token),
        getPaymentProfiles(userId, token).catch(() => null),
      ]);
      setAccounts(data.accounts || []);
      if (profData) setProfiles(profData.profiles || []);
      setApiError(null);
    } catch (error) {
      console.error("Error fetching accounts:", error);
      setApiError("Unable to connect to backend server. Please ensure the backend is running.");
    } finally {
      setLoading(false);
    }
  }, [getToken, userId]);

  useEffect(() => {
    if (isLoaded && isSignedIn) {
      fetchAccounts();
    }
  }, [isLoaded, isSignedIn, fetchAccounts]);

  const openForm = (account: Account | null, opener: HTMLElement) => {
    returnFocusRef.current = opener;
    setEditingAccount(account);
    setIsFormOpen(true);
  };

  const handleOpenAdd = (e: React.MouseEvent<HTMLElement>) => openForm(null, e.currentTarget);

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingAccount(null);
  };

  const formDone = (message: string) => {
    closeForm();
    setAnnouncement(message);
    fetchAccounts();
  };

  const cardAccounts = accounts.filter(acc => acc.account_type === "credit" || acc.account_type === "bank");
  const cashAccounts = accounts.filter(acc => acc.account_type === "cash");


  const nextCard = () => {
    setCurrentCardIndex((prev) => (prev + 1) % cardAccounts.length);
  };

  const prevCard = () => {
    setCurrentCardIndex((prev) => (prev - 1 + cardAccounts.length) % cardAccounts.length);
  };

  if (!isLoaded || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <OrbitalLoader message="Loading accounts..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans">
      {apiError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-night/90">
          <div className="max-w-md w-full p-8 bg-night-raised border border-tomato/40 rounded-2xl shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <svg className="w-8 h-8 text-tomato-lift" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <h2 className="text-xl font-bold text-tomato-lift">Connection Error</h2>
            </div>
            <p className="text-cream mb-6">{apiError}</p>
            <div className="space-y-3">
              <button
                onClick={() => {
                  setApiError(null);
                  setLoading(true);
                  fetchAccounts();
                }}
                className="w-full px-4 py-3 bg-tomato/20 hover:bg-tomato/30 text-cream rounded-xl font-medium transition-colors cursor-pointer border border-tomato/40"
              >
                Retry Connection
              </button>
              <button
                onClick={() => setApiError(null)}
                className="w-full px-4 py-3 bg-cream/10 hover:bg-cream/15 text-cream rounded-xl font-medium transition-colors cursor-pointer border border-night-line"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}


      <main className="max-w-[1600px] mx-auto px-4 pb-20 pt-6 mt-16 sm:px-8">
        <p role="status" className="sr-only">{announcement}</p>
        <div className="mb-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-5">
            <div className="flex items-center gap-4">
              <Emote name="card" className="emote-pop size-16" />
              <div>
                <h1 className="display text-4xl text-cream mb-1">Accounts</h1>
                <p className="text-cream-soft">Manage your financial accounts</p>
              </div>
            </div>
            <button
              ref={addButtonRef}
              onClick={handleOpenAdd}
              className="px-5 py-2.5 bg-mustard hover:bg-mustard/90 text-ink rounded-xl font-medium transition-colors flex items-center gap-2 cursor-pointer shadow-lg"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add Account
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="relative p-5 pr-20 bg-night-raised border border-night-line rounded-2xl">
              <Emote name="coin" className="absolute right-4 top-1/2 size-14 -translate-y-1/2" />
              <p className="text-sm text-cream-soft mb-1">Total Balance</p>
              <p className={`text-2xl font-bold ${accounts.reduce((sum, acc) => sum + acc.balance / 100, 0) < 0 ? 'text-tomato-lift' : 'text-cream'}`}>
                ₹{accounts.reduce((sum, acc) => sum + acc.balance / 100, 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>
            <div className="relative p-5 pr-20 bg-night-raised border border-night-line rounded-2xl">
              <Emote name="book" className="absolute right-4 top-1/2 size-14 -translate-y-1/2" />
              <p className="text-sm text-cream-soft mb-1">Total Accounts</p>
              <p className="text-2xl font-bold text-cream">{accounts.length}</p>
            </div>
            <div className="relative p-5 pr-20 bg-night-raised border border-night-line rounded-2xl">
              <Emote name="phone" className="absolute right-4 top-1/2 size-14 -translate-y-1/2" />
              <p className="text-sm text-cream-soft mb-1">Linked UPI Apps</p>
              <p className="text-2xl font-bold text-cream">{profiles.length}</p>
            </div>
          </div>
        </div>


        <div className="mb-6 flex gap-2 overflow-x-auto pb-2">
          <button
            onClick={() => setActiveTab("overview")}
            className={`px-5 py-2.5 rounded-xl font-medium transition-all whitespace-nowrap cursor-pointer ${activeTab === "overview"
              ? "bg-cream text-ink"
              : "text-cream-soft hover:text-cream hover:bg-cream/5"
              }`}
          >
            Overview
          </button>
          {cardAccounts.length > 0 && (
            <button
              onClick={() => setActiveTab("cards")}
              className={`px-5 py-2.5 rounded-xl font-medium transition-all whitespace-nowrap cursor-pointer ${activeTab === "cards"
                ? "bg-cream text-ink"
                : "text-cream-soft hover:text-cream hover:bg-cream/5"
                }`}
            >
              Cards ({cardAccounts.length})
            </button>
          )}
          {cashAccounts.length > 0 && (
            <button
              onClick={() => setActiveTab("cash")}
              className={`px-5 py-2.5 rounded-xl font-medium transition-all whitespace-nowrap cursor-pointer ${activeTab === "cash"
                ? "bg-cream text-ink"
                : "text-cream-soft hover:text-cream hover:bg-cream/5"
                }`}
            >
              Cash ({cashAccounts.length})
            </button>
          )}
          <button
            onClick={() => setActiveTab("upi")}
            className={`px-5 py-2.5 rounded-xl font-medium transition-all whitespace-nowrap cursor-pointer ${activeTab === "upi"
              ? "bg-cream text-ink"
              : "text-cream-soft hover:text-cream hover:bg-cream/5"
              }`}
          >
            UPI Apps ({profiles.length})
          </button>
        </div>


        <div className="min-h-[360px]">
          {activeTab === "overview" && (
            <div className="space-y-6">
              {accounts.length === 0 ? (
                <div className="rounded-2xl border border-night-line bg-night-raised px-4 py-12 text-center">
                  <Emote name="card" className="mx-auto mb-4 size-28" />
                  <h3 className="text-xl font-semibold text-cream mb-2">No accounts yet</h3>
                  <p className="text-cream-soft mb-6">Get started by adding your first account</p>
                  <button onClick={handleOpenAdd} className="px-6 py-3 bg-mustard hover:bg-mustard/90 text-ink rounded-xl font-medium transition-colors cursor-pointer">
                    Add Your First Account
                  </button>
                </div>
              ) : (
                <div className={`grid items-start gap-6 ${cardAccounts.length > 0 ? "xl:grid-cols-[32rem_minmax(0,1fr)]" : ""}`}>
                  {cardAccounts.length > 0 && (
                    <div className="min-w-0 rounded-2xl border border-night-line bg-night-raised p-4 sm:p-5">
                      <h3 className="text-lg font-semibold text-cream mb-4">Featured Card</h3>
                      <div className="relative">
                        <div className="flex items-center justify-center">
                          {cardAccounts.length > 1 && (
                            <button
                              onClick={prevCard}
                              className="absolute left-0 z-10 p-3 bg-cream/10 hover:bg-cream/15 rounded-full transition-colors cursor-pointer border border-night-line"
                            >
                              <svg className="w-6 h-6 text-cream" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                              </svg>
                            </button>
                          )}

                          <div className="max-w-md mx-auto">
                            {cardAccounts.map((acc, index) => {
                              if (index !== currentCardIndex) return null;
                              const balance = acc.balance / 100;

                              return (
                                <div key={acc.id} className="text-center">
                                  <CreditCard
                                    company={acc.institution_name || "Bank"}
                                    cardNumber={acc.account_number_last4 ? `•••• •••• •••• ${acc.account_number_last4}` : "•••• •••• •••• ••••"}
                                    cardHolder={acc.name.toUpperCase()}
                                    width={330}
                                  />
                                  <div className="mt-4 flex items-center justify-center gap-4">
                                    <div className="text-center">
                                      <p className="text-sm text-cream-soft mb-1">Balance</p>
                                      <p className={`text-2xl font-bold ${balance < 0 ? 'text-tomato-lift' : 'text-cream'}`}>
                                        ₹{balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="mt-4 flex justify-center gap-3">
                                    <button
                                      onClick={(e) => openForm(acc, e.currentTarget)}
                                      className="px-5 py-2 bg-cream/10 hover:bg-cream/15 text-cream rounded-lg text-sm cursor-pointer border border-night-line transition-colors"
                                    >
                                      Manage Card
                                    </button>
                                    {!acc.is_default && (
                                      <SetDefaultButton key={acc.id} userRef={userRef} accountName={acc.name} onSuccess={fetchAccounts} />
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>

                          {cardAccounts.length > 1 && (
                            <button
                              onClick={nextCard}
                              className="absolute right-0 z-10 p-3 bg-cream/10 hover:bg-cream/15 rounded-full transition-colors cursor-pointer border border-night-line"
                            >
                              <svg className="w-6 h-6 text-cream" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                              </svg>
                            </button>
                          )}
                        </div>

                        {cardAccounts.length > 1 && (
                          <div className="flex justify-center gap-2 mt-4">
                            {cardAccounts.map((_, index) => (
                              <button
                                key={index}
                                onClick={() => setCurrentCardIndex(index)}
                                className={`h-2 rounded-full transition-all cursor-pointer ${index === currentCardIndex ? "w-8 bg-cream" : "w-2 bg-cream/30"
                                  }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    <h3 className="text-lg font-semibold text-cream mb-4">Quick Access</h3>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
                      {accounts.slice(0, 6).map((acc) => (
                        <AccountCard key={acc.id} account={acc} userRef={userRef} onEdit={(opener) => openForm(acc, opener)} onRefresh={fetchAccounts} />
                      ))}
                    </div>
                    {accounts.length > 6 && (
                      <button
                        onClick={() => setActiveTab(cardAccounts.length > 0 ? "cards" : "cash")}
                        className="mt-4 w-full py-3 text-center text-peri-lift hover:text-cream transition-colors cursor-pointer"
                      >
                        View all {accounts.length} accounts →
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "cards" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6 max-h-[600px] overflow-y-auto pr-2">
              {cardAccounts.map((acc) => {
                const balance = acc.balance / 100;

                return (
                  <div key={acc.id} className="p-6 bg-night-raised border border-night-line rounded-2xl hover:bg-cream/5 transition-all">
                    <CreditCard
                      company={acc.institution_name || "Bank"}
                      cardNumber={acc.account_number_last4 ? `•••• •••• •••• ${acc.account_number_last4}` : "•••• •••• •••• ••••"}
                      cardHolder={acc.name.toUpperCase()}
                      width={320}
                    />
                    <div className="mt-4 flex items-center justify-between">
                      <div>
                        <p className="text-sm text-cream-soft">Balance</p>
                        <p className={`text-xl font-bold ${balance < 0 ? 'text-tomato-lift' : 'text-cream'}`}>
                          ₹{balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                      <button
                        onClick={(e) => openForm(acc, e.currentTarget)}
                        className="px-4 py-2 bg-cream/10 hover:bg-cream/15 text-cream rounded-lg text-sm cursor-pointer border border-night-line"
                      >
                        Manage
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === "cash" && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4 max-h-[600px] overflow-y-auto pr-2">
              {cashAccounts.map((acc) => {
                const balance = acc.balance / 100;
                return (
                  <div key={acc.id} className="p-5 bg-night-raised border border-night-line rounded-2xl hover:bg-cream/5 transition-all">
                    <div className="mb-2 flex items-center gap-3">
                      <Emote name="coin" className="size-11" />
                      <h3 className="min-w-0 break-words text-lg font-semibold text-cream">{acc.name}</h3>
                    </div>
                    <p className={`text-2xl font-bold ${balance < 0 ? 'text-tomato-lift' : 'text-cream'}`}>
                      ₹{balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <button
                      onClick={(e) => openForm(acc, e.currentTarget)}
                      className="mt-4 w-full px-4 py-2 bg-cream/10 hover:bg-cream/15 text-cream rounded-lg text-sm cursor-pointer border border-night-line"
                    >
                      Manage
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === "upi" && (
            <div className="max-h-[600px] overflow-y-auto pr-2">
              <PaymentProfilesSection userRef={userRef} profiles={profiles} accounts={accounts} onRefresh={fetchAccounts} />
            </div>
          )}
        </div>

        {isFormOpen && (
          <AccountForm
            initialData={editingAccount}
            userRef={userRef}
            returnFocus={returnFocusRef}
            onClose={closeForm}
            onSaved={() => formDone("Account saved.")}
            onDeleted={() => {
              // The button that opened the dialog goes away with the account.
              returnFocusRef.current = addButtonRef.current;
              formDone("Account deleted.");
            }}
          />
        )}
      </main>
    </div>
  );
}


function PaymentProfilesSection({ userRef, profiles, accounts, onRefresh }: { userRef: string, profiles: PaymentProfile[], accounts: Account[], onRefresh: () => void }) {
  const { getToken } = useAuth();
  const [isLinking, setIsLinking] = useState(false);
  const [provider, setProvider] = useState("gpay");
  const [profileName, setProfileName] = useState("");
  const [linkedAccount, setLinkedAccount] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkedAccount) return setError("Select an account to link to.");
    setError(null);

    try {
      await linkPaymentProfile(
        {
          user_ref: userRef,
          provider,
          profile_name: profileName || `${provider} default`,
          linked_account_name: linkedAccount,
        },
        (await getToken()) ?? "",
      );

      setIsLinking(false);
      setProfileName("");
      setLinkedAccount("");
      onRefresh();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="space-y-4">
      {profiles.map(p => (
        <div key={p.id} className="p-4 bg-night-raised border border-night-line rounded-2xl flex justify-between items-center hover:bg-cream/5 hover:border-cream/30 transition-all duration-300 shadow-lg">
          <div className="flex items-center gap-3">
            <Emote name="phone" className="size-11" />
            <div>
              <h3 className="text-cream font-medium capitalize">{p.provider}</h3>
              <p className="text-sm text-cream-soft">{p.profile_name}</p>
            </div>
          </div>
          <div className="text-right">
            <span className="text-xs text-cream-soft block mb-1">Linked to</span>
            <span className="px-2 py-1 bg-peri/20 text-peri-lift rounded text-xs border border-peri/40">
              {p.linked_account_name}
            </span>
          </div>
        </div>
      ))}

      {!isLinking ? (
        <button
          onClick={() => setIsLinking(true)}
          className="w-full p-4 border border-dashed border-night-line rounded-2xl text-cream-soft hover:text-cream hover:border-cream/30 hover:bg-cream/5 transition-all duration-300 flex items-center justify-center gap-2 cursor-pointer"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Link UPI / Payment App
        </button>
      ) : (
        <form onSubmit={handleLink} className="p-5 bg-night-raised border border-night-line rounded-2xl space-y-4 shadow-lg">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-cream-soft mb-1">Provider</label>
              <select
                value={provider}
                onChange={e => setProvider(e.target.value)}
                className="w-full px-3 py-2 bg-night border border-night-line rounded-lg text-cream focus:outline-none focus:border-mustard [&>option]:bg-night-raised [&>option]:text-cream"
              >
                <option value="gpay">Google Pay</option>
                <option value="phonepe">PhonePe</option>
                <option value="paytm">Paytm</option>
                <option value="cred">CRED</option>
                <option value="amazon_pay">Amazon Pay</option>
                <option value="bhim">BHIM</option>
                <option value="other">Other UPI</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-cream-soft mb-1">Profile Name</label>
              <input
                type="text"
                value={profileName}
                onChange={e => setProfileName(e.target.value)}
                placeholder="e.g. Personal GPay"
                className="w-full px-3 py-2 bg-night border border-night-line rounded-lg text-cream focus:outline-none focus:border-mustard"
              />
            </div>
            <div>
              <label className="block text-xs text-cream-soft mb-1">Link to Bank Account</label>
              <select
                required
                value={linkedAccount}
                onChange={e => setLinkedAccount(e.target.value)}
                className="w-full px-3 py-2 bg-night border border-night-line rounded-lg text-cream focus:outline-none focus:border-mustard [&>option]:bg-night-raised [&>option]:text-cream"
              >
                <option value="">Select Account...</option>
                {accounts.filter(a => a.account_type === "bank").map(a => (
                  <option key={a.id} value={a.name}>{a.name}</option>
                ))}
              </select>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-tomato-lift">{error}</p>}
          <div className="flex gap-3 justify-end">
            <button type="button" onClick={() => { setIsLinking(false); setError(null); }} className="px-4 py-2 bg-cream/10 hover:bg-cream/15 text-cream rounded-lg text-sm font-medium transition-colors cursor-pointer border border-night-line">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 bg-mustard hover:bg-mustard/90 text-ink rounded-lg text-sm font-medium transition-colors cursor-pointer">
              Link App
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function SetDefaultButton({ userRef, accountName, onSuccess }: { userRef: string; accountName: string; onSuccess: () => void }) {
  const { getToken } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSetDefault = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      await setDefaultAccount(userRef, accountName, (await getToken()) ?? "");
      onSuccess();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <button
        onClick={handleSetDefault}
        disabled={loading}
        className="px-5 py-2 bg-leaf/20 hover:bg-leaf/30 text-leaf-lift rounded-lg text-sm cursor-pointer border border-leaf/40 transition-colors disabled:opacity-50"
      >
        {loading ? "Setting..." : "Set as Default"}
      </button>
      {error && <p role="alert" className="mt-1 max-w-48 text-xs text-tomato-lift">{error}</p>}
    </div>
  );
}

function AccountCard({ account, userRef, onEdit, onRefresh }: { account: Account; userRef: string; onEdit: (opener: HTMLElement) => void; onRefresh: () => void }) {
  const { getToken } = useAuth();
  const [isAddingFunds, setIsAddingFunds] = useState(false);
  const [fundAmount, setFundAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const balance = account.balance / 100;
  const isNegative = balance < 0;

  const typeColors: Record<string, string> = {
    bank: "bg-peri/20 text-peri-lift border-peri/40",
    credit: "bg-tomato/15 text-tomato-lift border-tomato/35",
    cash: "bg-leaf/15 text-leaf-lift border-leaf/35",
  };

  const closeFunds = () => {
    setIsAddingFunds(false);
    setFundAmount("");
    setError(null);
  };

  const handleAddFunds = async (e: React.FormEvent) => {
    e.preventDefault();
    const paise = parseRupees(fundAmount);
    if (paise === null) return setError("Enter an amount above zero, like 500 or 1,234.50.");

    setSaving(true);
    setError(null);
    try {
      await addFunds(userRef, account.name, paise, (await getToken()) ?? "");
      closeFunds();
      onRefresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 bg-night-raised border border-night-line rounded-2xl hover:bg-cream/5 transition-all">
      <div className="flex justify-between items-start mb-3">
        <div className="flex min-w-0 items-center gap-3">
          <Emote name={accountEmote(account.account_type)} className="size-12" />
          <div className="min-w-0">
            <h3 className="break-words text-cream font-medium">{account.name}</h3>
            <span className={`inline-block px-2 py-0.5 rounded text-xs mt-1 border ${typeColors[account.account_type] || typeColors.bank}`}>
              {account.account_type}
            </span>
          </div>
        </div>
        {account.is_default && (
          <span className="px-2 py-0.5 bg-mustard/15 text-mustard rounded text-xs border border-mustard/35">
            Default
          </span>
        )}
      </div>
      <p className={`text-xl font-bold ${isNegative ? 'text-tomato-lift' : 'text-cream'}`}>
        ₹{balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </p>
      <div className="mt-3 flex flex-wrap items-start gap-2">
        {!account.is_default && (
          <SetDefaultButton userRef={userRef} accountName={account.name} onSuccess={onRefresh} />
        )}
        <button
          onClick={(e) => onEdit(e.currentTarget)}
          className="flex-1 px-3 py-2 bg-cream/10 hover:bg-cream/15 text-cream rounded-lg text-sm cursor-pointer border border-night-line transition-colors"
        >
          Edit
        </button>
        {account.account_type === "cash" && !isAddingFunds && (
          <button
            onClick={() => setIsAddingFunds(true)}
            className="px-3 py-2 bg-leaf/20 hover:bg-leaf/30 text-leaf-lift rounded-lg text-sm cursor-pointer border border-leaf/40 transition-colors"
          >
            Add Funds
          </button>
        )}
      </div>

      {isAddingFunds && (
        <form onSubmit={handleAddFunds} className="mt-4 p-3 bg-cream/5 rounded-lg border border-night-line">
          <label className="block text-xs text-cream-soft mb-1">
            Amount to Add (₹)
            <input
              type="text"
              inputMode="decimal"
              value={fundAmount}
              onChange={(e) => setFundAmount(e.target.value)}
              placeholder="0.00"
              className="mt-1 mb-2 w-full px-3 py-2 text-base bg-night border border-night-line rounded-lg text-cream focus:outline-none focus:border-mustard"
              autoFocus
            />
          </label>
          {error && <p role="alert" className="mb-2 text-xs text-tomato-lift">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="flex-1 px-3 py-1.5 bg-leaf/20 hover:bg-leaf/30 text-leaf-lift rounded-lg text-sm cursor-pointer border border-leaf/40 disabled:opacity-50">
              {saving ? "Adding..." : "Add"}
            </button>
            <button type="button" onClick={closeFunds} className="flex-1 px-3 py-1.5 bg-cream/10 hover:bg-cream/15 text-cream rounded-lg text-sm cursor-pointer border border-night-line">
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
