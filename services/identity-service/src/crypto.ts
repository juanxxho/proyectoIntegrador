import crypto from "node:crypto";
import { exportJWK, generateKeyPair, importPKCS8, importSPKI, SignJWT, type CryptoKey, type JWK } from "jose";
import type { AuthUser } from "@ifn/shared";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

function scryptDerive(plain: string, salt: string, options: crypto.ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(plain, salt, KEY_LEN, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(plain: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptDerive(plain, salt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nStr, rStr, pStr, salt, expectedHex] = parts;
  if (!nStr || !rStr || !pStr || !salt || !expectedHex) return false;

  const derived = await scryptDerive(plain, salt, {
    N: Number(nStr),
    r: Number(rStr),
    p: Number(pStr),
  });

  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

// Precomputed dummy hash to equalize timing when email does not exist
export const DUMMY_PASSWORD_HASH =
  "scrypt$16384$8$1$00000000000000000000000000000000$" + "00".repeat(64);

export function generateOpaqueRefreshToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(48).toString("base64url");
  const hash = hashToken(raw);
  return { raw, hash };
}

export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export interface SigningKeyMaterial {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicJwk: JWK;
  kid: string;
}

export async function loadOrCreateEd25519Keys(
  privatePemB64?: string,
  publicPemB64?: string
): Promise<SigningKeyMaterial> {
  let privateKey: CryptoKey;
  let publicKey: CryptoKey;

  if (privatePemB64 && publicPemB64) {
    const privPem = Buffer.from(privatePemB64, "base64").toString("utf8");
    const pubPem = Buffer.from(publicPemB64, "base64").toString("utf8");
    privateKey = await importPKCS8(privPem, "EdDSA");
    publicKey = await importSPKI(pubPem, "EdDSA");
  } else {
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    publicKey = pair.publicKey;
  }

  const publicJwk = await exportJWK(publicKey);
  const kid = crypto
    .createHash("sha256")
    .update(JSON.stringify(publicJwk))
    .digest("hex")
    .slice(0, 16);

  publicJwk.kid = kid;
  publicJwk.alg = "EdDSA";
  publicJwk.use = "sig";

  return { privateKey, publicKey, publicJwk, kid };
}

export async function signAccessToken(
  user: AuthUser,
  keys: SigningKeyMaterial,
  issuer: string,
  audience: string,
  ttl: string
): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.name,
    role: user.role,
    idIdeam: user.idIdeam,
  })
    .setProtectedHeader({ alg: "EdDSA", kid: keys.kid })
    .setSubject(user.sub)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(keys.privateKey);
}
