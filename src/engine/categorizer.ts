import type { ExpenseSource, SubSectionType } from './types';

export interface ExpenseSourceMeta {
  label: string;
  shortLabel: string;
  badge: string | null;
  sectionLabel: string;
  pill: string;
}

export const EXPENSE_SOURCE_ORDER: ExpenseSource[] = [
  'monthly',
  'insurance',
  'monthlySubscriptions',
  'yearlySubscriptions',
  'yearlyBills',
];

export const EXPENSE_SOURCE_META: Record<ExpenseSource, ExpenseSourceMeta> = {
  monthly: {
    label: 'Core Monthly',
    shortLabel: 'Monthly',
    badge: null,
    sectionLabel: 'Monthly Expense',
    pill: '',
  },
  insurance: {
    label: 'Auto Insurance',
    shortLabel: 'Insurance',
    badge: 'Auto Insurance',
    sectionLabel: 'Auto Insurance Breakdown',
    pill: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  monthlySubscriptions: {
    label: 'Monthly Subs',
    shortLabel: 'Monthly Subs',
    badge: 'Monthly Sub',
    sectionLabel: 'Monthly Subscriptions',
    pill: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  },
  yearlySubscriptions: {
    label: 'Yearly Subs',
    shortLabel: 'Yearly Subs',
    badge: 'Yearly Sub',
    sectionLabel: 'Yearly Subscriptions',
    pill: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300',
  },
  yearlyBills: {
    label: 'Yearly Bills',
    shortLabel: 'Yearly Bills',
    badge: 'Yearly Bill',
    sectionLabel: 'Yearly Bills',
    pill: 'bg-teal-500/15 text-teal-600 dark:text-teal-300',
  },
};

const CATEGORY_ALIASES: Record<string, string[]> = {
  Transportation: [
    'transportation',
    'transport',
    'auto',
    'auto & transport',
    'auto & transportation',
    'vehicles',
    'vehicle',
    'car',
    'cars',
  ],
  Housing: ['housing', 'home', 'home & utilities', 'home & garden', 'house', 'household'],
  Food: ['food', 'food & dining', 'groceries', 'food & drink', 'dining'],
  'Personal & Leisure': [
    'personal & leisure',
    'personal',
    'leisure',
    'entertainment',
    'lifestyle',
    'fun',
    'recreation',
    'health & fitness',
    'fitness',
  ],
  Insurance: ['insurance', 'insurances'],
  'Bills & Services': ['bills & services', 'bills', 'services', 'bills & utilities', 'utilities'],
  Subscriptions: ['subscriptions', 'subscription', 'memberships', 'digital'],
  Debt: ['debt', 'loans', 'debt & loans'],
};

const NON_AUTO_HOME_INSURANCE_RE =
  /\b(umbrella|life\s+ins(?:urance)?|term\s+life|whole\s+life|health\s+ins(?:urance)?|medical\s+ins(?:urance)?|dental|vision|pet\s+ins(?:urance)?|trupanion|healthy\s+paws|fetch\s+pet|lemonade\s+pet|disability|long[\s-]*term\s+care|travel\s+ins(?:urance)?|identity\s+theft|lifelock|aura)\b/i;

const HOUSING_RE =
  /\b(homeowners?|home\s+(?:policy|ins(?:urance)?|warranty|security|alarm|maintenance|repair|clean(?:er|ing)?)|house\s+(?:policy|ins(?:urance)?|clean(?:er|ing)?)|renters?\s+(?:policy|ins(?:urance)?)|condo\s+(?:policy|ins(?:urance)?)|dwelling|property\s+(?:ins(?:urance)?|tax(?:es)?)|earthquake|flood\s+(?:ins(?:urance)?|policy)|fire\s+(?:ins(?:urance)?|policy)|hazard\s+(?:ins(?:urance)?|policy)|hoa|pest|termite|exterminator|lawn|yard|landscap\w*|gardener|pool\s+(?:service|care|maint\w*|clean\w*)|hvac|furnace|roof|gutter|chimney|septic|solar|water\s+softener|simplisafe|adt|vivint|ring\s+(?:protect|alarm|camera|doorbell|home|security|plan|sub(?:scription)?)|nest\s+aware|arlo|eufy|smart\s*home|homekit|ubiquiti|home\s+security|alarm\s+monitoring|maid)\b/i;

const TRANSPORTATION_RE =
  /\b(full[\s-]*self[\s-]*driving|fsd|autopilot|supercharg\w*|(?:tesla|premium|vehicle|car|in-car)\s+connectivity|tesla|rivian|lucid|registration|dmv|smog|license\s+plate|(?:car|vehicle|auto)\s+tag|toll|fastrak|ez[\s-]*pass|sunpass|parking|car\s+wash|wash\s+club|auto\s+wash|oil\s+change|tires?|roadside|aaa|onstar|sirius\s*xm|sxm|ev\s+charg\w*|chargepoint|electrify\s+america|auto(?!\s*-?\s*pay)|car|vehicle|sedan|suv|truck|van|ev|motorcycle|scooter|honda|toyota|ford|chevy|chevrolet|bmw|audi|mercedes|lexus|subaru|mazda|nissan|hyundai|kia|volkswagen|vw|jeep|dodge|ram|gmc|acura|infiniti|volvo|porsche|polestar|camry|civic|accord|corolla|rav4|cr-?v|prius|model\s*[3sxy]|cybertruck|f-?150|outback|forester|highlander|tacoma|tundra|pilot|odyssey|wrangler|bronco|mustang)\b/i;

const FOOD_RE =
  /\b(coffee|espresso|roast\w*|tea\s+club|matcha|panera|sip\s+club|grocer\w*|meal\s+kit|hellofresh|blue\s+apron|factor\s*(?:75|meals?)|home\s+chef|hungryroot|daily\s+harvest|butcher\s*box|thrive\s+market|instacart|doordash|dash\s*pass|uber\s+one|uber\s+eats|grubhub|postmates|shipt|freshdirect|water\s+delivery|sparkletts|culligan|wine\s+club|bakery|snack|dining|restaurant|food)\b/i;

const DEBT_RE =
  /\b(student\s+loan|loan|debt|credit\s+card\s+payment|installment|financing|affirm|klarna|afterpay|payment\s+plan)\b/i;

const PERSONAL_LEISURE_RE =
  /\b(gym|fitness|planet\s+fitness|24\s*hour|equinox|orangetheory|ymca|crossfit|peloton|strava|whoop|oura|garmin|fitbit|yoga|pilates|martial\s+arts|boxing|climbing|bouldering|golf|tennis|pickleball|ski\s+pass|epic\s+pass|ikon\s+pass|alltrails|headspace|calm|noom|weight\s+watchers|myfitnesspal|therapy|counseling|betterhelp|massage|spa|salon|haircut|barber|nails|skincare|cosmetic|wellness|xbox|game\s+pass|playstation|ps\s*plus|psn|nintendo|switch\s+online|steam|twitch|discord|ea\s+play|minecraft|roblox|hobby|music\s+lesson|museum|zoo|aquarium|national\s+park|season\s+pass|amusement|amc|regal|cinemark|movie\s+pass|book\s+club|bark\s*box|chewy|grooming|vet(?:erinar\w*)?|charity|donation|patreon|substack|masterclass|duolingo|babbel|coursera|udemy|skillshare|linkedin\s+learning)\b/i;

const BILLS_SERVICES_RE =
  /\b(phone|cell|mobile|wireless|t-?mobile|verizon|at&t|mint\s+mobile|visible|google\s+fi|internet|fiber|wi-?fi|starlink|xfinity|comcast|spectrum|cox|sonic|frontier|electric|smud|pge|pg&e|gas\s+bill|water\s+bill|sewer|trash|garbage|waste|utilit\w*|tax\s+prep|turbotax|h&r\s*block|cpa|accountant|bookkeep\w*|legal|attorney|p\.?o\.?\s*box|postal|ups\s+store|mailbox|storage\s+unit|public\s+storage|extra\s+space|safe\s+deposit|annual\s+fee|card\s+fee|bank\s+fee|domain|dns|hosting|registrar|cloudflare|namecheap|godaddy|squarespace|fastmail|proton)\b/i;

const SUBSCRIPTIONS_RE =
  /\b(netflix|hulu|disney\+?|hbo|max|peacock|paramount|apple\s*(?:tv|one|music|news|arcade|care|icloud)|icloud|spotify|youtube|yt\s*(?:tv|premium)|pandora|tidal|audible|audiobook|kindle|scribd|everand|prime|amazon|walmart\+?|target\s+circle|costco|sam'?s\s+club|bj'?s|warehouse\s+club|streaming|ai\s+assistant|chatgpt|openai|claude|anthropic|gemini|google\s+one|google\s+workspace|microsoft\s+365|office\s+365|adobe|creative\s+cloud|dropbox|onedrive|backblaze|1password|bitwarden|lastpass|dashlane|nordvpn|expressvpn|mullvad|vpn|notion|figma|github|cursor|linear|canva|grammarly|ny\s*times|nytimes|wsj|washington\s+post|economist|atlantic|magazine|news|medium|readwise|superhuman|ynab|monarch|copilot\s+money|cloud\s+storage|software|subscription|membership)\b/i;

const SECTION_DEFAULT_CATEGORY: Record<SubSectionType, string> = {
  insurance: 'Transportation',
  monthlySubscriptions: 'Subscriptions',
  yearlySubscriptions: 'Subscriptions',
  yearlyBills: 'Bills & Services',
};

export function resolveCategoryName(desiredCategory: string, availableCategories: string[]): string {
  const desiredLower = desiredCategory.toLowerCase();
  const exact = availableCategories.find((cat) => cat.toLowerCase() === desiredLower);
  if (exact) return exact;

  const aliases = CATEGORY_ALIASES[desiredCategory];
  if (aliases) {
    for (const alias of aliases) {
      const hit = availableCategories.find((cat) => cat.toLowerCase() === alias);
      if (hit) return hit;
    }
  }
  return desiredCategory;
}

export function categorizeSubItem(
  name: string,
  section: SubSectionType,
  availableCategories: string[]
): string {
  const label = name.trim();
  let desired: string;

  if (NON_AUTO_HOME_INSURANCE_RE.test(label)) {
    desired = 'Insurance';
  } else if (HOUSING_RE.test(label)) {
    desired = 'Housing';
  } else if (TRANSPORTATION_RE.test(label)) {
    desired = 'Transportation';
  } else if (FOOD_RE.test(label)) {
    desired = 'Food';
  } else if (DEBT_RE.test(label)) {
    desired = 'Debt';
  } else if (PERSONAL_LEISURE_RE.test(label)) {
    desired = 'Personal & Leisure';
  } else if (BILLS_SERVICES_RE.test(label)) {
    desired = 'Bills & Services';
  } else if (SUBSCRIPTIONS_RE.test(label)) {
    desired = 'Subscriptions';
  } else {
    desired = SECTION_DEFAULT_CATEGORY[section];
  }

  return resolveCategoryName(desired, availableCategories);
}
