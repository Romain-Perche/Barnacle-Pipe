"use client";
// Moves a sending campaign on while its sender has its page open (SF-157, as SF-128's PastFetchRunner): one part,
// refresh the report, then the next part 1 second later or after the wait the part answered; ends on `stop` or a failed
// action. Renders nothing. Closing the page ends the loop; the 15-minute check carries the campaign on (FR-009).
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { runCampaignPartAction } from "./actions";

export function CampaignSendRunner({ id }: { id: number }) {
  const router = useRouter();
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (cancelled) return;
      let r;
      try {
        r = await runCampaignPartAction(id);
      } catch {
        if (!cancelled) router.refresh();
        return;
      }
      if (cancelled) return;
      router.refresh();
      if (r.next === "stop") return;
      timer = setTimeout(tick, (r.next === "wait" ? (r.seconds ?? 1) : 1) * 1000);
    };
    timer = setTimeout(tick, 1000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, router]);
  return null;
}
