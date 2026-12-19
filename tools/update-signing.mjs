import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from "node:crypto";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function rawEd25519PublicKey(publicKey) {
  const der = publicKey.export({ type: "spki", format: "der" });
  const raw = der.subarray(der.length - 32);
  if (raw.length !== 32) {
    throw new Error("Ed25519 public key must contain 32 raw bytes");
  }
  return raw;
}

export function publicKeyBase64(publicKey) {
  return rawEd25519PublicKey(publicKey).toString("base64");
}

export function publicKeyBase64FromPrivateKey(privateKeyPem) {
  const privateKey = createPrivateKey(privateKeyPem);
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error("Update signing key must be Ed25519");
  }
  return publicKeyBase64(createPublicKey(privateKey));
}

export function generateUpdateKeyPair() {
  const pair = generateKeyPairSync("ed25519");
  return {
    publicKey: publicKeyBase64(pair.publicKey),
    privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

export function signUpdateBytes(bytes, privateKeyPem) {
  const privateKey = createPrivateKey(privateKeyPem);
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error("Update signing key must be Ed25519");
  }
  return sign(null, bytes, privateKey).toString("base64");
}

export function verifyUpdateBytes(bytes, signatureBase64, publicKeyB64) {
  const raw = Buffer.from(publicKeyB64, "base64");
  if (raw.length !== 32) return false;
  const signature = Buffer.from(signatureBase64, "base64");
  if (signature.length !== 64) return false;
  const publicKey = createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
    format: "der",
    type: "spki",
  });
  return verify(null, bytes, publicKey, signature);
}
