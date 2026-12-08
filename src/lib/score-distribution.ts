export interface ScoreDistributionBand {
  label: string;
  count: number;
}

const SCORE_BANDS = [
  { label: "0 - dưới 4.0", count: 0 },
  { label: "4.0 - dưới 5.0", count: 0 },
  { label: "5.0 - dưới 6.5", count: 0 },
  { label: "6.5 - dưới 8.0", count: 0 },
  { label: "8.0 - 10.0", count: 0 },
] as const;

export function buildScoreDistribution(
  scores: number[],
  maxScore: number,
): ScoreDistributionBand[] {
  const bands = SCORE_BANDS.map((band) => ({ ...band }));
  const scale = maxScore > 0 ? maxScore : 10;

  for (const score of scores) {
    const normalizedScore = Math.min(10, Math.max(0, (score / scale) * 10));
    if (normalizedScore < 4) bands[0].count += 1;
    else if (normalizedScore < 5) bands[1].count += 1;
    else if (normalizedScore < 6.5) bands[2].count += 1;
    else if (normalizedScore < 8) bands[3].count += 1;
    else bands[4].count += 1;
  }

  return bands;
}
