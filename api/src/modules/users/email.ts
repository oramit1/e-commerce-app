/** Emails are stored trimmed and lowercase so `Or@X.com ` and `or@x.com` are the same user (edge case A6). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
