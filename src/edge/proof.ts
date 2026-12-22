const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

async function importSigningKey(secret: string) {
  if (!/^[a-f\d]{64}$/.test(secret)) throw new Error("Invalid Edge secret");
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256",
    },
    false,
    ["sign", "verify"],
  );
}
async function encodeSignedMessage(request: Request, body: Uint8Array, ip: string, timestamp: string) {
  const url = new URL(request.url);
  const digest = hex(await crypto.subtle.digest("SHA-256", new Uint8Array(body)));
  return encoder.encode(
    JSON.stringify(["v1", timestamp, ip, request.method, url.pathname, url.search, digest]),
  );
}

/** Creates proof headers after the edge adapter has checked the client IP against its allowlist. */
export async function signProof(request: Request, body: Uint8Array, ip: string, secret: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = hex(
    await crypto.subtle.sign(
      "HMAC",
      await importSigningKey(secret),
      await encodeSignedMessage(request, body, ip, timestamp),
    ),
  );
  return {
    "x-storyblok-edge-ip": ip,
    "x-storyblok-edge-timestamp": timestamp,
    "x-storyblok-edge-signature": signature,
  };
}

/** Checks the signed IP, timestamp and request using the original body bytes. */
export async function verifyProof(
  request: Request,
  body: Uint8Array,
  secret: string,
  allowedIps: readonly string[],
) {
  const ip = request.headers.get("x-storyblok-edge-ip") ?? "";
  const timestamp = request.headers.get("x-storyblok-edge-timestamp") ?? "";
  const signature = request.headers.get("x-storyblok-edge-signature") ?? "";
  const age = Date.now() / 1000 - Number(timestamp);
  if (
    !allowedIps.includes(ip) ||
    !/^\d+$/.test(timestamp) ||
    age > 60 ||
    age < -5 ||
    !/^[a-f\d]{64}$/.test(signature)
  )
    return false;
  return crypto.subtle.verify(
    "HMAC",
    await importSigningKey(secret),
    Uint8Array.from(signature.match(/../g)!, (s) => parseInt(s, 16)),
    await encodeSignedMessage(request, body, ip, timestamp),
  );
}
