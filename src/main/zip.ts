import { promisify } from 'util'
import { deflateRaw } from 'zlib'

const deflate = promisify(deflateRaw)

export interface ZipEntry {
  name: string
  data: Buffer
}

const CRC_TABLE = Array.from({ length: 256 }, (_, i) => {
  let c = i
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** Build a small zip in memory. Enough for a few log files, so the app needs no zip package. */
export async function createZip(entries: ZipEntry[], date = new Date()): Promise<Buffer> {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const files: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const packed = await deflate(entry.data)

    // These fields are the same in the file header and in the directory at the end.
    const shared = Buffer.alloc(26)
    shared.writeUInt16LE(20, 0) // zip version needed
    shared.writeUInt16LE(0x0800, 2) // names are UTF-8
    shared.writeUInt16LE(8, 4) // deflate
    shared.writeUInt16LE(time, 6)
    shared.writeUInt16LE(day, 8)
    shared.writeUInt32LE(crc32(entry.data), 10)
    shared.writeUInt32LE(packed.length, 14)
    shared.writeUInt32LE(entry.data.length, 18)
    shared.writeUInt16LE(name.length, 22)

    const file = Buffer.concat([Buffer.from('PK\x03\x04'), shared, name, packed])
    files.push(file)

    const rest = Buffer.alloc(14)
    rest.writeUInt32LE(offset, 10)
    directory.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), shared, rest, name]))
    offset += file.length
  }

  const directorySize = directory.reduce((total, part) => total + part.length, 0)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 0, 'latin1')
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directorySize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...files, ...directory, end])
}
