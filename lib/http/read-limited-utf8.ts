export const MAX_CLOUD_PAYLOAD_BYTES = 1024 * 1024

/** 上限を超えたバイトは読まず null。空ストリームは空文字。 */
export const readLimitedUtf8 = async (
  stream: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<string | null> => {
  if (!stream) return ''
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let over = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      if (total + value.byteLength > limit) {
        over = true
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    await reader.cancel()
  }
  if (over) return null
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

/** JSON テキストをプレーンオブジェクトとしてパースする。不正な JSON や非オブジェクトは null。 */
export const parseJsonObject = (text: string): Record<string, unknown> | null => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null
  }
  return parsed as Record<string, unknown>
}
