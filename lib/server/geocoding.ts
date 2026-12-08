import {
  extractMunicipality as extractMunicipalityCore,
  geocodeWithGsi,
  type GeocodingResult as CoreGeocodingResult,
  type Municipality,
} from "@/lib/geocoding-core"

export type GeocodingResult = CoreGeocodingResult

/**
 * サーバー（Amplify / ローカルの Next.js）から国土地理院APIを呼ぶときのヘッダー。
 * User-Agent が無い・既定値のリクエストを拒否する CDN 設定に備え、明示的に付ける。
 */
const SERVER_REQUEST_HEADERS: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (compatible; EstimateSystem/1.0; +gym-store-estimate)",
  Accept: "application/json",
}

export function extractMunicipality(address: string): Municipality | null {
  return extractMunicipalityCore(address)
}

export async function geocodeAddress(address: string): Promise<GeocodingResult> {
  return geocodeWithGsi(address, {
    headers: SERVER_REQUEST_HEADERS,
    onAttemptFailed: ({ attempt, status, reason }) => {
      // 本番で原因を追えるよう、HTTPステータス（または通信エラーの内容）をログに残す
      console.error(
        `[geocoding] 国土地理院APIの呼び出しに失敗 attempt=${attempt} status=${status ?? "-"} reason=${reason} address=${address}`,
      )
    },
  })
}
