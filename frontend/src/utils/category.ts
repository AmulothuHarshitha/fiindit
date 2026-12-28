const ALIAS_TO_CANONICAL: Record<string, string> = {
  bag: "bag",
  bags: "bag",
  backpack: "bag",
  backpacks: "bag",
  "dark backpack": "bag",
  "laptop bag": "bag",
  "laptop backpack": "bag",
  "school bag": "bag",
  "college bag": "bag",
  "office bag": "bag",
  "travel bag": "bag",
  "gym bag": "bag",
  "duffel bag": "bag",
  duffel: "bag",
  handbag: "bag",
  "tote bag": "bag",
  tote: "bag",
  "sling bag": "bag",
  "messenger bag": "bag",
  satchel: "bag",
  rucksack: "bag",
  knapsack: "bag",
  briefcase: "bag",
  suitcase: "bag",
  luggage: "bag",
  key: "keys",
  keys: "keys",
  "house key": "keys",
  "house keys": "keys",
  "car key": "keys",
  "car keys": "keys",
  "bike key": "keys",
  "bike keys": "keys",
  keyring: "keys",
  "key ring": "keys",
  "key fob": "keys",
  keyset: "keys",
  keychain: "keys",
  wallet: "wallet",
  wallets: "wallet",
  purse: "wallet",
  purses: "wallet",
  cardholder: "wallet",
  "card holder": "wallet",
  billfold: "wallet",
  phone: "electronics",
  phones: "electronics",
  mobile: "electronics",
  "mobile phone": "electronics",
  smartphone: "electronics",
  iphone: "electronics",
  laptop: "electronics",
  earbuds: "electronics",
  headphones: "electronics",
  charger: "electronics",
  electronics: "electronics",
  electronic: "electronics",
  bottle: "bottle",
  bottles: "bottle",
  "water bottle": "bottle",
  flask: "bottle",
  thermos: "bottle",
  document: "documents",
  documents: "documents",
  doc: "documents",
  docs: "documents",
  "id card": "documents",
  passport: "documents",
  book: "documents",
  books: "documents",
  notebook: "documents",
  accessory: "accessories",
  accessories: "accessories",
  watch: "accessories",
  smartwatch: "accessories",
  glasses: "accessories",
  spectacles: "accessories",
  umbrella: "umbrella",
  other: "other",
};

export function normalizeCategoryLabel(raw?: string | null): string | null {
  const cleaned = (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");
  if (!cleaned) return null;
  return ALIAS_TO_CANONICAL[cleaned] || cleaned;
}

export function areFrontendCategoriesCompatible(
  lostCategory?: string | null,
  foundCategory?: string | null
): boolean {
  const normLost = normalizeCategoryLabel(lostCategory);
  const normFound = normalizeCategoryLabel(foundCategory);
  if (!normLost || !normFound || normLost === "other" || normFound === "other") {
    return true;
  }
  return normLost === normFound;
}
