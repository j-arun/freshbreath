import { EncryptedVaultPayload } from '../types/planner';

const WORD_BANK = [
  'amber', 'anchor', 'apricot', 'atlas', 'autumn', 'bamboo', 'banyan', 'beacon',
  'birch', 'boulder', 'breeze', 'brook', 'canyon', 'cedar', 'cinnamon', 'citadel',
  'cliff', 'clover', 'cobalt', 'compass', 'coral', 'courtyard', 'creek', 'crest',
  'cypress', 'dawn', 'delta', 'dewdrop', 'dolphin', 'drizzle', 'dune', 'echo',
  'elm', 'emerald', 'ember', 'estuary', 'falcon', 'fern', 'fjord', 'flint',
  'forest', 'fountain', 'garden', 'garnet', 'glacier', 'glade', 'granite', 'grove',
  'harbor', 'harvest', 'haven', 'hazel', 'hearth', 'heather', 'heron', 'horizon',
  'indigo', 'island', 'ivory', 'jade', 'jasmine', 'juniper', 'kestrel', 'lagoon',
  'lantern', 'larch', 'laurel', 'lemon', 'lichen', 'linden', 'lotus', 'lunar',
  'mango', 'maple', 'marble', 'meadow', 'meridian', 'mist', 'monsoon', 'moss',
  'mulberry', 'nebula', 'nectar', 'north', 'nutmeg', 'oak', 'oasis', 'obsidian',
  'olive', 'onyx', 'opal', 'orchard', 'osprey', 'otter', 'paddock', 'palm',
  'papaya', 'pebble', 'pelican', 'pepper', 'petal', 'pine', 'planet', 'plover',
  'pond', 'poplar', 'prairie', 'prism', 'quartz', 'rain', 'ravine', 'reed',
  'ridge', 'ripple', 'river', 'robin', 'saffron', 'sage', 'sandal', 'sapphire',
  'sequoia', 'shell', 'shelter', 'shore', 'sierra', 'silver', 'skyline', 'slate',
  'solstice', 'sparrow', 'spruce', 'starling', 'stone', 'stream', 'summit', 'sunbeam',
  'tamarind', 'teak', 'terrace', 'thicket', 'thistle', 'tide', 'timber', 'topaz',
  'trail', 'tulip', 'valley', 'velvet', 'veranda', 'vernal', 'vetiver', 'violet',
  'walnut', 'waterfall', 'willow', 'wind', 'wren', 'zenith', 'zephyr', 'zinnia',
];

export interface WrappedVaultBlob {
  format: 'fresh-breath-vault-v1';
  cipher: 'AES-GCM-256';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  slot1: {
    saltB64: string;
    ivB64: string;
    wrappedKeyB64: string;
  };
  slot2: {
    saltB64: string;
    ivB64: string;
    wrappedKeyB64: string;
  };
  dataIvB64: string;
  ciphertextB64: string;
}

const PBKDF2_ITERATIONS = 250_000;

function toBase64(bytes: Uint8Array | ArrayBuffer): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < arr.byteLength; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateMemorablePassphrase(wordCount = 6): string {
  const randomValues = new Uint32Array(wordCount);
  window.crypto.getRandomValues(randomValues);
  const words: string[] = [];
  for (let i = 0; i < wordCount; i += 1) {
    words.push(WORD_BANK[randomValues[i] % WORD_BANK.length]);
  }
  return words.join('-');
}

async function deriveKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase.trim()),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

async function wrapMasterKey(
  masterKey: CryptoKey,
  passphrase: string,
): Promise<{ saltB64: string; ivB64: string; wrappedKeyB64: string }> {
  const salt = new Uint8Array(new ArrayBuffer(16));
  window.crypto.getRandomValues(salt);
  const iv = new Uint8Array(new ArrayBuffer(12));
  window.crypto.getRandomValues(iv);
  const wrappingKey = await deriveKeyFromPassphrase(passphrase, salt, PBKDF2_ITERATIONS);
  const wrapped = await window.crypto.subtle.wrapKey('raw', masterKey, wrappingKey, {
    name: 'AES-GCM',
    iv,
  });
  return {
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    wrappedKeyB64: toBase64(wrapped),
  };
}

async function unwrapMasterKey(
  slot: { saltB64: string; ivB64: string; wrappedKeyB64: string },
  passphrase: string,
  iterations: number,
): Promise<CryptoKey> {
  const salt = fromBase64(slot.saltB64);
  const iv = fromBase64(slot.ivB64);
  const wrapped = fromBase64(slot.wrappedKeyB64);
  const wrappingKey = await deriveKeyFromPassphrase(passphrase, salt, iterations);
  return window.crypto.subtle.unwrapKey(
    'raw',
    wrapped,
    wrappingKey,
    { name: 'AES-GCM', iv },
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

export async function createEncryptedVaultBlob(
  payload: EncryptedVaultPayload,
  passphrase1: string,
  passphrase2: string,
): Promise<{ blob: WrappedVaultBlob; masterKey: CryptoKey }> {
  const masterKey = await window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );

  const slot1 = await wrapMasterKey(masterKey, passphrase1);
  const slot2 = await wrapMasterKey(masterKey, passphrase2);

  const enc = new TextEncoder();
  const dataIv = new Uint8Array(new ArrayBuffer(12));
  window.crypto.getRandomValues(dataIv);
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: dataIv },
    masterKey,
    enc.encode(JSON.stringify(payload)),
  );

  return {
    masterKey,
    blob: {
      format: 'fresh-breath-vault-v1',
      cipher: 'AES-GCM-256',
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      slot1,
      slot2,
      dataIvB64: toBase64(dataIv),
      ciphertextB64: toBase64(ciphertext),
    },
  };
}

export async function unlockEncryptedVaultBlob(
  blob: WrappedVaultBlob,
  passphrase: string,
  slotHint?: 1 | 2,
): Promise<{ payload: EncryptedVaultPayload; masterKey: CryptoKey }> {
  const trySlots =
    slotHint === 1
      ? [blob.slot1, blob.slot2]
      : slotHint === 2
        ? [blob.slot2, blob.slot1]
        : [blob.slot1, blob.slot2];

  let masterKey: CryptoKey | null = null;
  for (const slot of trySlots) {
    try {
      masterKey = await unwrapMasterKey(slot, passphrase, blob.iterations || PBKDF2_ITERATIONS);
      break;
    } catch {
      // Try next slot
    }
  }

  if (!masterKey) {
    throw new Error('Passphrase could not decrypt this encrypted vault.');
  }

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(blob.dataIvB64) },
    masterKey,
    fromBase64(blob.ciphertextB64),
  );

  const dec = new TextDecoder();
  const payload = JSON.parse(dec.decode(decryptedBuffer)) as EncryptedVaultPayload;
  return { payload, masterKey };
}

export async function reencryptVaultBlobWithMasterKey(
  existingBlob: WrappedVaultBlob,
  masterKey: CryptoKey,
  payload: EncryptedVaultPayload,
): Promise<WrappedVaultBlob> {
  const enc = new TextEncoder();
  const dataIv = new Uint8Array(new ArrayBuffer(12));
  window.crypto.getRandomValues(dataIv);
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: dataIv },
    masterKey,
    enc.encode(JSON.stringify(payload)),
  );

  return {
    ...existingBlob,
    dataIvB64: toBase64(dataIv),
    ciphertextB64: toBase64(ciphertext),
  };
}

/**
 * Generates an instant ephemeral in-memory AES-256-GCM key and vault wrapper
 * for Test Mode sandbox sessions (zero PBKDF2 delay, never touches Dev vaults).
 */
export async function createEphemeralTestVaultBlob(
  payload: EncryptedVaultPayload,
): Promise<{ blob: WrappedVaultBlob; masterKey: CryptoKey }> {
  const masterKey = await window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
  const enc = new TextEncoder();
  const dataIv = new Uint8Array(new ArrayBuffer(12));
  window.crypto.getRandomValues(dataIv);
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: dataIv },
    masterKey,
    enc.encode(JSON.stringify(payload)),
  );
  const emptySlot = { saltB64: '', ivB64: '', wrappedKeyB64: '' };
  return {
    masterKey,
    blob: {
      format: 'fresh-breath-vault-v1',
      cipher: 'AES-GCM-256',
      kdf: 'PBKDF2-SHA256',
      iterations: 1,
      slot1: emptySlot,
      slot2: emptySlot,
      dataIvB64: toBase64(dataIv),
      ciphertextB64: toBase64(ciphertext),
    },
  };
}

export interface WrappedPendingQueueBlob {
  format: 'fresh-breath-pending-v1';
  cipher: 'AES-GCM-256';
  ivB64: string;
  ciphertextB64: string;
  itemCount: number;
  updatedAt: string;
}

export async function encryptPendingQueueWithMasterKey<T>(
  masterKey: CryptoKey,
  items: T[],
): Promise<WrappedPendingQueueBlob> {
  const enc = new TextEncoder();
  const iv = new Uint8Array(new ArrayBuffer(12));
  window.crypto.getRandomValues(iv);
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    masterKey,
    enc.encode(JSON.stringify(items)),
  );
  return {
    format: 'fresh-breath-pending-v1',
    cipher: 'AES-GCM-256',
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(ciphertext),
    itemCount: items.length,
    updatedAt: new Date().toISOString(),
  };
}

export async function decryptPendingQueueWithMasterKey<T>(
  masterKey: CryptoKey,
  blob: WrappedPendingQueueBlob,
): Promise<T[]> {
  if (!blob || blob.format !== 'fresh-breath-pending-v1' || !blob.ivB64 || !blob.ciphertextB64) {
    return [];
  }
  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(blob.ivB64) },
    masterKey,
    fromBase64(blob.ciphertextB64),
  );
  const dec = new TextDecoder();
  const parsed = JSON.parse(dec.decode(decryptedBuffer)) as unknown;
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}
