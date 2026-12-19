use base64::Engine as _;
use ed25519_dalek::{Signature, VerifyingKey};

use crate::error::{NotaError, Result};

const PUBLIC_KEY_BYTES: usize = 32;
const SIGNATURE_BYTES: usize = 64;

fn decode_public_key(encoded: &str) -> Result<VerifyingKey> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded.trim().as_bytes())
        .map_err(|error| NotaError::other(format!("Invalid update public key encoding: {error}")))?;
    let raw: [u8; PUBLIC_KEY_BYTES] = bytes.try_into().map_err(|_| {
        NotaError::other(format!(
            "Update public key must contain {PUBLIC_KEY_BYTES} bytes"
        ))
    })?;
    VerifyingKey::from_bytes(&raw)
        .map_err(|error| NotaError::other(format!("Invalid update public key: {error}")))
}

pub(crate) fn configured() -> bool {
    crate::distribution_profile::APP_UPDATE_PUBLIC_KEY
        .and_then(|value| decode_public_key(value).ok())
        .is_some()
}

pub(crate) fn verify(bytes: &[u8], signature: Option<&str>) -> Result<()> {
    let key = crate::distribution_profile::APP_UPDATE_PUBLIC_KEY.ok_or_else(|| {
        NotaError::other("This build does not contain an application update signing key")
    })?;
    verify_with_key(bytes, signature, key)
}

fn verify_with_key(bytes: &[u8], signature: Option<&str>, public_key: &str) -> Result<()> {
    let signature = signature
        .ok_or_else(|| NotaError::other("The update package is not signed"))?
        .trim();
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(signature.as_bytes())
        .map_err(|error| {
            NotaError::other(format!("Invalid update signature encoding: {error}"))
        })?;
    let raw: [u8; SIGNATURE_BYTES] = decoded.try_into().map_err(|_| {
        NotaError::other(format!(
            "Update signature must contain {SIGNATURE_BYTES} bytes"
        ))
    })?;
    let key = decode_public_key(public_key)?;
    key.verify_strict(bytes, &Signature::from_bytes(&raw))
        .map_err(|_| {
            NotaError::other(
                "Update signature verification failed; the package did not come from the configured signer",
            )
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    fn test_pair() -> (SigningKey, String) {
        let key = SigningKey::from_bytes(&[7u8; 32]);
        let public = base64::engine::general_purpose::STANDARD.encode(key.verifying_key().to_bytes());
        (key, public)
    }

    fn signature(key: &SigningKey, bytes: &[u8]) -> String {
        base64::engine::general_purpose::STANDARD.encode(key.sign(bytes).to_bytes())
    }

    #[test]
    fn verifies_exact_update_bytes() {
        let (key, public) = test_pair();
        let bytes = b"app update archive";
        let signed = signature(&key, bytes);
        verify_with_key(bytes, Some(&signed), &public).unwrap();
    }

    #[test]
    fn rejects_modified_or_unsigned_updates() {
        let (key, public) = test_pair();
        let signed = signature(&key, b"original");
        assert!(verify_with_key(b"changed", Some(&signed), &public).is_err());
        assert!(verify_with_key(b"original", None, &public).is_err());
    }
}
