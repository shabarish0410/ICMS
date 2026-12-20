/**
 * _shared/webauthn.ts
 *
 * Pure WebAuthn cryptographic helpers for ICMS Edge Functions.
 * Uses only the Web Crypto API (ES256 / alg: -7 / ECDSA P-256).
 */

export function encodeBase64url(buf: Uint8Array): string {
  let binary = "";
  for (const byte of buf) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

export function decodeBase64url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLen));
  const buf = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);
  return buf;
}

export function generateChallenge(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return encodeBase64url(bytes);
}

// ─── Minimal Deterministic CBOR Decoder (RFC 8949 subset for WebAuthn/COSE) ──

interface CborDecodeResult {
  value: unknown;
  nextOffset: number;
}

function readUint(
  data: Uint8Array,
  offset: number,
  additionalInfo: number,
): { num: number; nextOffset: number } {
  if (additionalInfo < 24) {
    return { num: additionalInfo, nextOffset: offset };
  }
  if (additionalInfo === 24) {
    if (offset + 1 > data.length) throw new Error("Truncated CBOR uint8");
    return { num: data[offset], nextOffset: offset + 1 };
  }
  if (additionalInfo === 25) {
    if (offset + 2 > data.length) throw new Error("Truncated CBOR uint16");
    return {
      num: (data[offset] << 8) | data[offset + 1],
      nextOffset: offset + 2,
    };
  }
  if (additionalInfo === 26) {
    if (offset + 4 > data.length) throw new Error("Truncated CBOR uint32");
    const val = new DataView(data.buffer, data.byteOffset + offset, 4).getUint32(
      0,
      false,
    );
    return { num: val, nextOffset: offset + 4 };
  }
  throw new Error("Unsupported CBOR integer encoding");
}

function decodeCborItem(data: Uint8Array, offset: number, depth = 0): CborDecodeResult {
  if (depth > 8) throw new Error("CBOR nesting too deep");
  if (offset >= data.length) throw new Error("Unexpected end of CBOR data");

  const initial = data[offset];
  const majorType = initial >> 5;
  const additionalInfo = initial & 0x1f;
  let cursor = offset + 1;

  if (majorType === 0) {
    const { num, nextOffset } = readUint(data, cursor, additionalInfo);
    return { value: num, nextOffset };
  }

  if (majorType === 1) {
    const { num, nextOffset } = readUint(data, cursor, additionalInfo);
    return { value: -1 - num, nextOffset };
  }

  if (majorType === 2) {
    const { num: len, nextOffset } = readUint(data, cursor, additionalInfo);
    if (nextOffset + len > data.length) throw new Error("Truncated CBOR bstr");
    return {
      value: data.slice(nextOffset, nextOffset + len),
      nextOffset: nextOffset + len,
    };
  }

  if (majorType === 3) {
    const { num: len, nextOffset } = readUint(data, cursor, additionalInfo);
    if (nextOffset + len > data.length) throw new Error("Truncated CBOR tstr");
    const text = new TextDecoder().decode(data.slice(nextOffset, nextOffset + len));
    return { value: text, nextOffset: nextOffset + len };
  }

  if (majorType === 4) {
    const { num: len, nextOffset } = readUint(data, cursor, additionalInfo);
    cursor = nextOffset;
    const arr: unknown[] = [];
    for (let i = 0; i < len; i++) {
      const item = decodeCborItem(data, cursor, depth + 1);
      arr.push(item.value);
      cursor = item.nextOffset;
    }
    return { value: arr, nextOffset: cursor };
  }

  if (majorType === 5) {
    const { num: pairCount, nextOffset } = readUint(data, cursor, additionalInfo);
    cursor = nextOffset;
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < pairCount; i++) {
      const keyRes = decodeCborItem(data, cursor, depth + 1);
      const valRes = decodeCborItem(data, keyRes.nextOffset, depth + 1);
      map.set(keyRes.value, valRes.value);
      cursor = valRes.nextOffset;
    }
    return { value: map, nextOffset: cursor };
  }

  if (majorType === 7) {
    if (additionalInfo === 20) return { value: false, nextOffset: cursor };
    if (additionalInfo === 21) return { value: true, nextOffset: cursor };
    if (additionalInfo === 22) return { value: null, nextOffset: cursor };
  }

  throw new Error(`Unsupported CBOR major type: ${majorType}`);
}

/**
 * Extract authData from a WebAuthn CBOR attestationObject.
 */
export function extractAuthDataFromAttestation(cbor: Uint8Array): Uint8Array {
  const decoded = decodeCborItem(cbor, 0);
  if (!(decoded.value instanceof Map)) {
    throw new Error("Invalid attestationObject CBOR map");
  }
  const authData = decoded.value.get("authData");
  if (!(authData instanceof Uint8Array)) {
    throw new Error("Missing authData in attestationObject");
  }
  return authData;
}

/**
 * Parse and strictly validate a COSE-encoded ES256 (kty=2, alg=-7, crv=1 / P-256) public key.
 */
export async function parseCoseKey(
  publicKeyCoseBase64url: string,
): Promise<CryptoKey> {
  const bytes = decodeBase64url(publicKeyCoseBase64url);
  const decoded = decodeCborItem(bytes, 0);
  if (!(decoded.value instanceof Map)) {
    throw new Error("Invalid COSE key structure");
  }

  const coseMap = decoded.value;
  if (coseMap.get(1) !== 2) {
    throw new Error("Unsupported COSE key type (expected EC2)");
  }
  if (coseMap.get(3) !== -7) {
    throw new Error("Unsupported COSE algorithm (expected ES256 / -7)");
  }
  if (coseMap.get(-1) !== 1) {
    throw new Error("Unsupported COSE curve (expected P-256 / 1)");
  }

  const x = coseMap.get(-2);
  const y = coseMap.get(-3);
  if (
    !(x instanceof Uint8Array) ||
    x.length !== 32 ||
    !(y instanceof Uint8Array) ||
    y.length !== 32
  ) {
    throw new Error("Invalid EC coordinates in COSE key");
  }

  const rawKey = new Uint8Array(65);
  rawKey[0] = 0x04;
  rawKey.set(x, 1);
  rawKey.set(y, 33);

  return crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
}

// ─── Authenticator Data Parsing ───────────────────────────────────────────────

export interface ParsedAuthData {
  rpIdHash: Uint8Array;
  flags: number;
  signCount: number;
  credentialId?: Uint8Array;
  credentialPublicKey?: Uint8Array;
}

export function parseAuthData(authData: Uint8Array): ParsedAuthData {
  if (authData.length < 37) {
    throw new Error("Truncated authenticatorData");
  }

  const rpIdHash = authData.slice(0, 32);
  const flags = authData[32];
  const signCount = new DataView(
    authData.buffer,
    authData.byteOffset + 33,
    4,
  ).getUint32(0, false);

  let credentialId: Uint8Array | undefined;
  let credentialPublicKey: Uint8Array | undefined;

  const AT_FLAG = 0x40;
  if (flags & AT_FLAG) {
    if (authData.length < 55) {
      throw new Error("Truncated attested credential data");
    }
    const credIdLen = new DataView(
      authData.buffer,
      authData.byteOffset + 53,
      2,
    ).getUint16(0, false);
    if (credIdLen === 0 || authData.length < 55 + credIdLen) {
      throw new Error("Invalid credentialId length in authenticatorData");
    }
    credentialId = authData.slice(55, 55 + credIdLen);
    credentialPublicKey = authData.slice(55 + credIdLen);
    if (credentialPublicKey.length === 0) {
      throw new Error("Missing credentialPublicKey in authenticatorData");
    }
  }

  return { rpIdHash, flags, signCount, credentialId, credentialPublicKey };
}

// ─── Signature Verification ───────────────────────────────────────────────────

function parseEcdsaSignature(signature: Uint8Array): Uint8Array {
  if (signature.length === 64) {
    return signature;
  }
  if (signature.length < 8 || signature[0] !== 0x30) {
    throw new Error("Signature is not a valid DER SEQUENCE");
  }

  let seqLen = signature[1];
  let offset = 2;
  if (seqLen & 0x80) {
    const lenBytes = seqLen & 0x7f;
    if (lenBytes === 0 || lenBytes > 2 || offset + lenBytes > signature.length) {
      throw new Error("Invalid DER sequence length");
    }
    seqLen = 0;
    for (let i = 0; i < lenBytes; i++) {
      seqLen = (seqLen << 8) | signature[offset++];
    }
  }
  if (offset + seqLen !== signature.length) {
    throw new Error("DER sequence length mismatch");
  }

  if (offset + 2 > signature.length || signature[offset++] !== 0x02) {
    throw new Error("Expected INTEGER for r");
  }
  const rLen = signature[offset++];
  if (rLen === 0 || offset + rLen > signature.length) {
    throw new Error("Invalid DER INTEGER length for r");
  }
  const rBytes = signature.slice(offset, offset + rLen);
  offset += rLen;

  if (offset + 2 > signature.length || signature[offset++] !== 0x02) {
    throw new Error("Expected INTEGER for s");
  }
  const sLen = signature[offset++];
  if (sLen === 0 || offset + sLen !== signature.length) {
    throw new Error("Invalid DER INTEGER length for s");
  }
  const sBytes = signature.slice(offset, offset + sLen);

  const formatComponent = (comp: Uint8Array): Uint8Array => {
    let trimmed = comp;
    while (trimmed.length > 0 && trimmed[0] === 0) {
      trimmed = trimmed.slice(1);
    }
    if (trimmed.length === 0 || trimmed.length > 32) {
      throw new Error("ECDSA signature component out of range for P-256");
    }
    const out = new Uint8Array(32);
    out.set(trimmed, 32 - trimmed.length);
    return out;
  };

  const r32 = formatComponent(rBytes);
  const s32 = formatComponent(sBytes);

  const rawSig = new Uint8Array(64);
  rawSig.set(r32, 0);
  rawSig.set(s32, 32);
  return rawSig;
}

export async function verifyAssertionSignature(
  publicKey: CryptoKey,
  signature: Uint8Array,
  authenticatorData: Uint8Array,
  clientDataJSON: Uint8Array,
): Promise<{ valid: boolean; debug: Record<string, unknown> }> {
  let sigToVerify: Uint8Array;
  let sigError = "";
  try {
    sigToVerify = parseEcdsaSignature(signature);
  } catch (e: unknown) {
    sigError = e instanceof Error ? e.message : "Invalid signature format";
    return {
      valid: false,
      debug: {
        signatureFormat: "invalid",
        originalSignatureLength: signature.length,
        sigParseError: sigError,
      },
    };
  }

  const clientDataHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", clientDataJSON),
  );
  const signedData = new Uint8Array(
    authenticatorData.length + clientDataHash.length,
  );
  signedData.set(authenticatorData, 0);
  signedData.set(clientDataHash, authenticatorData.length);

  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      sigToVerify,
      signedData,
    );
  } catch {
    valid = false;
  }

  return {
    valid,
    debug: {
      signatureFormat: "P1363",
      originalSignatureLength: signature.length,
      parsedSignatureLength: sigToVerify.length,
      sigParseError: sigError,
    },
  };
}

export async function verifyRpIdHash(
  rpIdHash: Uint8Array,
  expectedRpId: string,
): Promise<boolean> {
  const expected = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(expectedRpId),
    ),
  );
  if (rpIdHash.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= rpIdHash[i] ^ expected[i];
  }
  return diff === 0;
}
