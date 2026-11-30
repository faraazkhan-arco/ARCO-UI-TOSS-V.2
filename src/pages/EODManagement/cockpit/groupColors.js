/** Colour of an application group, used in the Overview, Timeline and job drawer. */

// Group color mapping matching the orchestrator design
export const GROUP_COLORS = {
  'INTRADAY': '#3b82f6',
  'PRE-EOD': '#10b981',
  'MARKET-DATA': '#8b5cf6',
  'TRADE-FEEDS': '#06b6d4',
  'EOD-CORE': '#f59e0b',
  'REPORTS': '#ec4899',
  'ACCOUNTING': '#6366f1',
  'COLLATERAL': '#14b8a6',
};

export const getGroupColor = (group) => GROUP_COLORS[group] || '#64748b';
