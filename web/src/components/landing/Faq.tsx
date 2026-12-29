const QUESTIONS = [
  ["What can I send it?", "Text, a voice note, a UPI screenshot or a photo of a bill."],
  ["Does it really get Hinglish?", "Yes. “Bees rupay ka chai piya” becomes ₹20, food, cash. Hindi number words work too."],
  ["Which payment apps does it know?", "GPay, PhonePe, Paytm, BHIM, CRED, Amazon Pay and more. Link each one to a bank account once."],
  ["What if it gets one wrong?", "Edit it, move it to another category or delete it. The account balance corrects itself."],
  ["Can I take my data out?", "Yes, download your transactions as a CSV whenever you like."],
  ["Is this fold.money?", "No. This Fold is an independent project and has nothing to do with fold.money."],
];

export function Faq() {
  return (
    <section id="faq" className="mx-auto w-full max-w-3xl px-5 py-[clamp(72px,12svh,140px)] text-tone-fg">
      <h2 className="display text-[clamp(3rem,9vw,6rem)]">Sawaal?</h2>
      <div className="mt-10 border-t-[3px] border-current">
        {QUESTIONS.map(([question, answer]) => (
          // Height eases open where the browser can animate ::details-content, and just opens where it cannot.
          <details
            key={question}
            className="group border-b-2 border-current/20 [interpolate-size:allow-keywords] [&::details-content]:h-0 [&::details-content]:overflow-clip [&::details-content]:transition-[height,content-visibility] [&::details-content]:duration-300 [&::details-content]:ease-[var(--ease-out)] [&::details-content]:[transition-behavior:allow-discrete] [&[open]::details-content]:h-auto motion-reduce:[&::details-content]:transition-none"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-[clamp(1.3rem,2.6vw,1.75rem)] font-bold leading-snug [&::-webkit-details-marker]:hidden">
              {question}
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-[3px] border-current text-2xl leading-none transition-transform duration-200 ease-[var(--ease-squash)] group-open:rotate-45 motion-reduce:transition-none">
                +
              </span>
            </summary>
            <p className="max-w-2xl pb-7 text-[clamp(1.1rem,1.8vw,1.3rem)] leading-relaxed">{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
