// „Anrufen“ beside the customer's phone number (today: #phoneCallBtn, at the main contact's number
// only): a tel: link with the number as dialled (shared/lib/phone.ts). Without a callable number
// there is nothing to show.
import { Phone } from "lucide-react";
import { useOfferField } from "../../offer/index.js";
import { Button } from "../../../shared/ui/index.js";
import { telHref } from "../../../shared/lib/phone.js";

export function CallLink({ section, name }: { section: string; name: string }) {
  const phone = useOfferField<string>(section, name) ?? "";
  const href = telHref(phone);
  if (!href) return null;
  return (
    <Button asChild variant="secondary" className="shrink-0 px-3">
      <a href={href} aria-label={`Kunde anrufen: ${phone.trim()}`} data-testid="kd-call"><Phone aria-hidden />Anrufen</a>
    </Button>
  );
}
