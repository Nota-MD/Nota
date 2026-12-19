import {
  generateUpdateKeyPair,
  publicKeyBase64FromPrivateKey,
  signUpdateBytes,
  verifyUpdateBytes,
} from "../tools/update-signing.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const pair = generateUpdateKeyPair();
assert(
  publicKeyBase64FromPrivateKey(pair.privateKey) === pair.publicKey,
  "generated public key does not match the private key",
);

const bytes = Buffer.from("signed macOS application archive");
const signature = signUpdateBytes(bytes, pair.privateKey);
assert(
  verifyUpdateBytes(bytes, signature, pair.publicKey),
  "a valid update signature was rejected",
);
assert(
  !verifyUpdateBytes(Buffer.from("modified archive"), signature, pair.publicKey),
  "a modified update archive passed signature verification",
);

console.log("Update signing: Ed25519 round-trip passed");
