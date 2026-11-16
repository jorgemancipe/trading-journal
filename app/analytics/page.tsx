"use client";

import EquityChart from "../trades/EquityChart";
import MonthlyAnalysis from "../trades/MonthlyAnalysis";
import CalendarHeatmap from "../trades/CalendarHeatmap";
import TradeCountByDate from "../trades/TradeCountByDate";
import SessionAnalysis from "../trades/SessionAnalysis";
import DailyScoreChart from "../trades/DailyScoreChart";

export default function AnalyticsPage() {
  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-7xl space-y-6">
        <div>
          <h1 className="text-3xl font-bold">
            Analytics
          </h1>

          <p className="mt-1 text-slate-400">
            Analyze performance, equity, trading sessions, and consistency.
          </p>
        </div>

        <EquityChart />

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <MonthlyAnalysis />

          <SessionAnalysis />
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <CalendarHeatmap />

          <TradeCountByDate />
        </div>

        <DailyScoreChart />
      </div>
    </main>
  );
}
