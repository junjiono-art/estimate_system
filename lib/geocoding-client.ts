/**
 * ブラウザから使うジオコーディング（住所 → 座標）。
 *
 * 1. まずサーバー（/api/geocoding）に依頼する。
 * 2. サーバーから国土地理院APIへ接続できなかった場合（EXTERNAL_API_ERROR）や、サーバー自体に届かなかった場合は、
 *    ブラウザから国土地理院APIを直接呼ぶ（同APIは Access-Control-Allow-Origin: * を返すため、
 *    独自ヘッダーを付けない単純な GET なら CORS で呼べる）。
 * 住所の書き方の問題（都道府県が判定できない・該当なし）はフォールバックしない。
 */
import { geocodeWithGsi, GeocodingErrorCode, isGeocodingError, type GeocodingResult } from "@/lib/geocoding-core"

export type ClientGeocodingResult = GeocodingResult & {
  /** どこで座標を求めたか（server: サーバー経由 / browser: ブラウザから直接） */
  source: "server" | "browser"
}

type ServerErrorBody = { error?: { code?: string; message?: string } | string }

function readServerError(payload: unknown): { code?: string; message?: string } {
  if (!payload || typeof payload !== "object") return {}
  const body = payload as ServerErrorBody
  if (typeof body.error === "string") return { message: body.error }
  if (body.error && typeof body.error === "object") return { code: body.error.code, message: body.error.message }
  return {}
}

export async function geocodeAddressFromClient(
  address: string,
  options: { signal?: AbortSignal } = {},
): Promise<ClientGeocodingResult> {
  let response: Response | null = null
  try {
    response = await fetch("/api/geocoding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address }),
      signal: options.signal,
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    response = null
  }

  let serverMessage = "サーバーへの接続に失敗しました。"
  if (response) {
    const payload = await response.json().catch(() => null)

    if (response.ok && payload && Number.isFinite(Number(payload.latitude)) && Number.isFinite(Number(payload.longitude))) {
      return {
        latitude: Number(payload.latitude),
        longitude: Number(payload.longitude),
        normalizedAddress: String(payload.normalizedAddress ?? address),
        prefecture: String(payload.prefecture ?? ""),
        city: String(payload.city ?? ""),
        source: "server",
      }
    }

    const { code, message } = readServerError(payload)
    // 住所の問題はブラウザから呼び直しても結果は同じなので、そのまま返す
    if (code === GeocodingErrorCode.MUNICIPALITY_PARSE_FAILED || code === GeocodingErrorCode.GEOCODING_FAILED) {
      throw new Error(message || "住所の座標変換に失敗しました。")
    }
    serverMessage = message || `サーバーでの座標変換に失敗しました（HTTP ${response.status}）。`
  }
  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError")

  // ここに来るのはサーバー経由で国土地理院APIに届かなかった場合 → ブラウザから直接呼ぶ
  console.warn(`[geocoding] サーバー経由の座標変換に失敗したため、ブラウザから国土地理院APIを直接呼びます：${serverMessage}`)
  try {
    // ブラウザには 30 秒の制限が無いため、キャッシュに無い住所でも待てるよう長めに取る
    const result = await geocodeWithGsi(address, { maxAttempts: 2, timeoutMs: 45000, totalTimeoutMs: 60000 })
    return { ...result, source: "browser" }
  } catch (error) {
    if (isGeocodingError(error) && error.code !== GeocodingErrorCode.EXTERNAL_API_ERROR) {
      throw new Error(error.message)
    }
    const browserMessage = error instanceof Error ? error.message : "不明なエラー"
    throw new Error(`${serverMessage}（ブラウザからの直接接続も失敗：${browserMessage}）`)
  }
}
