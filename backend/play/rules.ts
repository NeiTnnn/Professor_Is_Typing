export const GAMEPLAY_RULES_VERSION = '0.2.1-r2'

export const rules = {
  min: 0, max: 100, maxTurns: 20, minPositiveTurns: 2, stalledTurns: 6, recentTurns: 4,
  opening: {
    angerFloor: 52, dissatisfactionFloor: 50, historicalPursuit: 65,
    expectationPerFamiliarity: 4, trustPerFamiliarity: 3, pastCreditTrustScale: 1, angerPerExpectation: 0.24, angerPerFamiliarity: 0.6,
    severityScale: 0.30, pressureScale: 0.22, severityBaseline: 45, pressureBaseline: 40,
    heightenedAnger: 76,
  },
  changes: {
    counterproductive: { anger: 11, trust: 9, dissatisfaction: 4, patience: 9, pursuit: 9 },
    weak: { anger: 1, trust: 2, dissatisfaction: 2, patience: 5, pursuit: 3 },
    plausible: { anger: 13, trust: 5, dissatisfaction: 4, patience: 1, pursuit: 9 },
    persuasive: { anger: 19, trust: 8, dissatisfaction: 4, patience: 1, pursuit: 19 },
  },
  plausibleBeliefTrust: 27, contradictionTrustLoss: 12, contradictionPursuit: 8, acceptedStancePursuit: 15,
  credibleSeverityBaseline: 55, severityTrustScale: 0.13, reversalTrust: 15,
  calmedAnger: 38, angryMood: 55, tenseMood: 30, noticeableDissatisfaction: 50, releasedPursuit: 42,
  patienceFloor: 0, cutoffPatience: 20, cutoffAnger: 76, breakdownAnger: 94, breakdownTrust: 30,
  pressureCost: { none: 0, low: 3, medium: 7, high: 12 },
  resilienceFactor: 0.055, hiddenResilienceFactor: 0.018, minimumPressureFraction: 0.25,
} as const

export const defaultNegotiation = {
  priority: 'accountability', severity: 55, pressure: 48, promise_trust: 33,
  condition: '到約好的時間主動回報。', heightened_opening: '我原本以為這種事不用我一直提醒你。',
} as const

export const legacyCoordination = {
  priority: 'coordination', promise_trust: 39, condition: '先告訴我你會怎麼回報，我再對外說明。',
} as const
