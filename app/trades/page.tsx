"use client";

import CSVImport from "./CSVImport";
import TradesClient from "./TradesClient";
import RiskPanel from "./RiskPanel";
import Dashboard from "./Dashboard";
import DailyScoreChart from "./DailyScoreChart";
import CalendarHeatmap from "./CalendarHeatmap";
import TradeCountByDate from "./TradeCountByDate";
import SessionAnalysis from "./SessionAnalysis";
import TradeHistory from "./TradeHistory";
import EquityChart from "./EquityChart";
import MonthlyAnalysis from "./MonthlyAnalysis";

export default function TradesPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-white p-6 space-y-6">
      <h1 className="text-3xl font-bold">
        Trading Journal
      </h1>

      <CSVImport />

      <TradesClient />

      <RiskPanel />

      <Dashboard />

      <DailyScoreChart />

      <CalendarHeatmap />

      <TradeCountByDate />

      <SessionAnalysis />    

      <TradeHistory />

      <EquityChart />

      <TradeCountByDate />

      <MonthlyAnalysis />

    </div>
  );
}