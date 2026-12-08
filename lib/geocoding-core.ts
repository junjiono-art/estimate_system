/**
 * ジオコーディング（住所 → 座標）の共通処理。
 * 国土地理院の住所検索API（msearch.gsi.go.jp）を呼ぶ。
 *
 * サーバー（Next.js の API ルート・店舗マスタ）、Lambda（店舗マスタ）、ブラウザ（サーバー失敗時のフォールバック）
 * の3か所から使うため、Next.js や Node 固有の機能には依存しない。
 */

export const GSI_ADDRESS_SEARCH_ENDPOINT = "https://msearch.gsi.go.jp/address-search/AddressSearch"

/** ジオコーディング失敗の種類（画面・API のエラーコードと同じ文字列） */
export const GeocodingErrorCode = {
  /** 住所の書き方の問題（都道府県・市区町村が読み取れない） */
  MUNICIPALITY_PARSE_FAILED: "MUNICIPALITY_PARSE_FAILED",
  /** 国土地理院 API には届いたが、該当する座標が無い */
  GEOCODING_FAILED: "GEOCODING_FAILED",
  /** 国土地理院 API への接続の問題（HTTP エラー・タイムアウト・通信エラー） */
  EXTERNAL_API_ERROR: "EXTERNAL_API_ERROR",
} as const

export type GeocodingErrorCode = (typeof GeocodingErrorCode)[keyof typeof GeocodingErrorCode]

export class GeocodingError extends Error {
  code: GeocodingErrorCode
  /** 国土地理院 API の HTTP ステータス（接続の問題で HTTP 応答があった場合） */
  httpStatus?: number
  /** 試行回数（接続の問題の場合） */
  attempts?: number

  constructor(code: GeocodingErrorCode, message: string, options?: { httpStatus?: number; attempts?: number }) {
    super(message)
    this.name = "GeocodingError"
    this.code = code
    this.httpStatus = options?.httpStatus
    this.attempts = options?.attempts
  }
}

export function isGeocodingError(error: unknown): error is GeocodingError {
  return error instanceof GeocodingError
}

export type Municipality = {
  prefecture: string
  city: string
}

export type GeocodingResult = {
  latitude: number
  longitude: number
  normalizedAddress: string
  prefecture: string
  city: string
}

/** 47都道府県（「..県」の2文字固定だと神奈川・和歌山・鹿児島を誤るため、正式名で照合する） */
const PREFECTURES = [
  "北海道",
  "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県",
  "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
  "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県",
  "三重県", "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県",
  "鳥取県", "島根県", "岡山県", "広島県", "山口県",
  "徳島県", "香川県", "愛媛県", "高知県",
  "福岡県", "佐賀県", "長崎県", "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県",
] as const

const PREFECTURE_PATTERN = new RegExp(`(${PREFECTURES.join("|")})`)

export function normalizeAddress(input: string): string {
  return input
    .replace(/\s+/g, "")
    .replace(/[０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 65248))
}

/** 住所文字列から都道府県名（正式名）を取り出す。見つからなければ null */
export function extractPrefecture(address: string): string | null {
  const match = normalizeAddress(address).match(PREFECTURE_PATTERN)
  return match ? match[1] : null
}

export function extractMunicipality(address: string): Municipality | null {
  const normalized = normalizeAddress(address)
  // 最も左で一致した都道府県名を採用する（例：「東京都府中市」は「京都府」ではなく「東京都」）
  const prefMatch = normalized.match(PREFECTURE_PATTERN)
  if (!prefMatch || prefMatch.index == null) return null

  const prefecture = prefMatch[1]
  const remaining = normalized.slice(prefMatch.index + prefecture.length)
  const cityMatch = remaining.match(/^(.+?(?:市.+?区|区|市|町|村))/)
  if (!cityMatch) return null

  return {
    prefecture,
    city: cityMatch[1],
  }
}

export type GsiFetchOptions = {
  /** 試行回数（既定 3） */
  maxAttempts?: number
  /**
   * 1回あたりのタイムアウト（ミリ秒。既定 25000）。
   * 国土地理院APIはキャッシュに無い住所だと応答に 13〜23 秒かかることがある。
   * 途中で打ち切るとキャッシュされず次も同じだけかかるため、短くしすぎない。
   */
  timeoutMs?: number
  /** 全試行の合計の上限（ミリ秒。既定 27000。Amplify の SSR／API ルートの制限時間 30 秒に収める） */
  totalTimeoutMs?: number
  /** 追加のリクエストヘッダー（サーバーからの呼び出し時に User-Agent を付ける。ブラウザでは付けない） */
  headers?: Record<string, string>
  /** 失敗した試行ごとに呼ばれる（ログ出力用） */
  onAttemptFailed?: (info: { attempt: number; status?: number; reason: string }) => void
}

/** 再試行で回復が見込める HTTP ステータス（混雑・一時的なゲートウェイエラー） */
function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

type GsiFeature = { geometry?: { coordinates?: [number, number] } }

/**
 * 国土地理院の住所検索APIを呼び、最初の候補の座標を返す。
 * 一時的なエラー（5xx・429・タイムアウト・通信エラー）は間隔を空けて再試行する。
 */
export async function searchGsiCoordinates(
  normalizedAddress: string,
  options: GsiFetchOptions = {},
): Promise<{ longitude: number; latitude: number }> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3)
  const timeoutMs = options.timeoutMs ?? 25000
  const deadline = Date.now() + (options.totalTimeoutMs ?? 27000)
  const url = `${GSI_ADDRESS_SEARCH_ENDPOINT}?q=${encodeURIComponent(normalizedAddress)}`

  let lastStatus: number | undefined
  let lastReason = ""

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptTimeoutMs = Math.max(1000, Math.min(timeoutMs, deadline - Date.now()))
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs)
    let retryable = true
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: options.headers,
        cache: "no-store",
        signal: controller.signal,
      })

      if (response.ok) {
        const features = (await response.json().catch(() => null)) as GsiFeature[] | null
        const coordinates = Array.isArray(features) ? features[0]?.geometry?.coordinates : undefined
        if (!Array.isArray(features) || features.length === 0 || !coordinates || coordinates.length < 2) {
          throw new GeocodingError(
            GeocodingErrorCode.GEOCODING_FAILED,
            "住所に該当する座標が見つかりませんでした。住所の表記（町名・番地）を確認してください。",
          )
        }
        return { longitude: Number(coordinates[0]), latitude: Number(coordinates[1]) }
      }

      lastStatus = response.status
      lastReason = `HTTP ${response.status}`
      retryable = isRetryableStatus(response.status)
    } catch (error) {
      if (isGeocodingError(error)) throw error
      lastStatus = undefined
      lastReason = controller.signal.aborted
        ? `タイムアウト（${Math.round(attemptTimeoutMs / 1000)}秒）`
        : `通信エラー: ${error instanceof Error ? error.message : String(error)}`
    } finally {
      clearTimeout(timer)
    }

    options.onAttemptFailed?.({ attempt, status: lastStatus, reason: lastReason })

    const waitMs = 500 * attempt
    // 次の試行に使える時間が 3 秒未満なら打ち切る
    const outOfTime = deadline - Date.now() - waitMs < 3000
    if (!retryable || attempt === maxAttempts || outOfTime) {
      throw new GeocodingError(
        GeocodingErrorCode.EXTERNAL_API_ERROR,
        `ジオコーディングAPI（国土地理院）への接続に失敗しました（${lastReason}・${attempt}回試行）。時間をおいて再度お試しください。`,
        { httpStatus: lastStatus, attempts: attempt },
      )
    }

    await sleep(waitMs)
  }

  // ここには来ない（ループ内で return か throw する）
  throw new GeocodingError(GeocodingErrorCode.EXTERNAL_API_ERROR, "ジオコーディングAPI（国土地理院）への接続に失敗しました。")
}

/**
 * 住所から都道府県・市区町村を判定し、国土地理院APIで座標を求める。
 */
export async function geocodeWithGsi(address: string, options: GsiFetchOptions = {}): Promise<GeocodingResult> {
  const normalizedAddress = normalizeAddress(address)
  const municipality = extractMunicipality(normalizedAddress)

  if (!municipality) {
    throw new GeocodingError(
      GeocodingErrorCode.MUNICIPALITY_PARSE_FAILED,
      "住所から都道府県・市区町村を判定できませんでした。都道府県名から入力してください（例：愛知県名古屋市中区…）。",
    )
  }

  const { longitude, latitude } = await searchGsiCoordinates(normalizedAddress, options)

  return {
    longitude,
    latitude,
    normalizedAddress,
    prefecture: municipality.prefecture,
    city: municipality.city,
  }
}
