import Image from "next/image";
import { ProviderLogo } from "./provider-logo";

const brands: [RegExp, string][] = [
  [/\b(chat\s*gpt|open\s*ai)\b/, "chatgpt"],
  [/\bnetflix\b/, "netflix"],
  [/\bspotify\b/, "spotify"],
  [/\b(i\s*cloud|apple cloud)\b/, "icloud"],
  [/\bgoogle (one|drive|storage|cloud)\b/, "drive"],
  [/\bone\s*drive\b/, "onedrive"],
  [/\bdropbox\b/, "dropbox"],
  [/\byou\s*tube\b/, "youtube"],
  [/\bapple\b/, "apple"],
  [/\bgoogle\b/, "google"],
  [/\bdisney\b/, "disney"],
  [/\bzesco\b/, "zesco"],
  [/\bds\s*tv\b/, "dstv"],
  [/\bgo\s*tv\b/, "gotv"],
  [/\bliquid (home|telecom|intelligent)\b/, "liquid"],
];

const categories: [RegExp, string][] = [
  [/food|grocer|restaurant|café|lunch|dinner|takeaway/, "art/food"],
  [/airtime|data bundle|phone|mobile/, "goal-icons/phone"],
  [/utilities|electric|power|energy/, "art/power"],
  [/water|lwsc/, "art/water"],
  [/health|medical|pharma|hospital|clinic|insurance/, "art/health"],
  [/transport|fuel|taxi|parking|uber|yango/, "goal-icons/car"],
  [/flight|travel|holiday/, "goal-icons/travel"],
  [/education|school|tuition/, "goal-icons/education"],
  [/housing|\brent\b|mortgage/, "goal-icons/home"],
  [/shopping|clothing|retail/, "goal-icons/shopping"],
  [/music|audio/, "art/music"],
  [/entertainment|streaming|cinema|topstar|movie/, "art/entertainment"],
  [/cloud|internet|broadband|fibre|storage|paratus/, "art/cloud"],
  [/freelance|software|computer|tech/, "goal-icons/technology"],
  [/gift|birthday/, "goal-icons/gift"],
  [/savings|reserve/, "goal-icons/savings"],
  [/salary|allowance|payroll|payday|income/, "art/cash"],
  [/loan|credit|repayment|fee|refund/, "art/coins"],
  [/transfer|adjustment/, "art/wallet"],
  [/subscription|membership/, "art/card"],
];

export function MoneyIcon({ name, category = "", kind = "" }: {
  name: string; category?: string; kind?: string;
}) {
  const merchant = name.toLowerCase().replace(/[_-]/g, " ");
  const brand = brands.find(([pattern]) => pattern.test(merchant))?.[1];
  const mobile = merchant.match(/\b(airtel|mtn|zamtel)\b/)?.[1];
  if (!brand && mobile) {
    return <ProviderLogo providerKey={mobile === "mtn" ? "mtn-momo" : mobile + "-money"}/>;
  }
  const match = (text: string) => categories.find(([pattern]) => pattern.test(text))?.[1];
  const art = brand ? "services/" + brand :
    match(merchant) ?? match(category.toLowerCase()) ?? match(kind) ?? "art/receipt";
  return <Image className="money-icon" data-brand={brand} src={"/" + art + ".webp"} width={36} height={36} alt="" unoptimized/>;
}
