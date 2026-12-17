"use client";

import CSVImport from "./CSVImport";
import TradesClient from "./TradesClient";
import Dashboard from "./Dashboard";
import DailyScoreChart from "./DailyScoreChart";
import CalendarHeatmap from "./CalendarHeatmap";
import TradeCountByDate from "./TradeCountByDate";
import SessionAnalysis from "./SessionAnalysis";
import TradeHistory from "./TradeHistory";
import EquityChart from "./EquityChart";
import MonthlyAnalysis from "./MonthlyAnalysis";
import Header from "../components/Header";
import CollapsibleSection from "../components/CollapsibleSection";
import dynamic from "next/dynamic";

// RiskPanel reads the user's saved risk limits from the browser, so it is
// rendered in the browser only (avoids a server/browser mismatch).
const RiskPanel = dynamic(() => import("./RiskPanel"), { ssr: false });
export default function TradesPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-white p-6 space-y-6">
    
     <Header />

    <RiskPanel />

<div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
  <Dashboard />
  <MonthlyAnalysis />
</div>

<EquityChart />

<div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
  <CalendarHeatmap />
  <SessionAnalysis />
</div>

<DailyScoreChart />

<TradeCountByDate />

<TradeHistory />  

<CollapsibleSection
  title="Trade Import Tools"
>
  <CSVImport />
</CollapsibleSection>

<CollapsibleSection
  title="Manual Trade Entry"
>
  <TradesClient />
</CollapsibleSection>
    </div>
  );
}