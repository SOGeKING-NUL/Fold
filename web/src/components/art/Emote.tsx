import type { ComponentType, CSSProperties } from "react";
import type { ItemId } from "../landing/items";
import { BankCard, Book, Coin, Mic, Phone, Sprite } from "./index";
import type { P } from "./kit";

const OBJECTS = { phone: Phone, mic: Mic, coin: Coin, card: BankCard, book: Book } satisfies Record<string, ComponentType<P>>;

export type EmoteName = ItemId | keyof typeof OBJECTS;

// The painted pieces have no sticker edge of their own, and their navy outline vanishes on night.
const EDGE = ["1px 0", "-1px 0", "0 1px", "0 -1px"].map((by) => `drop-shadow(${by} 0 var(--cream))`).join(" ");
const PAINTED = new Set<EmoteName>(["chai", "auto", "shoe"]);

/** A landing page object as a small sticker in the app. Decoration only: always put a name next to it. */
export function Emote({ name, className = "" }: { name: EmoteName; className?: string }) {
  const style = { "--sticker": "var(--cream)", filter: PAINTED.has(name) ? EDGE : undefined } as CSSProperties;
  const box = `shrink-0 select-none ${className}`;
  if (name in OBJECTS) {
    const Art = OBJECTS[name as keyof typeof OBJECTS];
    return <Art className={box} style={style} />;
  }
  return <Sprite name={name as ItemId} className={box} style={style} />;
}

const BY_CATEGORY: Record<string, EmoteName> = {
  food: "samosa",
  travel: "auto",
  shopping: "shoe",
  entertainment: "ticket",
  healthcare: "medicine",
  education: "book",
  utilities: "bulb",
  emi: "card",
  investment: "coin",
  friends: "chai",
};
const BY_ACCOUNT: Record<string, EmoteName> = { bank: "book", credit: "card", cash: "coin" };

export const categoryEmote = (key: string | null | undefined): EmoteName => BY_CATEGORY[key?.toLowerCase().trim() ?? ""] ?? "coin";
export const accountEmote = (type: string): EmoteName => BY_ACCOUNT[type] ?? "coin";
