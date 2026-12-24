/** Divisions of Bangladesh with their districts: code, English name, Bangla name. */
const divisions = {
  barishal: ["Barishal", "বরিশাল", "barguna:Barguna:বরগুনা barishal:Barishal:বরিশাল bhola:Bhola:ভোলা jhalokathi:Jhalokathi:ঝালকাঠি patuakhali:Patuakhali:পটুয়াখালী pirojpur:Pirojpur:পিরোজপুর"],
  chattogram: ["Chattogram", "চট্টগ্রাম", "bandarban:Bandarban:বান্দরবান brahmanbaria:Brahmanbaria:ব্রাহ্মণবাড়িয়া chandpur:Chandpur:চাঁদপুর chattogram:Chattogram:চট্টগ্রাম coxsbazar:Cox's_Bazar:কক্সবাজার cumilla:Cumilla:কুমিল্লা feni:Feni:ফেনী khagrachhari:Khagrachhari:খাগড়াছড়ি lakshmipur:Lakshmipur:লক্ষ্মীপুর noakhali:Noakhali:নোয়াখালী rangamati:Rangamati:রাঙ্গামাটি"],
  dhaka: ["Dhaka", "ঢাকা", "dhaka:Dhaka:ঢাকা faridpur:Faridpur:ফরিদপুর gazipur:Gazipur:গাজীপুর gopalganj:Gopalganj:গোপালগঞ্জ kishoreganj:Kishoreganj:কিশোরগঞ্জ madaripur:Madaripur:মাদারীপুর manikganj:Manikganj:মানিকগঞ্জ munshiganj:Munshiganj:মুন্সিগঞ্জ narayanganj:Narayanganj:নারায়ণগঞ্জ narsingdi:Narsingdi:নরসিংদী rajbari:Rajbari:রাজবাড়ী shariatpur:Shariatpur:শরীয়তপুর tangail:Tangail:টাঙ্গাইল"],
  khulna: ["Khulna", "খুলনা", "bagerhat:Bagerhat:বাগেরহাট chuadanga:Chuadanga:চুয়াডাঙ্গা jashore:Jashore:যশোর jhenaidah:Jhenaidah:ঝিনাইদহ khulna:Khulna:খুলনা kushtia:Kushtia:কুষ্টিয়া magura:Magura:মাগুরা meherpur:Meherpur:মেহেরপুর narail:Narail:নড়াইল satkhira:Satkhira:সাতক্ষীরা"],
  mymensingh: ["Mymensingh", "ময়মনসিংহ", "jamalpur:Jamalpur:জামালপুর mymensingh:Mymensingh:ময়মনসিংহ netrokona:Netrokona:নেত্রকোণা sherpur:Sherpur:শেরপুর"],
  rajshahi: ["Rajshahi", "রাজশাহী", "bogura:Bogura:বগুড়া chapainawabganj:Chapainawabganj:চাঁপাইনবাবগঞ্জ joypurhat:Joypurhat:জয়পুরহাট naogaon:Naogaon:নওগাঁ natore:Natore:নাটোর pabna:Pabna:পাবনা rajshahi:Rajshahi:রাজশাহী sirajganj:Sirajganj:সিরাজগঞ্জ"],
  rangpur: ["Rangpur", "রংপুর", "dinajpur:Dinajpur:দিনাজপুর gaibandha:Gaibandha:গাইবান্ধা kurigram:Kurigram:কুড়িগ্রাম lalmonirhat:Lalmonirhat:লালমনিরহাট nilphamari:Nilphamari:নীলফামারী panchagarh:Panchagarh:পঞ্চগড় rangpur:Rangpur:রংপুর thakurgaon:Thakurgaon:ঠাকুরগাঁও"],
  sylhet: ["Sylhet", "সিলেট", "habiganj:Habiganj:হবিগঞ্জ moulvibazar:Moulvibazar:মৌলভীবাজার sunamganj:Sunamganj:সুনামগঞ্জ sylhet:Sylhet:সিলেট"],
} as const;

export type Place = { code: string; en: string; bn: string };
export type Division = Place & { districts: Place[] };

export const divisionList: Division[] = Object.entries(divisions).map(([code, [en, bn, list]]) => ({
  code,
  en,
  bn,
  districts: list.split(" ").map((entry) => {
    const [district = "", name = "", bangla = ""] = entry.split(":");
    return { code: district, en: name.replaceAll("_", " "), bn: bangla };
  }),
}));

export const findDivision = (code: string | null | undefined) =>
  divisionList.find((division) => division.code === code);

/** True when both are empty, or the district lies in the division. */
export function isPlace(division: string | null, district: string | null) {
  if (!division) return !district;
  const found = findDivision(division);
  return Boolean(found && (!district || found.districts.some(({ code }) => code === district)));
}
