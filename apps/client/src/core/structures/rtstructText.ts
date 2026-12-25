// Text and numbers of an RT Structure Set file. dcmjs cuts a decimal string at 16 characters without
// looking for an exponent, and reads text inside sequences (every ROI name) as Latin-1 whatever
// character set the file declares; both are made good here.

const DECIMAL_STRING_MAX = 16;

/** A number as a DICOM decimal string (VR DS, at most 16 characters). A number that fits is written as it is. */
export function decimalString(value: number): string {
  const text = String(value);
  if (text.length <= DECIMAL_STRING_MAX) return text;
  const whole = Math.trunc(value).toString().length + (value < 0 && value > -1 ? 1 : 0);
  for (let decimals = Math.max(0, DECIMAL_STRING_MAX - 1 - whole); decimals >= 0; decimals -= 1) {
    const fixed = value.toFixed(decimals);
    if (fixed.length <= DECIMAL_STRING_MAX) return Number(fixed) === 0 ? '0' : fixed;
  }
  throw new RangeError(`${text} does not fit a DICOM decimal string.`);
}

/** The byte behind each character of text that was decoded as Latin-1 (windows-1252 in browsers). */
const LATIN1_BYTE = new Map(
  Array.from(new TextDecoder('latin1').decode(Uint8Array.from({ length: 256 }, (_, byte) => byte)), (char, byte) => [char, byte])
);

/** Specific Character Set (0008,0005) terms to the names TextDecoder knows. */
const ENCODINGS: Record<string, string> = {
  'ISO_IR 192': 'utf-8',
  GB18030: 'gb18030',
  GBK: 'gbk',
  'ISO_IR 100': 'latin1',
  'ISO_IR 101': 'iso-8859-2',
  'ISO_IR 109': 'iso-8859-3',
  'ISO_IR 110': 'iso-8859-4',
  'ISO_IR 144': 'iso-8859-5',
  'ISO_IR 127': 'iso-8859-6',
  'ISO_IR 126': 'iso-8859-7',
  'ISO_IR 138': 'iso-8859-8',
  'ISO_IR 148': 'iso-8859-9',
  'ISO_IR 13': 'shift_jis',
  'ISO_IR 166': 'windows-874',
};

/**
 * Text that was decoded as Latin-1, decoded in the character set the file declares. Without one, text
 * that is valid UTF-8 is read as such: that is what this software wrote before it declared it.
 */
export function decodeText(text: string, characterSet: string | undefined): string {
  if (!/[^\0-\x7f]/.test(text)) return text;
  const bytes = Array.from(text, (char) => LATIN1_BYTE.get(char));
  if (bytes.some((byte) => byte === undefined)) return text; // not Latin-1: decoded already
  const encoding = characterSet ? ENCODINGS[characterSet] : 'utf-8';
  if (!encoding) return text;
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(Uint8Array.from(bytes as number[]));
  } catch {
    return text;
  }
}
