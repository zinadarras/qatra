/**
 * Google Trends, Tunisia, monthly search interest for each product name in Arabic. From the reference implementation (backend/app/modeles/saisonnalite.json, built by ia/tendances.py).
 * monthIndex: 1 = the product's yearly average; 1.3 = 30 % more searches than average.
 * sparse: too few searches for the monthly figures to mean much (not shown).
 * topRegions: governorates searching the most, relative to their population of searchers.
 */
export const SEARCH_TRENDS: {
  terms: Record<string, string>;
  period: Record<string, [string, string]>;
  monthIndex: Record<string, Record<string, number>>;
  sparse: Record<string, boolean>;
  topRegions: Record<string, string[]>;
} = {
  "terms": {
    "zhar": "ماء الزهر",
    "ward": "ماء الورد",
    "atarchia": "ماء العطرشية"
  },
  "period": {
    "zhar": [
      "2021-12-01",
      "2026-10-01"
    ],
    "ward": [
      "2021-12-01",
      "2026-10-01"
    ],
    "atarchia": [
      "2021-12-01",
      "2026-10-01"
    ]
  },
  "monthIndex": {
    "zhar": {
      "1": 0.74,
      "2": 0.79,
      "3": 1.14,
      "4": 1.45,
      "5": 1.31,
      "6": 1.17,
      "7": 1.02,
      "8": 0.92,
      "9": 0.84,
      "10": 1.03,
      "11": 0.87,
      "12": 0.71
    },
    "ward": {
      "1": 0.6,
      "2": 0.75,
      "3": 0.92,
      "4": 1.32,
      "5": 1.45,
      "6": 1.25,
      "7": 1.17,
      "8": 1.16,
      "9": 0.93,
      "10": 0.85,
      "11": 0.97,
      "12": 0.61
    },
    "atarchia": {
      "1": 0.0,
      "2": 0.0,
      "3": 0.6,
      "4": 3.51,
      "5": 4.45,
      "6": 0.76,
      "7": 0.0,
      "8": 0.58,
      "9": 0.67,
      "10": 1.44,
      "11": 0.0,
      "12": 0.0
    }
  },
  "sparse": {
    "zhar": false,
    "ward": false,
    "atarchia": true
  },
  "topRegions": {
    "zhar": [
      "Sidi Bou Zid",
      "Beja",
      "Jendouba",
      "Sfax",
      "Nabeul"
    ],
    "ward": [
      "Tataouine",
      "Jendouba",
      "Kebili",
      "Siliana",
      "Sidi Bou Zid"
    ],
    "atarchia": [
      "Medenine",
      "Jendouba",
      "Kairouan",
      "La Manouba",
      "Ariana"
    ]
  }
};
