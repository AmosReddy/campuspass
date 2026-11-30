/**
 * Signed QR ticket tokens (server-only: needs the secret — never import this from the web app).
 *
 * The QR code contains a compact JWT signed with HMAC-SHA256. Anyone can READ it, but nobody can
 * CHANGE or FORGE it without the secret, so the scanner can trust what it says.
 *   jti = unique ticket id (changes if a registration is re-confirmed → old QR codes stop working)
 *   eid = event id, rid = registration id
 */
import { SignJWT, jwtVerify, errors as joseErrors } from "jose";

const ISSUER = "campuspass";
const TYP = "ticket";

export interface TicketClaims {
  jti: string;
  eventId: string;
  registrationId: string;
}

function key(secret: string): Uint8Array {
  if (secret.length < 32) throw new Error("Ticket signing secret must be at least 32 characters");
  return new TextEncoder().encode(secret);
}

export async function signTicketToken(claims: TicketClaims, secret: string, issuedAt: Date): Promise<string> {
  return new SignJWT({ eid: claims.eventId, rid: claims.registrationId })
    .setProtectedHeader({ alg: "HS256", typ: TYP })
    .setIssuer(ISSUER)
    .setJti(claims.jti)
    // fixed iat (the ticket's issue time) → the same ticket always produces the same QR code
    .setIssuedAt(Math.floor(issuedAt.getTime() / 1000))
    .sign(key(secret));
}

/** Returns the claims, or null when the token is malformed, tampered with or signed with another key. */
export async function verifyTicketToken(token: string, secret: string): Promise<TicketClaims | null> {
  try {
    const { payload, protectedHeader } = await jwtVerify(token, key(secret), {
      issuer: ISSUER,
      algorithms: ["HS256"],
      typ: TYP,
    });
    if (protectedHeader.typ !== TYP) return null;
    const { jti, eid, rid } = payload as { jti?: unknown; eid?: unknown; rid?: unknown };
    if (typeof jti !== "string" || typeof eid !== "string" || typeof rid !== "string") return null;
    return { jti, eventId: eid, registrationId: rid };
  } catch (err) {
    if (err instanceof joseErrors.JOSEError) return null;
    throw err;
  }
}
