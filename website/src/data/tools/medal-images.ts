/**
 * Medal pictures, keyed by medal slug. Every file's own Wikimedia Commons record marks it
 * public domain (checked 2026-11-30), and each keeps a link to that record. Each picture
 * was also looked at to confirm it shows the right medal. A medal without a picture here
 * shows its ribbon instead.
 */
export interface MedalImage { src: string; width: number; height: number; page: string }
export const medalImages: Record<string, MedalImage> = {
  "aerial-achievement-medal": { src: '/medals/aerial-achievement-medal.webp', width: 450, height: 779, page: "https://commons.wikimedia.org/wiki/File:AeAMedal.gif" },
  "afghanistan-campaign-medal": { src: '/medals/afghanistan-campaign-medal.webp', width: 640, height: 719, page: "https://commons.wikimedia.org/wiki/File:Afghanistan_Campaign_Medal.png" },
  "air-and-space-achievement-medal": { src: '/medals/air-and-space-achievement-medal.webp', width: 429, height: 893, page: "https://commons.wikimedia.org/wiki/File:USAF_Achievement_Medal_Obverse.jpg" },
  "air-and-space-campaign-medal": { src: '/medals/air-and-space-campaign-medal.webp', width: 151, height: 300, page: "https://commons.wikimedia.org/wiki/File:Air_and_Space_Campaign_Medal.PNG" },
  "air-and-space-commendation-medal": { src: '/medals/air-and-space-commendation-medal.webp', width: 417, height: 900, page: "https://commons.wikimedia.org/wiki/File:Air_Force_Commendation_Medal_(AFCM).jpg" },
  "air-force-distinguished-service-medal": { src: '/medals/air-force-distinguished-service-medal.webp', width: 492, height: 900, page: "https://commons.wikimedia.org/wiki/File:Air_Force_Distinguished_Service_Medal.png" },
  "air-medal": { src: '/medals/air-medal.webp', width: 458, height: 900, page: "https://commons.wikimedia.org/wiki/File:AirMed.gif" },
  "airmans-medal": { src: '/medals/airmans-medal.webp', width: 438, height: 900, page: "https://commons.wikimedia.org/wiki/File:Airman%27s_Medal.jpg" },
  "american-campaign-medal": { src: '/medals/american-campaign-medal.webp', width: 414, height: 882, page: "https://commons.wikimedia.org/wiki/File:AmericanCM.png" },
  "american-defense-service-medal": { src: '/medals/american-defense-service-medal.webp', width: 104, height: 222, page: "https://commons.wikimedia.org/wiki/File:ADSM.png" },
  "antarctica-service-medal": { src: '/medals/antarctica-service-medal.webp', width: 94, height: 200, page: "https://commons.wikimedia.org/wiki/File:Antarctica_Service_Medal.png" },
  "armed-forces-expeditionary-medal": { src: '/medals/armed-forces-expeditionary-medal.webp', width: 208, height: 426, page: "https://commons.wikimedia.org/wiki/File:Armed_Forces_Expeditionary_Medal,_obverse.png" },
  "armed-forces-reserve-medal": { src: '/medals/armed-forces-reserve-medal.webp', width: 140, height: 282, page: "https://commons.wikimedia.org/wiki/File:AFRMedal.gif" },
  "armed-forces-service-medal": { src: '/medals/armed-forces-service-medal.webp', width: 158, height: 348, page: "https://commons.wikimedia.org/wiki/File:Armed_Forces_Service_Medal.png" },
  "army-achievement-medal": { src: '/medals/army-achievement-medal.webp', width: 150, height: 309, page: "https://commons.wikimedia.org/wiki/File:ArmyAchiveMed.png" },
  "army-commendation-medal": { src: '/medals/army-commendation-medal.webp', width: 150, height: 331, page: "https://commons.wikimedia.org/wiki/File:ArmyCommMed.png" },
  "army-distinguished-service-medal": { src: '/medals/army-distinguished-service-medal.webp', width: 395, height: 900, page: "https://commons.wikimedia.org/wiki/File:Army_Distinguished_Service_Medal_Obverse.png" },
  "army-of-occupation-medal": { src: '/medals/army-of-occupation-medal.webp', width: 440, height: 900, page: "https://commons.wikimedia.org/wiki/File:Army_of_Occupation_Medal.jpg" },
  "army-of-occupation-of-germany-medal": { src: '/medals/army-of-occupation-of-germany-medal.webp', width: 105, height: 220, page: "https://commons.wikimedia.org/wiki/File:OcMedalGerWW1.gif" },
  "asiatic-pacific-campaign-medal": { src: '/medals/asiatic-pacific-campaign-medal.webp', width: 150, height: 322, page: "https://commons.wikimedia.org/wiki/File:ASPCFCM.png" },
  "bronze-star-medal": { src: '/medals/bronze-star-medal.webp', width: 450, height: 800, page: "https://commons.wikimedia.org/wiki/File:Bronze_Star_Medal.png" },
  "china-service-medal": { src: '/medals/china-service-medal.webp', width: 202, height: 383, page: "https://commons.wikimedia.org/wiki/File:ChinaService.jpg" },
  "coast-guard-achievement-medal": { src: '/medals/coast-guard-achievement-medal.webp', width: 415, height: 857, page: "https://commons.wikimedia.org/wiki/File:USCG_Achievement_Medal_Obverse.jpg" },
  "coast-guard-commendation-medal": { src: '/medals/coast-guard-commendation-medal.webp', width: 412, height: 900, page: "https://commons.wikimedia.org/wiki/File:Coast_Guard_Commendation_Medal_(CGCM).jpg" },
  "coast-guard-medal": { src: '/medals/coast-guard-medal.webp', width: 107, height: 188, page: "https://commons.wikimedia.org/wiki/File:Coast_Guard_Medal.jpeg" },
  "combat-action-medal": { src: '/medals/combat-action-medal.webp', width: 300, height: 610, page: "https://commons.wikimedia.org/wiki/File:Air_Force_Combat_Action_Medal.png" },
  "combat-readiness-medal": { src: '/medals/combat-readiness-medal.webp', width: 483, height: 900, page: "https://commons.wikimedia.org/wiki/File:USAF_Combat_Readiness_Medal.jpg" },
  "defense-distinguished-service-medal": { src: '/medals/defense-distinguished-service-medal.webp', width: 298, height: 609, page: "https://commons.wikimedia.org/wiki/File:Defense_Distinguished_Service_Medal.png" },
  "defense-superior-service-medal": { src: '/medals/defense-superior-service-medal.webp', width: 298, height: 609, page: "https://commons.wikimedia.org/wiki/File:Defense_Superior_Service_Medal.png" },
  "distinguished-flying-cross": { src: '/medals/distinguished-flying-cross.webp', width: 139, height: 300, page: "https://commons.wikimedia.org/wiki/File:Distinguished_Flying_Cross_Obverse.jpg" },
  "distinguished-service-cross": { src: '/medals/distinguished-service-cross.webp', width: 191, height: 348, page: "https://commons.wikimedia.org/wiki/File:Army_distinguished_service_cross_medal.jpg" },
  "european-african-middle-eastern-campaign-medal": { src: '/medals/european-african-middle-eastern-campaign-medal.webp', width: 150, height: 321, page: "https://commons.wikimedia.org/wiki/File:ETO_Medal.png" },
  "global-war-on-terrorism-expeditionary-medal": { src: '/medals/global-war-on-terrorism-expeditionary-medal.webp', width: 134, height: 299, page: "https://commons.wikimedia.org/wiki/File:GWOTEM.jpg" },
  "global-war-on-terrorism-service-medal": { src: '/medals/global-war-on-terrorism-service-medal.webp', width: 267, height: 286, page: "https://commons.wikimedia.org/wiki/File:Global_War_on_Terrorism_Service_Medal.png" },
  "humanitarian-service-medal": { src: '/medals/humanitarian-service-medal.webp', width: 150, height: 317, page: "https://commons.wikimedia.org/wiki/File:HumanMedal.gif" },
  "inherent-resolve-campaign-medal": { src: '/medals/inherent-resolve-campaign-medal.webp', width: 640, height: 704, page: "https://commons.wikimedia.org/wiki/File:Inherent_Resolve_Campaign_Medal.png" },
  "iraq-campaign-medal": { src: '/medals/iraq-campaign-medal.webp', width: 640, height: 738, page: "https://commons.wikimedia.org/wiki/File:Iraq_Campaign_Medal.png" },
  "joint-service-achievement-medal": { src: '/medals/joint-service-achievement-medal.webp', width: 118, height: 250, page: "https://commons.wikimedia.org/wiki/File:Joint_Service_Achievement_Medal_Obverse.jpg" },
  "korea-defense-service-medal": { src: '/medals/korea-defense-service-medal.webp', width: 94, height: 200, page: "https://commons.wikimedia.org/wiki/File:Korea_Defense_Service_Medal.png" },
  "korean-service-medal": { src: '/medals/korean-service-medal.webp', width: 150, height: 322, page: "https://commons.wikimedia.org/wiki/File:KoreanService.gif" },
  "kosovo-campaign-medal": { src: '/medals/kosovo-campaign-medal.webp', width: 133, height: 296, page: "https://commons.wikimedia.org/wiki/File:Kosovo_Campaign_Medal.png" },
  "legion-of-merit": { src: '/medals/legion-of-merit.webp', width: 528, height: 900, page: "https://commons.wikimedia.org/wiki/File:Us_legion_of_merit_legionnaire.png" },
  "marine-corps-expeditionary-medal": { src: '/medals/marine-corps-expeditionary-medal.webp', width: 450, height: 844, page: "https://commons.wikimedia.org/wiki/File:USMCExMed.jpg" },
  "medal-for-humane-action": { src: '/medals/medal-for-humane-action.webp', width: 150, height: 320, page: "https://commons.wikimedia.org/wiki/File:HumaneMedal.gif" },
  "medal-of-honor": { src: '/medals/medal-of-honor.webp', width: 640, height: 863, page: "https://commons.wikimedia.org/wiki/File:US_Army_Medal_of_Honor_Obverse.png" },
  "medal-of-honor-air-force": { src: '/medals/medal-of-honor-air-force.webp', width: 595, height: 900, page: "https://commons.wikimedia.org/wiki/File:Air_Force_Medal_of_Honor.png" },
  "medal-of-honor-navy": { src: '/medals/medal-of-honor-navy.webp', width: 225, height: 305, page: "https://commons.wikimedia.org/wiki/File:NavyMedalofHonor.jpg" },
  "mexican-border-defense-medal": { src: '/medals/mexican-border-defense-medal.webp', width: 448, height: 900, page: "https://commons.wikimedia.org/wiki/File:Mexican_Border_Defense_Medal.png" },
  "military-outstanding-volunteer-service-medal": { src: '/medals/military-outstanding-volunteer-service-medal.webp', width: 99, height: 220, page: "https://commons.wikimedia.org/wiki/File:Military_Outstanding_Volunteer_Service_Medal,_obverse.png" },
  "national-defense-service-medal": { src: '/medals/national-defense-service-medal.webp', width: 314, height: 621, page: "https://commons.wikimedia.org/wiki/File:National_Defense_Service_Medal.png" },
  "navy-and-marine-corps-commendation-medal": { src: '/medals/navy-and-marine-corps-commendation-medal.webp', width: 415, height: 890, page: "https://commons.wikimedia.org/wiki/File:Navy_and_Marine_Corps_Commendation_Medal.jpg" },
  "navy-and-marine-corps-medal": { src: '/medals/navy-and-marine-corps-medal.webp', width: 431, height: 900, page: "https://commons.wikimedia.org/wiki/File:NAMCM_Obverse.jpg" },
  "navy-arctic-service-medal": { src: '/medals/navy-arctic-service-medal.webp', width: 450, height: 900, page: "https://commons.wikimedia.org/wiki/File:U.S._Navy_Arctic_Service_Medal_Obverse.png" },
  "navy-cross": { src: '/medals/navy-cross.webp', width: 408, height: 859, page: "https://commons.wikimedia.org/wiki/File:Navy_Cross.png" },
  "navy-expeditionary-medal": { src: '/medals/navy-expeditionary-medal.webp', width: 426, height: 900, page: "https://commons.wikimedia.org/wiki/File:Navy_Expeditionary_Medal_Obverse.jpg" },
  "navy-occupation-service-medal": { src: '/medals/navy-occupation-service-medal.webp', width: 158, height: 300, page: "https://commons.wikimedia.org/wiki/File:NavOccMedal.jpg" },
  "nuclear-deterrence-operations-service-medal": { src: '/medals/nuclear-deterrence-operations-service-medal.webp', width: 433, height: 900, page: "https://commons.wikimedia.org/wiki/File:USAF_Nuclear_Deterrence_Operations_Service_Medal_obverse.jpg" },
  "prisoner-of-war-medal": { src: '/medals/prisoner-of-war-medal.webp', width: 423, height: 900, page: "https://commons.wikimedia.org/wiki/File:POWM.jpg" },
  "purple-heart": { src: '/medals/purple-heart.webp', width: 399, height: 900, page: "https://commons.wikimedia.org/wiki/File:Purple_Heart_Medal.png" },
  "remote-combat-effects-campaign-medal": { src: '/medals/remote-combat-effects-campaign-medal.webp', width: 452, height: 900, page: "https://commons.wikimedia.org/wiki/File:USAF_Remote_Combat_Effects_Campaign_Medal_Obverse.png" },
  "silver-star": { src: '/medals/silver-star.webp', width: 282, height: 598, page: "https://commons.wikimedia.org/wiki/File:Silver_Star_medal.png" },
  "soldiers-medal": { src: '/medals/soldiers-medal.webp', width: 134, height: 291, page: "https://commons.wikimedia.org/wiki/File:Soldiers_Medal_Obverse.jpg" },
  "southwest-asia-service-medal": { src: '/medals/southwest-asia-service-medal.webp', width: 398, height: 430, page: "https://commons.wikimedia.org/wiki/File:Southwest_Asia_Service_Medal.png" },
  "vietnam-service-medal": { src: '/medals/vietnam-service-medal.webp', width: 212, height: 429, page: "https://commons.wikimedia.org/wiki/File:Vietnam_Service_Medal,_obverse.png" },
  "womens-army-corps-service-medal": { src: '/medals/womens-army-corps-service-medal.webp', width: 159, height: 347, page: "https://commons.wikimedia.org/wiki/File:WomensAACMed.gif" },
  "world-war-i-victory-medal": { src: '/medals/world-war-i-victory-medal.webp', width: 476, height: 900, page: "https://commons.wikimedia.org/wiki/File:Victory_Medal_(World_War_I)_(transparent_background).png" },
  "world-war-ii-victory-medal": { src: '/medals/world-war-ii-victory-medal.webp', width: 156, height: 350, page: "https://commons.wikimedia.org/wiki/File:World_War_II_Victory_Medal.jpg" },
};

export const medalImage = (slug: string): MedalImage | null => (Object.hasOwn(medalImages, slug) ? medalImages[slug] : null);

/** Other designs of the same medal, shown below the main picture. */
const VERSIONS: Record<string, { key: string; label: string }[]> = {
  'medal-of-honor': [{ key: 'medal-of-honor-navy', label: 'Navy version' }, { key: 'medal-of-honor-air-force', label: 'Air Force version' }],
};
export const medalVersions = (slug: string) => (Object.hasOwn(VERSIONS, slug) ? VERSIONS[slug] : [])
  .flatMap((v) => { const img = medalImage(v.key); return img ? [{ ...img, label: v.label }] : []; });
