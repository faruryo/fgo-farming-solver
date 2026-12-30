/**
 * Cloudflare D1 への REST API アクセスヘルパー（CI 用）。
 * 要 env: CLOUDFLARE_API_TOKEN (D1:Edit) / CLOUDFLARE_ACCOUNT_ID。
 *
 * wrangler CLI のサブプロセス起動オーバーヘッドを回避し、パラメータバインド付き
 * SQL クエリを非同期 fetch で実行する。
 */

export const D1_DATABASE_ID = '4bb0a615-9079-4233-b57f-a5725b9eb4da'

export type D1Param = string | number | boolean | null

export interface D1StatementResult<T = Record<string, unknown>> {
  results: T[]
  success: boolean
  meta: Record<string, unknown>
}

interface D1ApiError {
  code?: number
  message?: string
}

interface D1ApiResponse<T = Record<string, unknown>> {
  success: boolean
  errors?: D1ApiError[]
  messages?: unknown[]
  result?: D1StatementResult<T>[]
}

const d1QueryUrl = (databaseId: string): string => {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID
  if (!account) throw new Error('CLOUDFLARE_ACCOUNT_ID is not set')
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/d1/database/${encodeURIComponent(databaseId)}/query`
}

const d1AuthHeaders = (): Record<string, string> => {
  const token = process.env.CLOUDFLARE_API_TOKEN
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN is not set')
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

export async function d1QueryIn<T = Record<string, unknown>>(
  databaseId: string,
  sql: string,
  params?: readonly D1Param[],
): Promise<D1StatementResult<T>[]> {
  const payload = params === undefined ? { sql } : { sql, params }
  const res = await fetch(d1QueryUrl(databaseId), {
    method: 'POST',
    headers: d1AuthHeaders(),
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    throw new Error(`D1 query failed: ${res.status} ${await res.text()}`)
  }

  const body = (await res.json()) as D1ApiResponse<T>
  if (!body.success || !Array.isArray(body.result)) {
    throw new Error(
      `D1 query API error: ${JSON.stringify(body.errors ?? [])}`,
    )
  }

  const failedStmt = body.result.find((stmt) => !stmt.success)
  if (failedStmt) {
    throw new Error(
      `D1 statement failed: ${JSON.stringify(failedStmt.meta ?? {})}`,
    )
  }

  return body.result
}

export const d1Query = <T = Record<string, unknown>>(
  sql: string,
  params?: readonly D1Param[],
): Promise<D1StatementResult<T>[]> => d1QueryIn(D1_DATABASE_ID, sql, params)
