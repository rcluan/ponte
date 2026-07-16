import nacl from 'tweetnacl';

// React Native doesn't have Buffer; use manual base64 en/decoding
function u8ToB64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let str = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    str += chars[a >> 2];
    str += chars[((a & 3) << 4) | (b >> 4)];
    str += i + 1 < bytes.length ? chars[((b & 15) << 2) | (c >> 6)] : '=';
    str += i + 2 < bytes.length ? chars[c & 63] : '=';
  }
  return str;
}

function b64ToU8(str: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = str.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = chars.indexOf(clean[i] ?? '');
    const b = chars.indexOf(clean[i + 1] ?? '');
    const c = chars.indexOf(clean[i + 2] ?? '');
    const d = chars.indexOf(clean[i + 3] ?? '');
    out[o++] = (a << 2) | (b >> 4);
    if (clean[i + 2] !== undefined) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (clean[i + 3] !== undefined) out[o++] = ((c & 3) << 6) | d;
  }
  return out;
}

export function generateEphemeralKeyPair(): { publicKeyBase64: string; secretKey: Uint8Array } {
  const kp = nacl.box.keyPair();
  return { publicKeyBase64: u8ToB64(kp.publicKey), secretKey: kp.secretKey };
}

// Derive the shared session key after receiving HandshakeAck from desktop.
// Session key = SHA-512(DH_ephemeral ∥ DH_identity)[0:32]
// - DH_ephemeral  = X25519(mobile_ephemeral_private, desktop_ephemeral_public)  — forward secrecy
// - DH_identity   = X25519(mobile_ephemeral_private, desktop_identity_public)   — workstation auth
export function computeSessionKey(
  myEphemeralSecretKey: Uint8Array,
  desktopEphemeralPubBase64: string,
  desktopIdentityPubBase64: string,
): Uint8Array {
  const desktopEphemeralPub = b64ToU8(desktopEphemeralPubBase64);
  const desktopIdentityPub = b64ToU8(desktopIdentityPubBase64);

  const dh1 = nacl.scalarMult(myEphemeralSecretKey, desktopEphemeralPub);
  const dh2 = nacl.scalarMult(myEphemeralSecretKey, desktopIdentityPub);

  const material = new Uint8Array(64);
  material.set(dh1, 0);
  material.set(dh2, 32);
  return nacl.hash(material).slice(0, 32);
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
