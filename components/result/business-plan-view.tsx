"use client"

import { useMemo, useState } from "react"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import type { BusinessPlanMonth, ScenarioType, SimulationResult } from "@/lib/types"

interface BusinessPlanViewProps {
  data: SimulationResult
}

type RowKind = "section" | "item" | "subtotal" | "total" | "reference"

type PlanRow = {
  key: string
  label: string
  kind: RowKind
  /** 12ヶ月分の値（データなし月は null） */
  values: (number | null)[]
  /** 通期列（合計を出さない行は null） */
  total: number | null
  /** 人数行（円ではなく人数として表示） */
  isCount?: boolean
}

function formatMoney(value: number): string {
  const rounded = Math.round(value)
  if (rounded < 0) return `(${Math.abs(rounded).toLocaleString("ja-JP")})`
  return rounded.toLocaleString("ja-JP")
}

function formatCount(value: number): string {
  return Math.round(value).toLocaleString("ja-JP")
}

function sum(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0)
}

/** 人数の表示（値なしは「—」） */
function formatCountOrDash(value: number | null | undefined, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toLocaleString("ja-JP", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

/** 率の表示（0.7 → 70%。値なしは「—」） */
function formatRateOrDash(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return `${Math.round(value * 1000) / 10}%`
}

const SCENARIO_LABELS: Record<ScenarioType, string> = {
  conservative: "保守",
  standard: "スタンダード",
  aggressive: "アグレッシブ",
}

type InitialJoinersRow = {
  key: string
  label: string
  /** 配分率（試算時点の設定値。計算はしない） */
  rate: number | null
  /** 内訳（初月入会人数 × 配分率） */
  breakdown: number | null
  /** 係数・上乗せの説明 */
  adjustment: string
  /** 事業計画1か月目の新規会員数（媒体別） */
  firstMonth: number | null
}

/**
 * 初月入会人数 → 媒体別の内訳（初月入会人数×配分率）→ 事業計画1か月目の新規会員数 の流れを表示する。
 * 1か月目の値は会員数推移の計算に使う値（店頭看板はシナリオ係数、SNS広告は固定上乗せを含む）。
 * 旧履歴（初月入会人数・内訳・事業計画データが無い）は「—」を表示する。
 */
function InitialJoinersCard({ data }: { data: SimulationResult }) {
  const firstMonth = data.businessPlan?.months.find((m) => m.month === 1) ?? null
  const initialJoiners = typeof data.initialJoiners === "number" ? data.initialJoiners : null
  const bd = data.initialJoinersBreakdown ?? null
  const scenarioLabel = SCENARIO_LABELS[data.scenario] ?? ""

  const signageAdjustment = bd
    ? `× ${bd.signageBaseFactor}（シナリオ係数${scenarioLabel ? `・${scenarioLabel}` : ""}）${bd.signageRoundDown ? "、小数点以下切り捨て" : ""}`
    : "—"

  const rows: InitialJoinersRow[] = [
    {
      key: "signage",
      label: "店頭看板効果",
      rate: bd?.channelSplit.signage ?? null,
      breakdown: bd?.byChannel.signage ?? null,
      adjustment: signageAdjustment,
      firstMonth: firstMonth?.signageJoiners ?? null,
    },
    {
      key: "web",
      label: "Web広告獲得",
      rate: bd?.channelSplit.web ?? null,
      breakdown: bd?.byChannel.web ?? null,
      adjustment: bd ? "そのまま" : "—",
      firstMonth: firstMonth?.webJoiners ?? null,
    },
    {
      key: "sns",
      label: "SNS広告",
      rate: bd?.channelSplit.sns ?? null,
      breakdown: bd?.byChannel.sns ?? null,
      adjustment: bd ? `＋ ${formatCountOrDash(bd.snsInitialBonus)}人（固定上乗せ）` : "—",
      firstMonth: firstMonth?.snsJoiners ?? null,
    },
    {
      key: "organic",
      label: "自然検索",
      rate: null,
      breakdown: null,
      adjustment: "1か月目は0（2か月目以降に発生）",
      firstMonth: firstMonth?.organicJoiners ?? null,
    },
    {
      key: "referral",
      label: "口コミ紹介",
      rate: null,
      breakdown: null,
      adjustment: "1か月目は0（2か月目以降に発生）",
      firstMonth: firstMonth?.referralJoiners ?? null,
    },
  ]

  const breakdownTotal = bd ? bd.byChannel.signage + bd.byChannel.web + bd.byChannel.sns : null

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-sm font-medium text-foreground">初月入会人数と内訳</h3>
      </div>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-xs text-muted-foreground">初月入会人数</span>
          <span className="text-2xl font-semibold tabular-nums text-foreground">{formatCountOrDash(initialJoiners, 1)}</span>
          {initialJoiners != null && <span className="text-xs text-muted-foreground">人</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium">媒体</th>
                <th className="px-3 py-2 text-right font-medium">配分率</th>
                <th className="px-3 py-2 text-right font-medium">内訳（初月入会人数×配分率）</th>
                <th className="px-3 py-2 text-left font-medium">係数・上乗せ</th>
                <th className="px-3 py-2 text-right font-medium">1か月目の新規会員数</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-border/50">
                  <td className="px-3 py-1.5 pl-5">{row.label}</td>
                  <td className="px-3 py-1.5 text-right">{formatRateOrDash(row.rate)}</td>
                  <td className="px-3 py-1.5 text-right">{formatCountOrDash(row.breakdown, 1)}</td>
                  <td className="px-3 py-1.5 text-muted-foreground">{row.adjustment}</td>
                  <td className="px-3 py-1.5 text-right">{formatCountOrDash(row.firstMonth, 1)}</td>
                </tr>
              ))}
              <tr className="bg-muted/30 font-medium">
                <td className="px-3 py-1.5">合計</td>
                <td className="px-3 py-1.5" />
                <td className="px-3 py-1.5 text-right">{formatCountOrDash(breakdownTotal, 1)}</td>
                <td className="px-3 py-1.5" />
                <td className="px-3 py-1.5 text-right">{formatCountOrDash(firstMonth?.newMembers ?? null, 1)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p className="border-t border-border/50 px-4 py-2 text-[10px] text-muted-foreground">
        初月入会人数を配分率で媒体別に分け（内訳）、店頭看板はシナリオ係数を掛け、SNS広告は固定の人数を上乗せして、
        事業計画の1か月目の新規会員数にしています。人数は小数1桁で表示（計算は未丸めの値で実施）。
        <br />
        配分率は試算した時点の設定値です。配分率はマスタ管理＞ロジック可視化で変更できます。
      </p>
    </div>
  )
}

/**
 * 事業計画タブ（元Excel「事業計画」シートの再現）。
 * 年次サマリ表と、年選択式の月次内訳表（マーケティング計画・経費計画）を表示する。
 */
export function BusinessPlanView({ data }: BusinessPlanViewProps) {
  const plan = data.businessPlan
  const [selectedYear, setSelectedYear] = useState("1")

  const yearCount = plan ? Math.max(1, Math.ceil(plan.months.length / 12)) : 0
  const yearOptions = Array.from({ length: yearCount }, (_, i) => String(i + 1))

  const yearMonths: BusinessPlanMonth[] = useMemo(() => {
    if (!plan) return []
    const year = parseInt(selectedYear, 10) || 1
    return plan.months.slice((year - 1) * 12, year * 12)
  }, [plan, selectedYear])

  const rows: PlanRow[] = useMemo(() => {
    if (!plan || yearMonths.length === 0) return []

    const pick = (selector: (m: BusinessPlanMonth) => number) => yearMonths.map(selector)
    const monthCount = yearMonths.length

    const result: PlanRow[] = []

    // ── 売上 ──
    result.push({ key: "members", label: "会員数", kind: "item", values: pick((m) => m.members), total: null, isCount: true })
    result.push({ key: "revenue", label: "売上（月契約）", kind: "item", values: pick((m) => m.revenue), total: sum(pick((m) => m.revenue)) })
    result.push({ key: "revenueTotal", label: "売上合計", kind: "subtotal", values: pick((m) => m.revenue), total: sum(pick((m) => m.revenue)) })

    // ── マーケティング計画 ──
    result.push({ key: "marketing", label: "マーケティング計画", kind: "section", values: [], total: null })
    result.push({ key: "newMembers", label: "新規会員数", kind: "item", values: pick((m) => m.newMembers), total: null, isCount: true })
    result.push({ key: "retainedMembers", label: "継続会員数", kind: "item", values: pick((m) => m.retainedMembers), total: null, isCount: true })
    result.push({ key: "signage", label: "店頭看板効果", kind: "item", values: pick((m) => m.signageJoiners), total: sum(pick((m) => m.signageJoiners)), isCount: true })
    result.push({ key: "web", label: "Web広告獲得", kind: "item", values: pick((m) => m.webJoiners), total: sum(pick((m) => m.webJoiners)), isCount: true })
    result.push({ key: "sns", label: "SNS広告", kind: "item", values: pick((m) => m.snsJoiners), total: sum(pick((m) => m.snsJoiners)), isCount: true })
    result.push({ key: "organic", label: "自然検索", kind: "item", values: pick((m) => m.organicJoiners), total: sum(pick((m) => m.organicJoiners)), isCount: true })
    result.push({ key: "referral", label: "口コミ紹介", kind: "item", values: pick((m) => m.referralJoiners), total: sum(pick((m) => m.referralJoiners)), isCount: true })

    // ── 広告予算 ──
    result.push({ key: "adBudget", label: "広告予算", kind: "section", values: [], total: null })
    result.push({ key: "adCost", label: "広告費", kind: "subtotal", values: pick((m) => m.adCost), total: sum(pick((m) => m.adCost)) })
    result.push({ key: "adCostWeb", label: "Web広告費", kind: "item", values: pick((m) => m.adCostWeb), total: sum(pick((m) => m.adCostWeb)) })
    result.push({ key: "adCostSns", label: "SNS広告費", kind: "item", values: pick((m) => m.adCostSns), total: sum(pick((m) => m.adCostSns)) })

    // ── 経費計画（固定費） ──
    result.push({ key: "expense", label: "経費計画", kind: "section", values: [], total: null })
    for (const item of plan.fixedCostItems) {
      result.push({
        key: `fixed-${item.id}`,
        label: item.label,
        kind: "item",
        values: Array(monthCount).fill(item.monthlyAmount),
        total: item.monthlyAmount * monthCount,
      })
    }
    result.push({ key: "fixedTotal", label: "固定費計", kind: "subtotal", values: pick((m) => m.fixedCostTotal), total: sum(pick((m) => m.fixedCostTotal)) })

    // ── 変動費 ──
    result.push({ key: "appFee", label: "アプリ利用料", kind: "item", values: pick((m) => m.appFee), total: sum(pick((m) => m.appFee)) })
    result.push({ key: "royalty", label: "ロイヤリティ", kind: "item", values: pick((m) => m.royalty), total: sum(pick((m) => m.royalty)) })
    result.push({ key: "paymentFee", label: "決済手数料", kind: "item", values: pick((m) => m.paymentFee), total: sum(pick((m) => m.paymentFee)) })
    result.push({ key: "variableTotal", label: "変動費計", kind: "subtotal", values: pick((m) => m.variableCostTotal), total: sum(pick((m) => m.variableCostTotal)) })

    // ── 広告費用・減価償却・経費合計 ──
    result.push({ key: "adCostExpense", label: "広告費用", kind: "item", values: pick((m) => m.adCost), total: sum(pick((m) => m.adCost)) })

    if (plan.depreciationIncludedInCost) {
      result.push({
        key: "depreciation",
        label: "減価償却費",
        kind: "item",
        values: Array(monthCount).fill(plan.monthlyDepreciation),
        total: plan.monthlyDepreciation * monthCount,
      })
    }

    // 内訳合計と経費合計の差（数式セットの上書き等で生じうる）を調整行として表示する
    const componentTotals = yearMonths.map((m) =>
      m.fixedCostTotal + m.variableCostTotal + m.adCost + (plan.depreciationIncludedInCost ? plan.monthlyDepreciation : 0),
    )
    const adjustments = yearMonths.map((m, i) => m.totalCost - componentTotals[i])
    if (adjustments.some((v) => Math.abs(v) >= 1)) {
      result.push({ key: "costAdjustment", label: "その他（式調整）", kind: "item", values: adjustments, total: sum(adjustments) })
    }

    result.push({ key: "totalCost", label: "経費合計", kind: "total", values: pick((m) => m.totalCost), total: sum(pick((m) => m.totalCost)) })
    result.push({ key: "pretaxProfit", label: "税引前利益", kind: "total", values: pick((m) => m.pretaxProfit), total: sum(pick((m) => m.pretaxProfit)) })

    if (!plan.depreciationIncludedInCost) {
      result.push({
        key: "depreciationRef",
        label: "減価償却費（参考・経費合計に含まず）",
        kind: "reference",
        values: Array(monthCount).fill(plan.monthlyDepreciation),
        total: plan.monthlyDepreciation * monthCount,
      })
    }

    return result
  }, [plan, yearMonths])

  if (!plan || plan.months.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <InitialJoinersCard data={data} />
        <div className="rounded-lg border border-border bg-muted/30 p-6 text-center text-xs text-muted-foreground">
          この試算結果には事業計画の内訳データがありません。再度試算を実行すると表示されます。
        </div>
      </div>
    )
  }

  const yearStartMonth = ((parseInt(selectedYear, 10) || 1) - 1) * 12
  const annualRows = data.annualProjection ?? []
  let cumulativePretax = 0
  const annualWithCumulative = annualRows.map((row) => {
    cumulativePretax += row.pretaxProfit
    return { ...row, cumulativePretax }
  })

  const rowStyle = (kind: RowKind): string => {
    if (kind === "section") return "bg-muted/60 font-medium text-foreground"
    if (kind === "subtotal") return "bg-muted/30 font-medium"
    if (kind === "total") return "bg-muted/40 font-semibold"
    if (kind === "reference") return "text-muted-foreground"
    return ""
  }

  return (
    <div className="flex flex-col gap-6">
      {/* 初月入会人数と1か月目の媒体別内訳 */}
      <InitialJoinersCard data={data} />

      {/* 年次サマリ表（事業計画 上段の年次推移） */}
      {annualWithCumulative.length > 0 && (
        <div className="rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-medium text-foreground">年次推移</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">期</th>
                  <th className="px-3 py-2 text-right font-medium">年度末会員数</th>
                  <th className="px-3 py-2 text-right font-medium">売上</th>
                  <th className="px-3 py-2 text-right font-medium">売上増加率</th>
                  <th className="px-3 py-2 text-right font-medium">経費</th>
                  <th className="px-3 py-2 text-right font-medium">税引前利益</th>
                  <th className="px-3 py-2 text-right font-medium">投資回収率</th>
                  <th className="px-3 py-2 text-right font-medium">税引前利益累計</th>
                  <th className="px-3 py-2 text-right font-medium">税引後利益</th>
                </tr>
              </thead>
              <tbody>
                {annualWithCumulative.map((row) => (
                  <tr key={row.year} className="border-b border-border/50">
                    <td className="px-3 py-1.5">{row.year}期</td>
                    <td className="px-3 py-1.5 text-right">{row.yearEndMembers.toLocaleString("ja-JP")}</td>
                    <td className="px-3 py-1.5 text-right">¥{formatMoney(row.revenue)}</td>
                    <td className="px-3 py-1.5 text-right">
                      {row.revenueGrowthRate != null ? `${Math.round(row.revenueGrowthRate * 100)}%` : "-"}
                    </td>
                    <td className="px-3 py-1.5 text-right">¥{formatMoney(row.cost)}</td>
                    <td className={`px-3 py-1.5 text-right ${row.pretaxProfit < 0 ? "text-destructive" : ""}`}>
                      ¥{formatMoney(row.pretaxProfit)}
                    </td>
                    <td className="px-3 py-1.5 text-right">{Math.round(row.paybackRatio * 100)}%</td>
                    <td className={`px-3 py-1.5 text-right ${row.cumulativePretax < 0 ? "text-destructive" : ""}`}>
                      ¥{formatMoney(row.cumulativePretax)}
                    </td>
                    <td className={`px-3 py-1.5 text-right ${row.afterTaxProfit < 0 ? "text-destructive" : ""}`}>
                      ¥{formatMoney(row.afterTaxProfit)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-muted/40 font-semibold">
                  <td className="px-3 py-1.5">合計</td>
                  <td className="px-3 py-1.5 text-right">-</td>
                  <td className="px-3 py-1.5 text-right">¥{formatMoney(sum(annualWithCumulative.map((r) => r.revenue)))}</td>
                  <td className="px-3 py-1.5 text-right">-</td>
                  <td className="px-3 py-1.5 text-right">¥{formatMoney(sum(annualWithCumulative.map((r) => r.cost)))}</td>
                  <td className="px-3 py-1.5 text-right">¥{formatMoney(sum(annualWithCumulative.map((r) => r.pretaxProfit)))}</td>
                  <td className="px-3 py-1.5 text-right">-</td>
                  <td className="px-3 py-1.5 text-right">-</td>
                  <td className="px-3 py-1.5 text-right">¥{formatMoney(sum(annualWithCumulative.map((r) => r.afterTaxProfit)))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 月次内訳表（事業計画 下段の月次ブロック） */}
      <div className="rounded-lg border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h3 className="text-sm font-medium text-foreground">月次内訳（金額の内訳）</h3>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">表示年</span>
            <Select value={selectedYear} onValueChange={setSelectedYear}>
              <SelectTrigger className="h-7 w-24 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={y} className="text-xs">{y}年目</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="sticky left-0 z-10 min-w-44 bg-card px-3 py-2 text-left font-medium">項目</th>
                {yearMonths.map((m) => (
                  <th key={m.month} className="min-w-20 px-2 py-2 text-right font-medium">
                    {yearStartMonth === 0 && m.month === 1 ? "初月" : `${m.month}ヶ月目`}
                  </th>
                ))}
                <th className="min-w-24 px-3 py-2 text-right font-medium">通期</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                if (row.kind === "section") {
                  return (
                    <tr key={row.key} className={`border-b border-border/50 ${rowStyle(row.kind)}`}>
                      <td className="sticky left-0 z-10 bg-muted/60 px-3 py-1.5" colSpan={yearMonths.length + 2}>
                        {row.label}
                      </td>
                    </tr>
                  )
                }
                const format = row.isCount ? formatCount : formatMoney
                return (
                  <tr key={row.key} className={`border-b border-border/50 ${rowStyle(row.kind)}`}>
                    <td className={`sticky left-0 z-10 bg-card px-3 py-1.5 ${row.kind === "item" ? "pl-5" : ""}`}>
                      {row.label}
                    </td>
                    {row.values.map((value, i) => (
                      <td
                        key={i}
                        className={`px-2 py-1.5 text-right ${value != null && value < 0 ? "text-destructive" : ""}`}
                      >
                        {value != null ? format(value) : "-"}
                      </td>
                    ))}
                    <td className={`px-3 py-1.5 text-right font-medium ${row.total != null && row.total < 0 ? "text-destructive" : ""}`}>
                      {row.total != null ? format(row.total) : "-"}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-border/50 px-4 py-2 text-[10px] text-muted-foreground">
          元Excel「事業計画」シートの月次内訳を再現しています。人数は表示上四捨五入（計算は未丸めの値で実施）。
          {plan.depreciationIncludedInCost
            ? "減価償却費は経費合計に含まれています（フィルタの「減価償却を利益計算に含める」設定に連動）。"
            : "減価償却費は経費合計に含まれていません（参考行として表示）。"}
        </p>
      </div>
    </div>
  )
}
