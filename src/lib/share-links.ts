export type ShareVia = "gmail" | "mail" | "discord";

type ShareLink = { via: ShareVia; emails: string[]; subject: string; body: string };

function encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function buildShareUrl({ via, emails, subject, body }: ShareLink): string {
  if (via === "discord") return "discord://";
  if (emails.length === 0) throw new Error("Choose at least one recipient.");
  if (via === "gmail") {
    return `https://mail.google.com/mail/?view=cm&fs=1&to=${encode(emails.join(","))}&su=${encode(subject)}&body=${encode(body)}`;
  }

  // Keep only address delimiters literal and use CRLF for RFC 6068 body line breaks.
  const recipients = emails.map((email) => encode(email).replace(/%40/g, "@")).join(",");
  return `mailto:${recipients}?subject=${encode(subject)}&body=${encode(body.replace(/\r\n|\r|\n/g, "\r\n"))}`;
}
