// Search USDA FoodData Central for generic foods and print per-100g core
// nutrients. Run with the data repo's key loaded:
//   bun --env-file=.env .gohan/apps/scripts/src/usda.ts "<query>"
// Falls back to DEMO_KEY (30 requests an hour) when USDA_API_KEY is unset.

const SEARCH_URL = "https://api.nal.usda.gov/fdc/v1/foods/search";
// Generic data types only; Branded is left out on purpose.
const DATA_TYPES = ["Foundation", "SR Legacy", "Survey (FNDDS)"];
const PAGE_SIZE = 8;

// FDC nutrient numbers. Foundation foods often carry energy only as the
// Atwater values (958 specific, 957 general) instead of 208.
const ENERGY_NUMBERS = ["208", "958", "957"];
const CORE: Record<string, string> = {
  protein: "203",
  carbs: "205",
  fat: "204",
  fiber: "291",
};

interface SearchNutrient {
  nutrientNumber?: string;
  unitName?: string;
  value?: number;
}

interface SearchFood {
  dataType?: string;
  description: string;
  fdcId: number;
  foodNutrients?: SearchNutrient[];
}

function amount(nutrients: SearchNutrient[], number: string): number | null {
  const hit = nutrients.find((n) => n.nutrientNumber === number);
  return hit?.value ?? null;
}

function energyKcal(nutrients: SearchNutrient[]): number | null {
  for (const number of ENERGY_NUMBERS) {
    const hit = nutrients.find(
      (n) => n.nutrientNumber === number && n.unitName?.toUpperCase() === "KCAL"
    );
    if (hit?.value !== undefined) {
      return hit.value;
    }
  }
  return null;
}

const query = process.argv.slice(2).join(" ").trim();
if (!query) {
  console.error('Usage: usda.ts "<food name>"');
  process.exit(1);
}

const apiKey = process.env.USDA_API_KEY || "DEMO_KEY";
const response = await fetch(`${SEARCH_URL}?api_key=${apiKey}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ query, dataType: DATA_TYPES, pageSize: PAGE_SIZE }),
});
if (!response.ok) {
  console.error(
    `USDA search failed: HTTP ${response.status}${response.status === 429 ? " (rate limit; set USDA_API_KEY in .env)" : ""}`
  );
  process.exit(1);
}

const { foods = [] } = (await response.json()) as { foods?: SearchFood[] };
const results = foods.map((food) => {
  const nutrients = food.foodNutrients ?? [];
  const per100g = Object.fromEntries(
    Object.entries(CORE).map(([key, number]) => [
      key,
      amount(nutrients, number),
    ])
  );
  return {
    source: `usda:${food.fdcId}`,
    fdcId: food.fdcId,
    description: food.description,
    dataType: food.dataType ?? null,
    per100g: { kcal: energyKcal(nutrients), ...per100g },
  };
});

console.log(
  JSON.stringify(
    {
      query,
      keyUsed: apiKey === "DEMO_KEY" ? "DEMO_KEY" : "USDA_API_KEY",
      results,
    },
    null,
    2
  )
);

// A module, so top-level await type-checks.
export {};
