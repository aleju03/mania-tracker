import { useCallback, useEffect, useState, type RefObject } from "react";
import { useLingui } from "@lingui/react/macro";

import { track } from "../../lib/analytics";
import { KofiNameSteps } from "./KofiNameSteps";
import {
  hasOpenWalletTransfer,
  methodSellsPlan,
  PaymentMarks,
  SupportCheckout,
  SupportMethodSteps,
  useMethodLabels,
  useSupportMethods,
  type SupportMethod,
  type SupportPlan,
} from "./SupportCheckout";
import { SupportDaysPreview } from "./SupportDaysPreview";
import { SupportWindow, useKeptOpen } from "./SupportWindow";

/* Paying on /support: a card at the top of the page picks the plan and the
   method, and the checkout itself opens in a window over the page. */

/* Whether this page load is someone coming back to pay: from osu!'s or
   Patreon's sign-in, or by a link straight to the checkout. */
export function comesBackToPay(location: Pick<Location, "hash" | "search">): boolean {
  if (location.hash === "#checkout") return true;
  const search = new URLSearchParams(location.search);
  return search.has("patreon") || search.has("lava") || search.has("crypto");
}

/** The plan, the method and whether the payment window is open, shared by the card, the phone bar and the window. */
export function useSupportPay() {
  const { methods: offered, initial, returning } = useSupportMethods();
  const [pickedPlan, setPickedPlan] = useState<SupportPlan | null>(null);
  const [pickedMethod, setPickedMethod] = useState<SupportMethod | null>(null);
  // The one-time amount: the calculator's, and what the crypto panel pays.
  const [amount, setAmount] = useState("4");
  const [open, setOpen] = useState(false);
  // a crypto transfer opened earlier that is still waiting for its payment
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (comesBackToPay(window.location)) setOpen(true);
    setWaiting(hasOpenWalletTransfer());
  }, []);

  const start = initial === null ? null : waiting && !returning && offered.includes("crypto") ? "crypto" : initial;
  // crypto first (a transfer still open, or the visitor's country): it is paid once
  const plan = pickedPlan ?? (start === "crypto" ? "once" : "monthly");
  // only the methods that sell the picked plan; the visitor's pick, then the one to start on, then the first
  const methods = offered.filter((method) => methodSellsPlan(method, plan));
  const method = pickedMethod && methods.includes(pickedMethod)
    ? pickedMethod
    : start === null ? null
    : methods.includes(start) ? start : (methods[0] ?? null);
  const close = useCallback(() => setOpen(false), []);
  const show = useCallback(() => setOpen(true), []);
  /* Mounted from the first time it opens, and before that for a transfer that
     is waiting, so the page asks about it with the window closed. */
  const mounted = useKeptOpen(open || (waiting && method === "crypto"));
  return { plan, setPlan: setPickedPlan, methods, method, setMethod: setPickedMethod, amount, setAmount, open, show, close, mounted };
}
export type SupportPay = ReturnType<typeof useSupportPay>;

export function SupportPayCard({ pay, cardRef }: { pay: SupportPay; cardRef: RefObject<HTMLDivElement | null> }) {
  const { t } = useLingui();
  const labels = useMethodLabels();
  const monthly = pay.plan === "monthly";
  const plans: { id: SupportPlan; label: string }[] = [
    { id: "monthly", label: t`Monthly` },
    { id: "once", label: t`One-time` },
  ];
  const lines = monthly
    ? [t`Everything on this page`, t`Your rank goes up every month`, t`An extra gift code every third month`, t`If you cancel, your look stays but you can't change it`]
    : [t`Everything on this page`, t`Every payment adds more time`, t`Once a paid month ends, your look stays but you can't change it`];
  const name = pay.method ? labels[pay.method].name : null;
  return (
    <div ref={cardRef} id="checkout" className="scroll-mt-[84px] rounded-2xl bg-osu-b4 p-5">
      <div role="radiogroup" aria-label={t`How to support`} className="grid grid-cols-2 gap-1 rounded-full bg-osu-b6/60 p-1">
        {plans.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={pay.plan === id}
            onClick={() => {
              pay.setPlan(id);
              track(`support_plan_${id}`);
            }}
            className={`h-9 cursor-pointer rounded-full text-[14px] font-bold ${pay.plan === id ? "bg-osu-b2 text-white" : "text-osu-f1 hover:text-white"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-5 flex items-baseline gap-2">
        <span className="text-[46px] font-black leading-none text-white">$4</span>
        {monthly ? null : <span className="text-[15px] text-osu-l2">{t`for a month, or any amount`}</span>}
      </p>
      <ul className="mt-4 min-h-[120px] space-y-2 text-[14px] leading-snug text-osu-l2">
        {lines.map((line) => (
          <li key={line} className="flex gap-2.5">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-4 w-4 shrink-0 text-osu-pink" aria-hidden="true"><path d="M3.500 8.500l3 3 6-7" /></svg>
            {line}
          </li>
        ))}
      </ul>
      {/* a choice only when there is one to make */}
      {pay.methods.length > 1 ? (
        <div role="radiogroup" aria-label={t`How to pay`} className="mt-4 grid auto-cols-fr grid-flow-col gap-1">
          {pay.methods.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={pay.method === id}
              onClick={() => {
                pay.setMethod(id);
                track(`support_method_${id}`);
              }}
              className={`h-[58px] cursor-pointer rounded-lg px-1 text-center ${pay.method === id ? "bg-osu-b2 text-white" : "text-osu-l2 hover:bg-white/[0.05] hover:text-white"}`}
            >
              <span className="block text-[13px] font-bold">{labels[id].name}</span>
              <PaymentMarks marks={labels[id].marks} label={labels[id].detail} className="mt-1 h-3.5 gap-1.5" />
            </button>
          ))}
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => {
          track("support_open");
          pay.show();
        }}
        className="mt-4 h-12 w-full cursor-pointer rounded-full bg-osu-pink text-[15px] font-bold text-white hover:brightness-110"
      >
        {name ? t`Continue with ${name}` : t`Continue`}
      </button>
      {monthly ? null : <p className="mt-3 text-center text-[13px] text-osu-f1">{t`One payment that doesn't renew.`}</p>}
    </div>
  );
}

/** The checkout, over the page. */
export function SupportPayWindow({ pay }: { pay: SupportPay }) {
  const { t } = useLingui();
  const { plan, method } = pay;
  return (
    <SupportWindow open={pay.open} onClose={pay.close} keep={pay.mounted} title={t`Support`} width="max-w-[460px]">
      <SupportCheckout
        plan={plan}
        onPlan={pay.setPlan}
        methods={pay.methods}
        method={method}
        onMethod={pay.setMethod}
        amount={pay.amount}
        onAmount={pay.setAmount}
        steps={method ? <SupportMethodSteps method={method} plan={plan} /> : <KofiNameSteps plan={plan} />}
      />
      {plan === "once" ? (
        <SupportDaysPreview raw={pay.amount} onRaw={pay.setAmount} />
      ) : (
        <p className="px-4 pt-3.5 text-[12px] leading-relaxed text-osu-f1">
          {method === "google"
            ? t`In Google's checkout, pick a monthly amount. You can cancel any time from your Google account.`
            : method === "lava"
              ? t`lava.top's Supporter membership renews by itself. You can cancel any time on lava.top.`
              : method === "patreon"
                ? t`Patreon's Supporter tier renews by itself. You can cancel any time on Patreon.`
                : t`Ko-fi's monthly payment renews by itself. You can cancel any time on Ko-fi.`}
        </p>
      )}
    </SupportWindow>
  );
}

/** On phones the way to pay floats at the bottom while the card is off screen. */
export function SupportPayBar({ pay, cardRef }: { pay: SupportPay; cardRef: RefObject<HTMLDivElement | null> }) {
  const { t } = useLingui();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    // the strip the button floats in doesn't count: a card only reaching that far is still to come
    const observer = new IntersectionObserver(([entry]) => setShown(!entry.isIntersecting), { rootMargin: "0px 0px -80px 0px" });
    observer.observe(card);
    return () => observer.disconnect();
  }, [cardRef]);
  // room under the site's footer, so the button never covers its links
  useEffect(() => {
    const room = "max-lg:pb-[76px]";
    document.body.classList.add(room);
    return () => document.body.classList.remove(room);
  }, []);
  return (
    <div inert={!shown} className={`pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[max(1rem,env(safe-area-inset-bottom))] transition-transform lg:hidden ${shown ? "" : "translate-y-[140%]"}`}>
      <button
        type="button"
        onClick={() => {
          track("support_open");
          pay.show();
        }}
        className="pointer-events-auto h-12 cursor-pointer rounded-full bg-osu-pink px-7 text-[15px] font-bold text-white shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
      >
        {t`Become a supporter`}
      </button>
    </div>
  );
}
