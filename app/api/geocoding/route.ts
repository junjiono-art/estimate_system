import { NextResponse } from "next/server"
import { geocodeAddress } from "@/lib/server/geocoding"
import { ErrorCode, errorResponse } from "@/lib/server/api-error"
import { isGeocodingError } from "@/lib/geocoding-core"

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { address?: string } | null
  const address = body?.address?.trim()

  if (!address) {
    return errorResponse(ErrorCode.VALIDATION_ERROR, "address は必須です。", 400)
  }

  try {
    const result = await geocodeAddress(address)
    return NextResponse.json(result)
  } catch (error) {
    if (isGeocodingError(error)) {
      // 外部APIへの接続の問題は 502、住所の問題は 400 で返す（画面側はコードでフォールバックを判断する）
      const status = error.code === ErrorCode.EXTERNAL_API_ERROR ? 502 : 400
      if (status === 502) {
        console.error(`[geocoding] ${error.message} httpStatus=${error.httpStatus ?? "-"} address=${address}`)
      }
      return errorResponse(error.code, error.message, status, {
        upstreamStatus: error.httpStatus,
        attempts: error.attempts,
      })
    }
    const message = error instanceof Error ? error.message : "ジオコーディングに失敗しました。"
    console.error(`[geocoding] 想定外のエラー: ${message} address=${address}`)
    return errorResponse(ErrorCode.GEOCODING_FAILED, message, 400)
  }
}
