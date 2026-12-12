/* ---------------------------------------------------------- PEM/DER parse */

/**
 * Minimal X.509 reader for the fields the certificates table needs:
 * subject CN and notAfter. The stored-cert API returns only the PEM, so
 * these are read straight from the DER structure.
 */
interface DerElement {
  tag: number
  start: number
  contentStart: number
  end: number
}

function readDerElement(bytes: Uint8Array, offset: number): DerElement | null {
  if (offset + 2 > bytes.length) return null
  const tag = bytes[offset]
  const lengthByte = bytes[offset + 1]
  if (tag === undefined || lengthByte === undefined) return null
  let length = lengthByte
  let headerLen = 2
  if (length & 0x80) {
    const count = length & 0x7f
    if (count === 0 || offset + 2 + count > bytes.length) return null
    length = 0
    for (let i = 0; i < count; i++) {
      const byte = bytes[offset + 2 + i]
      if (byte === undefined) return null
      length = (length << 8) | byte
    }
    headerLen = 2 + count
  }
  const contentStart = offset + headerLen
  const end = contentStart + length
  if (end > bytes.length) return null
  return { tag, start: offset, contentStart, end }
}

function parseDerTime(bytes: Uint8Array, element: DerElement): Date | null {
  const text = new TextDecoder().decode(bytes.subarray(element.contentStart, element.end))
  const match =
    element.tag === 0x17
      ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/.exec(text)
      : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/.exec(text)
  if (!match) return null
  const [, a, mo, d, h, mi, s] = match
  if (element.tag === 0x17) {
    const year = Number(a)
    return new Date(
      Date.UTC(
        year < 50 ? 2000 + year : 1900 + year,
        Number(mo) - 1,
        Number(d),
        Number(h),
        Number(mi),
        Number(s ?? 0),
      ),
    )
  }
  return new Date(
    Date.UTC(Number(a), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0)),
  )
}

function decodeDerString(bytes: Uint8Array, element: DerElement): string {
  const slice = bytes.subarray(element.contentStart, element.end)
  if (element.tag === 0x1e) {
    // BMPString (UTF-16BE)
    let out = ''
    for (let i = 0; i + 1 < slice.length; i += 2)
      out += String.fromCharCode(((slice[i] ?? 0) << 8) | (slice[i + 1] ?? 0))
    return out
  }
  return new TextDecoder().decode(slice)
}

function subjectCommonName(bytes: Uint8Array, subject: DerElement): string | undefined {
  let offset = subject.contentStart
  while (offset < subject.end) {
    const rdn = readDerElement(bytes, offset)
    if (!rdn) break
    offset = rdn.end
    if (rdn.tag !== 0x31) continue
    let inner = rdn.contentStart
    while (inner < rdn.end) {
      const atv = readDerElement(bytes, inner)
      if (!atv) break
      inner = atv.end
      if (atv.tag !== 0x30) continue
      const oid = readDerElement(bytes, atv.contentStart)
      if (!oid) continue
      const value = readDerElement(bytes, oid.end)
      if (!value) continue
      const oidBytes = bytes.subarray(oid.contentStart, oid.end)
      // CN OID 2.5.4.3 encodes as 55 04 03
      if (
        oidBytes.length === 3 &&
        oidBytes[0] === 0x55 &&
        oidBytes[1] === 0x04 &&
        oidBytes[2] === 0x03
      ) {
        return decodeDerString(bytes, value)
      }
    }
  }
  return undefined
}

export interface ParsedCertSummary {
  commonName?: string
  notAfter?: Date
}

export function parseCertPem(pem: string): ParsedCertSummary {
  const base64 = pem
    .replace(/-----BEGIN CERTIFICATE-----/, '')
    .replace(/-----END CERTIFICATE-----/, '')
    .replace(/\s+/g, '')
  let bytes: Uint8Array
  try {
    const binary = atob(base64)
    bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  } catch {
    return {}
  }

  const cert = readDerElement(bytes, 0)
  if (!cert || cert.tag !== 0x30) return {}
  const tbs = readDerElement(bytes, cert.contentStart)
  if (!tbs || tbs.tag !== 0x30) return {}

  let offset = tbs.contentStart
  let element = readDerElement(bytes, offset)
  if (!element) return {}
  if (element.tag === 0xa0) {
    // [0] version
    offset = element.end
    element = readDerElement(bytes, offset)
    if (!element) return {}
  }
  // serialNumber, signature, issuer
  for (let i = 0; i < 3; i++) {
    offset = element.end
    const next = readDerElement(bytes, offset)
    if (!next) return {}
    element = next
  }
  // validity { notBefore, notAfter }
  const validity = element
  const notBefore = readDerElement(bytes, validity.contentStart)
  const notAfterEl = notBefore ? readDerElement(bytes, notBefore.end) : null
  const notAfter = notAfterEl ? (parseDerTime(bytes, notAfterEl) ?? undefined) : undefined

  const subjectEl = notAfterEl ? readDerElement(bytes, notAfterEl.end) : null
  const commonName = subjectEl ? subjectCommonName(bytes, subjectEl) : undefined

  return { commonName, notAfter: notAfter ?? undefined }
}
