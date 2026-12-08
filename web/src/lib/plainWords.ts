/**
 * Everyday words for the technical names bots write into a plan ("Transactional email service for the
 * contact form" becomes "Email sending for the contact form"). The owner sees the plain words; the
 * original stays on hover.
 */
import { tr } from "@/lib/i18n";

const PLAIN: [RegExp, string][] = [
  [/transactional e-?mails?|\bSMTP\b|e-?mail (delivery|provider|service|api|sending service)|\b(resend|sendgrid|mailgun|postmark)\b/i, "Email sending"],
  [/payment (gateway|provider|processor|service)|\b(stripe|paypal|toss ?payments)\b/i, "Online payments"],
  [/\bsms\b|text messag(e|ing) (service|provider|gateway)|\btwilio\b/i, "Text messages"],
  [/\b(oauth|sso|single sign-on|auth(entication)? (provider|service))\b/i, "Sign-in"],
  [/\b(google analytics|web analytics|analytics (service|tool))\b|\bplausible\b/i, "Visitor stats"],
  [/\b(cdn|object storage|blob storage|s3|cloud storage|file storage (service)?)\b/i, "Photo and file storage"],
  [/\b(re)?captcha\b|\bhcaptcha\b|\bturnstile\b|spam protection service/i, "Spam protection"],
  [/\bwebhooks?\b/i, "Updates sent to your other apps"],
  [/\b(google maps|maps? (api|embed|service)|geocoding)\b/i, "Map"],
  [/\b(google calendar|calendar (sync|api|integration)|ical)\b/i, "Calendar link"],
  [/\b(instagram|facebook|social media) (api|feed|embed|integration)\b/i, "Social media feed"],
];

/** The plain name of an outside service, keeping what it's for ("for the contact form"). Called while rendering (tr). */
export function plainService(text: string): string {
  const name = text.replace(/\s*\(.*\)\s*$/, "").trim();
  const rule = PLAIN.find(([pattern]) => pattern.test(name));
  if (!rule) return name;
  const purpose = name.match(/\b(for|to|on)\b\s+.+$/i)?.[0];
  return purpose ? `${tr(rule[1])} ${purpose}` : tr(rule[1]);
}
