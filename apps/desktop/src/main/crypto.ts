import nacl from 'tweetnacl';

function b64ToU8(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, 'base64'));
}

function u8ToB64(b: Uint8Array): string {
  return Buffer.from(b).toString('base64');
}

export function generateKeyPair(): { publicKeyBase64: string; secretKey: Uint8Array } {
  const kp = nacl.box.keyPair();
  return { publicKeyBase64: u8ToB64(kp.publicKey), secretKey: kp.secretKey };
}

// Called when we receive HandshakeInit from mobile.
// Returns the desktop's ephemeral public key and the derived session key.
// Session key = SHA-512(DH_ephemeral ∥ DH_identity)[0:32]
// - DH_ephemeral  = X25519(desktop_ephemeral_private,  mobile_ephemeral_public)  — forward secrecy
// - DH_identity   = X25519(desktop_identity_private,   mobile_ephemeral_public)  — workstation auth
export function processHandshakeInit(
  identitySecretKey: Uint8Array,
  mobileEphemeralPubBase64: string,
): { ephemeralPublicKeyBase64: string; sessionKey: Uint8Array } {
  const mobileEphemeralPub = b64ToU8(mobileEphemeralPubBase64);
  const ephemeral = nacl.box.keyPair();

  const dh1 = nacl.scalarMult(ephemeral.secretKey, mobileEphemeralPub);
  const dh2 = nacl.scalarMult(identitySecretKey, mobileEphemeralPub);

  const material = new Uint8Array(64);
  material.set(dh1, 0);
  material.set(dh2, 32);
  const sessionKey = nacl.hash(material).slice(0, 32);

  return { ephemeralPublicKeyBase64: u8ToB64(ephemeral.publicKey), sessionKey };
}

export function encryptMessage(
  sessionKey: Uint8Array,
  plaintext: string,
): { nonce: string; ciphertext: string } {
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const msg = new TextEncoder().encode(plaintext);
  const ciphertext = nacl.secretbox(msg, nonce, sessionKey);
  return { nonce: u8ToB64(nonce), ciphertext: u8ToB64(ciphertext) };
}

export function decryptMessage(
  sessionKey: Uint8Array,
  nonceBase64: string,
  ciphertextBase64: string,
): string | null {
  try {
    const nonce = b64ToU8(nonceBase64);
    const ciphertext = b64ToU8(ciphertextBase64);
    const plaintext = nacl.secretbox.open(ciphertext, nonce, sessionKey);
    if (!plaintext) return null;
    return new TextDecoder().decode(plaintext);
  } catch {
    return null;
  }
}
